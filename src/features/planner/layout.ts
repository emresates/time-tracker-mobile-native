// Pure layout helpers for calendar timelines. No React Native imports: covered by Node tests.

export type TimedBlock = { id: string; start: number; end: number };
export type PlacedBlock<T extends TimedBlock> = T & { column: number; columns: number };

/**
 * Assigns overlapping blocks to side-by-side columns so none fully covers another.
 * Blocks that overlap transitively share a cluster and the same column count.
 */
export function placeBlocks<T extends TimedBlock>(blocks: T[]): PlacedBlock<T>[] {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const placed: PlacedBlock<T>[] = [];
  let cluster: PlacedBlock<T>[] = [];
  let clusterEnd = -Infinity;
  const columnsEnd: number[] = [];

  const closeCluster = () => {
    const columns = Math.max(1, ...cluster.map(block => block.column + 1));
    for (const block of cluster) block.columns = columns;
    placed.push(...cluster);
    cluster = [];
    columnsEnd.length = 0;
  };

  for (const block of sorted) {
    if (block.start >= clusterEnd && cluster.length) closeCluster();
    let column = columnsEnd.findIndex(end => end <= block.start);
    if (column === -1) { column = columnsEnd.length; columnsEnd.push(block.end); } else columnsEnd[column] = block.end;
    cluster.push({ ...block, column, columns: 1 });
    clusterEnd = Math.max(cluster.length === 1 ? -Infinity : clusterEnd, block.end);
  }
  if (cluster.length) closeCluster();
  return placed;
}

/** Clips an interval (ms) to one local day and returns minute offsets, or null when it does not touch the day. */
export function clipToDay(start: number, end: number, dayStart: number, dayEnd: number) {
  const from = Math.max(start, dayStart);
  const to = Math.min(end, dayEnd);
  if (!(to > from)) return null;
  return { startMinute: (from - dayStart) / 60_000, endMinute: (to - dayStart) / 60_000, continuesBefore: start < dayStart, continuesAfter: end > dayEnd };
}

export const snapMinutes = (minute: number, step = 15) => Math.round(minute / step) * step;
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
