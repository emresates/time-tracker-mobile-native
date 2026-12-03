import { saveGoal } from '@/features/goals/repository';
import { saveCategory, saveProject, saveTask, saveTimeEntry } from '@/features/data/service';
import { savePlannerItem } from '@/features/planner/repository';
import i18n from '@/locales/i18n';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';
import { deleteEntity, listEntities } from '@/services/database/entities';
import type { SyncEntityType } from '@/services/api/contracts';
import { dayKey } from '@/utils/dates';

/**
 * Development only: fills the signed-in account with two weeks of realistic data (projects with hourly rates,
 * categories, tasks, time entries, today's plan and goals), for App Store screenshots and demos. Everything goes
 * through the app's own save functions, so it syncs like real data; the ids are remembered so it can be removed again.
 * Use a separate demo account: the data is added to whatever account is signed in.
 */
type Seeded = { type: SyncEntityType; id: string }[];
const seededKey = 'demoSeed';

const texts = {
  tr: {
    categories: ['İş', 'Öğrenme', 'Spor', 'Kişisel'],
    projects: ['Mobil Uygulama', 'Web Sitesi Yenileme', 'Atlas Ajans', 'İngilizce'],
    tasks: [['Ödeme ekranı', 'Bildirimler', 'App Store hazırlığı'], ['Ana sayfa tasarımı', 'Blog altyapısı'], ['Kampanya görselleri', 'Aylık rapor'], ['Kelime çalışması']],
    work: ['Kodlama', 'Tasarım incelemesi', 'Hata düzeltme', 'Müşteri görüşmesi', 'Planlama', 'Kod incelemesi'],
    study: 'Ders', gym: 'Antrenman', run: 'Koşu', reading: 'Kitap okuma',
    plan: ['Sabah planlaması', 'Derin çalışma', 'Müşteri sunumu', 'Spor salonu', 'İngilizce dersi'],
    goals: ['Derin çalışma', 'Haftalık spor'],
  },
  en: {
    categories: ['Work', 'Learning', 'Fitness', 'Personal'],
    projects: ['Mobile App', 'Website Redesign', 'Atlas Agency', 'Spanish'],
    tasks: [['Checkout screen', 'Notifications', 'App Store prep'], ['Home page design', 'Blog setup'], ['Campaign visuals', 'Monthly report'], ['Vocabulary']],
    work: ['Coding', 'Design review', 'Bug fixing', 'Client call', 'Planning', 'Code review'],
    study: 'Lesson', gym: 'Workout', run: 'Run', reading: 'Reading',
    plan: ['Morning planning', 'Deep work', 'Client presentation', 'Gym', 'Spanish lesson'],
    goals: ['Deep work', 'Weekly fitness'],
  },
};

/** Small deterministic generator, so the demo looks the same every time. */
function random(seed: number) {
  let value = seed;
  return () => { value = (value * 1664525 + 1013904223) % 4294967296; return value / 4294967296; };
}

export async function hasDemoData() {
  const owner = useSession.getState().ownerId;
  if (!owner) return false;
  return !!(await kvGetJson<Seeded>(userKey(owner, seededKey)))?.length;
}

