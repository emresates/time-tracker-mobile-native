// Reads CSV exports (one file per collection) into the same Backup shape as a JSON export, so both go through the
// one importer. Pure, so Node tests cover it. Files edited in a spreadsheet are expected: delimiter, BOM, the
// formula-injection guard added on export, and common local date formats are all handled.
import { ImportFileError, importKinds, type Backup, type ImportKind, assertImportSize } from './importer';

// --- RFC 4180 parsing --------------------------------------------------------------------------------------------

/** The delimiter of the header line: comma, semicolon (spreadsheets in many locales, Turkish included) or tab. */
export function detectDelimiter(text: string) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && char in counts) counts[char as keyof typeof counts]++;
  }
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return (count > 0 ? best : ',') as keyof typeof counts;
}

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(cells => cells.some(value => value.trim() !== ''));
}

/** Undoes the export's guard against spreadsheet formulas ("'=x" → "=x"). */
const unguard = (value: string) => (/^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value);

// --- Values ------------------------------------------------------------------------------------------------------

const blank = (value: string | undefined) => (value === undefined || value.trim() === '' ? null : value.trim());
const intOf = (value: string | undefined) => {
  const v = blank(value);
  if (v === null || !/^-?\d+$/.test(v)) return null;
  return Number(v);
};
const boolOf = (value: string | undefined) => {
  const v = blank(value)?.toLocaleLowerCase('tr');
  if (v === undefined || v === null) return null;
  if (['true', '1', 'yes', 'evet', 'doğru', 'dogru', 'x'].includes(v)) return true;
  if (['false', '0', 'no', 'hayır', 'hayir', 'yanlış', 'yanlis'].includes(v)) return false;
  return null;
};
const pad = (value: string | number) => String(value).padStart(2, '0');

/** "YYYY-MM-DD", or "DD.MM.YYYY" / "DD/MM/YYYY" as written by spreadsheets in day-first locales. */
export function dayOf(value: string | undefined) {
  const v = blank(value);
  if (!v) return null;
  let match = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(v);
  return match ? `${match[3]}-${pad(match[2])}-${pad(match[1])}` : null;
}

/**
 * An instant as ISO 8601. Values with a zone (the export's own) are kept; "YYYY-MM-DD HH:mm[:ss]" and
 * "DD.MM.YYYY HH:mm[:ss]" without one are read as this device's local time.
 */
export function instantOf(value: string | undefined) {
  const v = blank(value);
  if (!v) return null;
  if (/T.*(Z|[+-]\d{2}:?\d{2})$/.test(v)) return Number.isNaN(Date.parse(v)) ? null : new Date(v).toISOString();
  const match = /^(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[./](\d{1,2})[./](\d{4}))[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(v);
  if (!match) return null;
  const [year, month, dayNumber] = match[1] ? [match[1], match[2], match[3]] : [match[6], match[5], match[4]];
  const date = new Date(Number(year), Number(month) - 1, Number(dayNumber), Number(match[7]), Number(match[8]), Number(match[9] ?? 0));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Seconds from "5400" or "1:30:00" / "90:00" (h:mm:ss or m:ss as in most time-tracking exports). */
export function secondsOf(value: string | undefined) {
  const v = blank(value);
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v);
  const parts = v.split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !Number.isFinite(part))) return null;
  return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
}

const jsonOf = (value: string | undefined): unknown => {
  const v = blank(value);
  if (!v) return null;
  try { return JSON.parse(v); } catch { return null; }
};
const listOf = (value: string | undefined) => (blank(value) ?? '').split(/[;,]/).map(item => item.trim()).filter(Boolean);

// --- Collections -------------------------------------------------------------------------------------------------

/** Header → field: case, spaces, "_", "-" and the export's "data."/"activity." prefixes are ignored. */
const normalize = (header: string) => header.trim().toLocaleLowerCase('en').replace(/^(data|activity)\./, '').replace(/[\s_.-]/g, '');

const aliases: Record<string, string[]> = {
  startedat: ['startedat', 'start', 'starttime', 'startdatetime'],
  endedat: ['endedat', 'end', 'endtime', 'enddatetime', 'stoppedat'],
  durationseconds: ['durationseconds', 'durationsec', 'duration', 'seconds'],
  description: ['description', 'desc'],
};

type Row = (field: string) => string | undefined;

function rowReader(headers: string[], cells: string[]): Row {
  const index = new Map(headers.map((header, i) => [normalize(header), i]));
  return field => {
    for (const name of aliases[field] ?? [field]) {
      const i = index.get(name);
      if (i !== undefined) return cells[i] === undefined ? undefined : unguard(cells[i]);
    }
    return undefined;
  };
}

