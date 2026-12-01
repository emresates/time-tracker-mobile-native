import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from 'react-native';
import { useCategories, useProjects, useTasks } from '../../src/features/data';
import { Button, Copy, duration, Feedback, Input, Screen, Section } from '../../src/features/ui';
import { categories, projects, tasks } from '../../src/services/api';

export default function Projects() {
  const client = useQueryClient();
  const [projectId, setProjectId] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [title, setTitle] = useState('');
  const list = useProjects();
  const categoryList = useCategories();
  const taskList = useTasks(projectId);
  const project = list.data?.find(item => item.id === projectId);
  const summary = useQuery({ queryKey: ['summary', projectId], queryFn: () => projects.summary(projectId), enabled: !!projectId });
  const change = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSettled: async () => {
      await Promise.all(['projects', 'categories', 'tasks', 'summary', 'sync'].map(key => client.invalidateQueries({ queryKey: [key] })));
    },
  });

  function confirm(label: string, operation: () => Promise<unknown>) {
    Alert.alert(label, 'Bu işlem geri alınamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: () => change.mutate(operation) },
    ]);
  }

  return (
    <Screen title="Projeler">
      <Feedback busy={change.isPending} error={change.error} />
      {project ? (
        <>
          <Button label="Tüm projeler" secondary onPress={() => { setProjectId(''); setName(''); setTitle(''); change.reset(); }} />
          <Section title={project.data.name}>
            <Feedback busy={summary.isPending} error={summary.error} />
            {summary.data && <Copy>{summary.data.completedTasks}/{summary.data.taskCount} görev · {duration(summary.data.durationSeconds)}</Copy>}
            <Input label="Proje adı" value={name} onChangeText={setName} maxLength={120} />
            <Button label="Adı güncelle" disabled={change.isPending || !name.trim()} onPress={() =>
              change.mutate(() => projects.update(project, { ...project.data, name: name.trim() }))} />
            <Button label={project.isArchived ? 'Arşivden çıkar' : 'Arşivle'} secondary disabled={change.isPending} onPress={() =>
              change.mutate(() => projects.update(project, { ...project.data, status: project.isArchived ? 'Active' : 'Archived' }))} />
            <Button label="Projeyi sil" secondary disabled={change.isPending} onPress={() => confirm('Proje silinsin mi?', async () => {
              await projects.remove(project);
              setProjectId('');
              setName('');
            })} />
          </Section>
          <Section title="Görevler">
            <Input label="Yeni görev" value={title} onChangeText={setTitle} maxLength={200} />
            <Button label="Görev ekle" disabled={change.isPending || !title.trim()} onPress={() => change.mutate(async () => {
              await tasks.create({ title: title.trim(), projectId });
              setTitle('');
            })} />
            <Feedback busy={taskList.isPending} error={taskList.error} />
            {taskList.data?.length === 0 && <Copy muted>Henüz görev yok.</Copy>}
            {taskList.data?.map(item => (
              <Button key={item.id} label={(item.data.status === 'Completed' ? '✓ ' : '○ ') + item.data.title}
                secondary disabled={change.isPending}
                onPress={() => change.mutate(() => tasks.update(item, { ...item.data, status: item.data.status === 'Completed' ? 'Pending' : 'Completed' }))} />
            ))}
          </Section>
        </>
      ) : (
        <>
          <Section title="Projeler">
            <Input label="Yeni proje adı" value={name} onChangeText={setName} maxLength={120} />
            <Button label="Proje ekle" disabled={change.isPending || !name.trim()} onPress={() => change.mutate(async () => {
              await projects.create({ name: name.trim() });
              setName('');
            })} />
            <Feedback busy={list.isPending} error={list.error} />
            {list.isError && <Button label="Projeleri yenile" secondary onPress={() => void list.refetch()} />}
            {list.data?.length === 0 && <Copy muted>Henüz proje yok.</Copy>}
            {list.data?.map(item => (
              <Button key={item.id} label={item.data.name + (item.isArchived ? ' · Arşivde' : '')} secondary
                onPress={() => { setProjectId(item.id); setName(item.data.name); change.reset(); }} />
            ))}
          </Section>
          <Section title="Kategoriler">
            <Input label="Yeni kategori adı" value={category} onChangeText={setCategory} maxLength={120} />
            <Button label="Kategori ekle" disabled={change.isPending || !category.trim()} onPress={() => change.mutate(async () => {
              await categories.create({ name: category.trim() });
              setCategory('');
            })} />
            <Feedback busy={categoryList.isPending} error={categoryList.error} />
            {categoryList.data?.map(item => <Copy key={item.id}>{item.data.name}{item.data.isArchived ? ' · Arşivde' : ''}</Copy>)}
          </Section>
        </>
      )}
    </Screen>
  );
}