export async function seedDemoData(now = new Date()) {
  const owner = useSession.getState().ownerId;
  if (!owner) throw new Error('not_signed_in');
  const seeded: Seeded = (await kvGetJson<Seeded>(userKey(owner, seededKey))) ?? [];
  const add = (type: SyncEntityType, id: string) => { seeded.push({ type, id }); return id; };
  const text = i18n.language.startsWith('tr') ? texts.tr : texts.en;
  const currency = i18n.language.startsWith('tr') ? 'TRY' : 'USD';
  const rate = (value: number) => (currency === 'TRY' ? value : Math.round(value / 20));
  const rnd = random(7);

  try {
    const colors = ['blue', 'violet', 'green', 'orange'];
    const categories: string[] = [];
    for (let index = 0; index < text.categories.length; index++) {
      categories.push(add('Category', await saveCategory({ name: text.categories[index], color: colors[index], sortOrder: index })));
    }
    const [work, learning, fitness, personal] = categories;
    const projectSpecs = [
      { category: work, color: 'blue', rate: 900 }, { category: work, color: 'aqua', rate: 750 },
      { category: work, color: 'magenta', rate: 1100 }, { category: learning, color: 'violet', rate: null },
    ];
    const projects: string[] = [];
    for (let index = 0; index < projectSpecs.length; index++) {
      const spec = projectSpecs[index];
      projects.push(add('Project', await saveProject({
        name: text.projects[index], categoryId: spec.category, color: spec.color, status: 'Active', priority: 'Normal', sortOrder: index,
        hourlyRate: spec.rate ? rate(spec.rate) : null, currency: spec.rate ? currency : null,
      })));
    }
    for (let index = 0; index < projects.length; index++) {
      for (const [order, title] of text.tasks[index].entries()) {
        add('ProjectTask', await saveTask({ title, projectId: projects[index], status: order === 0 ? 'InProgress' : 'Pending', priority: 'Normal', sortOrder: order }));
      }
    }

    // Two weeks of tracked time: busy weekdays (this week a bit busier than the last), light weekends.
    const at = (day: Date, hour: number, minute = 0) => { const date = new Date(day); date.setHours(hour, minute, 0, 0); return date; };
    const entry = async (start: Date, minutes: number, activity: { projectId?: string | null; categoryId?: string | null; description: string }) => {
      const end = new Date(start.getTime() + minutes * 60_000);
      if (end.getTime() > now.getTime() - 60_000) return;
      add('TimeEntry', await saveTimeEntry({ startedAt: start.toISOString(), endedAt: end.toISOString(), activity: { ...activity, tags: [] } }));
    };
    for (let back = 13; back >= 0; back--) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      const weekday = day.getDay();
      const busy = back < 7 ? 1 : 0.85;
      if (weekday === 0 || weekday === 6) {
        await entry(at(day, 10, 30), 50 + Math.round(rnd() * 20), { categoryId: fitness, description: text.run });
        await entry(at(day, 16), 60 + Math.round(rnd() * 40), { categoryId: personal, description: text.reading });
        continue;
      }
      const main = projects[back % 3 === 0 ? 2 : back % 2 === 0 ? 1 : 0];
      await entry(at(day, 9, 5), 25, { projectId: projects[0], categoryId: work, description: text.work[4] });
      await entry(at(day, 9, 40), Math.round((150 + rnd() * 40) * busy), { projectId: main, categoryId: work, description: text.work[Math.floor(rnd() * 3)] });
      await entry(at(day, 13, 30), Math.round((110 + rnd() * 50) * busy), { projectId: projects[back % 2], categoryId: work, description: text.work[Math.floor(rnd() * 6)] });
      await entry(at(day, 15, 50), Math.round((70 + rnd() * 40) * busy), { projectId: projects[2], categoryId: work, description: text.work[3] });
      if (weekday % 2 === 1) await entry(at(day, 18, 45), 60, { categoryId: fitness, description: text.gym });
      if (weekday === 2 || weekday === 4) await entry(at(day, 20, 30), 45, { projectId: projects[3], categoryId: learning, description: text.study });
    }

    // Today's plan: what is done is ticked, the rest is still ahead.
    const today = dayKey(now);
    const nowMinute = now.getHours() * 60 + now.getMinutes();
    const plans = [
      { title: text.plan[0], start: 9 * 60, length: 30, projectId: projects[0], categoryId: work, color: 'blue' },
      { title: text.plan[1], start: 9 * 60 + 30, length: 150, projectId: projects[0], categoryId: work, color: 'blue' },
      { title: text.plan[2], start: 14 * 60, length: 60, projectId: projects[2], categoryId: work, color: 'magenta' },
      { title: text.plan[3], start: 18 * 60 + 30, length: 75, projectId: null, categoryId: fitness, color: 'green' },
      { title: text.plan[4], start: 20 * 60 + 30, length: 45, projectId: projects[3], categoryId: learning, color: 'violet' },
    ];
    for (const plan of plans) {
      add('PlannerItem', await savePlannerItem({
        title: plan.title, notes: null, date: today, startMinute: plan.start, durationMinutes: plan.length, color: plan.color,
        projectId: plan.projectId, categoryId: plan.categoryId, completed: plan.start + plan.length <= nowMinute,
      }, null));
    }

    add('Goal', await saveGoal({ title: text.goals[0], period: 'Daily', targetMinutes: 240, categoryId: work, projectId: null, color: null, isArchived: false }));
    add('Goal', await saveGoal({ title: text.goals[1], period: 'Weekly', targetMinutes: 180, categoryId: fitness, projectId: null, color: null, isArchived: false }));
  } finally {
    await kvSetJson(userKey(owner, seededKey), seeded);
  }
  return seeded.length;
}

/** Removes what `seedDemoData` added (entries first, categories last, so nothing points to a removed record). */
export async function removeDemoData() {
  const owner = useSession.getState().ownerId;
  if (!owner) throw new Error('not_signed_in');
  const seeded = (await kvGetJson<Seeded>(userKey(owner, seededKey))) ?? [];
  const order: SyncEntityType[] = ['TimeEntry', 'PlannerItem', 'Goal', 'ProjectTask', 'Project', 'Category'];
  const existing = new Map<SyncEntityType, Set<string>>();
  for (const type of order) existing.set(type, new Set((await listEntities(owner, type as 'Category')).map(item => item.id)));
  for (const type of order) {
    for (const item of seeded.filter(entry => entry.type === type)) {
      if (existing.get(type)?.has(item.id)) await deleteEntity(owner, type, item.id);
    }
  }
  await kvSetJson(userKey(owner, seededKey), []);
  return seeded.length;
}