/** Which collection a file holds: from its name (the export's "lifetracker-<collection>-…") or its columns. */
export function collectionOf(name: string, headers: string[]): ImportKind | null {
  const lower = name.toLocaleLowerCase('en');
  for (const kind of ['plannerSeries', 'timeEntries', 'categories', 'projects', 'tasks', 'planner'] as const) {
    if (lower.includes(kind.toLocaleLowerCase('en'))) return kind;
  }
  const has = (field: string) => (aliases[field] ?? [field]).some(alias => headers.map(normalize).includes(alias));
  if (has('startedat') && (has('endedat') || has('durationseconds'))) return 'timeEntries';
  if (has('startdate') && has('startminute') && has('rule')) return 'plannerSeries';
  if (has('date') && has('startminute')) return 'planner';
  if (has('title') && has('projectid')) return 'tasks';
  if (has('name') && (has('parentcategoryid') || (has('isarchived') && !has('status')))) return 'categories';
  if (has('name')) return 'projects';
  return null;
}

const toRecord: Record<Exclude<ImportKind, 'dayTemplates'>, (get: Row) => Record<string, unknown>> = {
  categories: get => ({
    id: blank(get('id')), name: blank(get('name')), description: blank(get('description')), parentCategoryId: blank(get('parentcategoryid')),
    color: blank(get('color')), icon: blank(get('icon')), sortOrder: intOf(get('sortorder')), isArchived: boolOf(get('isarchived')) === true,
  }),
  projects: get => ({
    id: blank(get('id')), name: blank(get('name')), description: blank(get('description')), categoryId: blank(get('categoryid')),
    color: blank(get('color')), icon: blank(get('icon')), status: blank(get('status')), priority: blank(get('priority')),
    estimatedDurationSeconds: intOf(get('estimateddurationseconds')), startDate: dayOf(get('startdate')), dueDate: dayOf(get('duedate')),
    sortOrder: intOf(get('sortorder')),
  }),
  tasks: get => ({
    id: blank(get('id')),
    data: {
      title: blank(get('title')), projectId: blank(get('projectid')), parentTaskId: blank(get('parenttaskid')), description: blank(get('description')),
      status: blank(get('status')), priority: blank(get('priority')), estimatedDurationSeconds: intOf(get('estimateddurationseconds')),
      startDate: dayOf(get('startdate')), dueDate: dayOf(get('duedate')), sortOrder: intOf(get('sortorder')),
    },
    completedAt: instantOf(get('completedat')),
  }),
  timeEntries: get => {
    const startedAt = instantOf(get('startedat'));
    let endedAt = instantOf(get('endedat'));
    const seconds = secondsOf(get('durationseconds'));
    // Start plus duration is enough (common in spreadsheets and other trackers' exports).
    if (!endedAt && startedAt && seconds && seconds > 0) endedAt = new Date(Date.parse(startedAt) + seconds * 1000).toISOString();
    return {
      id: blank(get('id')), startedAt, endedAt,
      activity: {
        description: blank(get('description')), projectId: blank(get('projectid')), projectTaskId: blank(get('projecttaskid')),
        categoryId: blank(get('categoryid')), tags: listOf(get('tags')),
      },
    };
  },
  planner: get => ({
    id: blank(get('id')), title: blank(get('title')), date: dayOf(get('date')), startMinute: intOf(get('startminute')),
    durationMinutes: intOf(get('durationminutes')), completed: boolOf(get('completed')) === true, projectId: blank(get('projectid')),
    categoryId: blank(get('categoryid')), notes: blank(get('notes')), color: blank(get('color')),
  }),
  plannerSeries: get => ({
    id: blank(get('id')), title: blank(get('title')), startDate: dayOf(get('startdate')), startMinute: intOf(get('startminute')),
    durationMinutes: intOf(get('durationminutes')), rule: jsonOf(get('rule')), occurrences: jsonOf(get('occurrences')) ?? [],
    notes: blank(get('notes')), color: blank(get('color')), projectId: blank(get('projectid')), categoryId: blank(get('categoryid')),
  }),
};

export type CsvFile = { name: string; text: string };
export type CsvBackup = { backup: Backup; files: { name: string; kind: ImportKind; rows: number }[]; ignored: string[] };

/**
 * Turns one or more CSV files into a Backup. Files whose collection cannot be told are listed in `ignored`.
 * Choosing related files together (for example projects and time entries) keeps the links between them.
 */
export function csvToBackup(files: CsvFile[]): CsvBackup {
  const backup = { exportedAt: null } as Backup;
  for (const kind of importKinds) backup[kind] = [];
  const recognized: CsvBackup['files'] = [];
  const ignored: string[] = [];
  for (const file of files) {
    const [headers, ...rows] = parseCsv(file.text);
    const kind = headers ? collectionOf(file.name, headers) : null;
    if (!headers || !kind || kind === 'dayTemplates') { ignored.push(file.name); continue; }
    for (const cells of rows) backup[kind].push(toRecord[kind](rowReader(headers, cells)));
    recognized.push({ name: file.name, kind, rows: rows.length });
  }
  if (!recognized.length) throw new ImportFileError('invalid_file');
  if (!importKinds.some(kind => backup[kind].length)) throw new ImportFileError('empty');
  assertImportSize(backup);
  return { backup, files: recognized, ignored };
}
