// "What's new": release notes shown once after an update. Pure (no React Native): covered by Node tests.

/** Icons the screen knows (mapped to lucide icons in app/whats-new.tsx). */
export type ReleaseIcon = 'mic' | 'toggle' | 'newspaper' | 'calendar' | 'target' | 'widget' | 'sparkles';

/** One release: its version and highlights. Texts live in the locales under `whatsNew.items.<id>`. */
export type Release = { version: string; items: { id: string; icon: ReleaseIcon }[] };

/** Newest first. Add an entry for each release that has something worth telling. */
export const RELEASES: Release[] = [
  {
    version: '1.0.0',
    items: [
      { id: 'siri', icon: 'mic' },
      { id: 'controlCenter', icon: 'toggle' },
      { id: 'recap', icon: 'newspaper' },
      { id: 'calendar', icon: 'calendar' },
      { id: 'goals', icon: 'target' },
    ],
  },
];

/** Compares dotted versions numerically ("1.10.0" > "1.9.2"); missing parts count as 0, junk as 0. */
export function compareVersions(a: string, b: string) {
  const parts = (value: string) => value.split('.').map(part => Number.parseInt(part, 10) || 0);
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

/**
 * The release to show after an update: the newest one between the last version seen and the current one.
 * Nothing on a fresh install (`lastSeen` null: everything is new, the welcome tour covers it) or a downgrade.
 */
export function releaseToShow(lastSeen: string | null, current: string, releases: Release[] = RELEASES): Release | null {
  if (!lastSeen || compareVersions(current, lastSeen) <= 0) return null;
  return releases.find(release => compareVersions(release.version, lastSeen) > 0 && compareVersions(release.version, current) <= 0) ?? null;
}

/** The notes for a version (or the newest up to it), for "What's new" opened from About. */
export function releaseFor(version: string, releases: Release[] = RELEASES): Release | null {
  return releases.find(release => compareVersions(release.version, version) <= 0) ?? releases[releases.length - 1] ?? null;
}
