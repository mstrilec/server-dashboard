const TONES = {
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  bad: 'var(--bad)',
  off: 'var(--mut)',
} as const;

export function StatusDot({ tone }: { tone: keyof typeof TONES }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ background: TONES[tone] }}
    />
  );
}
