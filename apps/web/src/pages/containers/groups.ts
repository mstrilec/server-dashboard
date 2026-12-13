import type { ContainerSummary } from '@sd/shared';

/** Window title for containers outside any Compose project. */
export const STANDALONE = 'other';

export const label = (c: ContainerSummary) => c.service ?? c.name;
const byLabel = (a: ContainerSummary, b: ContainerSummary) =>
  label(a).localeCompare(label(b), 'en') || a.id.localeCompare(b.id);

export interface ContainerGroup {
  /** The Compose project; null for containers outside any project. */
  project: string | null;
  containers: ContainerSummary[];
}

/** Projects A–Z, containers without a project last; rows by name. */
export function groupContainers(list: ContainerSummary[]): ContainerGroup[] {
  const byProject = new Map<string | null, ContainerSummary[]>();
  for (const c of list) {
    const key = c.project || null;
    const group = byProject.get(key);
    if (group) group.push(c);
    else byProject.set(key, [c]);
  }
  return [...byProject]
    .map(([project, containers]) => ({ project, containers: containers.sort(byLabel) }))
    .sort((a, b) => {
      if (a.project === null) return 1;
      if (b.project === null) return -1;
      return a.project.localeCompare(b.project, 'en');
    });
}
