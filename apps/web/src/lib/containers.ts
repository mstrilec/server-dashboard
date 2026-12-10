import type { ContainerSummary } from '@sd/shared';

/** Running → ok, crashed (dead or non-zero exit) → bad, anything else → off. */
export function containerTone(c: ContainerSummary): 'ok' | 'bad' | 'off' {
  if (c.state === 'running') return 'ok';
  if (c.state === 'dead' || (c.state === 'exited' && c.exitCode !== 0)) return 'bad';
  return 'off';
}
