const TONES = {
  ac: 'var(--ac)',
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  bad: 'var(--bad)',
} as const;

export function Bar({
  value,
  tone = 'ac',
  label,
}: {
  value: number;
  tone?: keyof typeof TONES;
  label: string;
}) {
  const v = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={Math.round(v * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 overflow-hidden rounded-[3px] bg-s0"
    >
      <i
        className="block h-full rounded-[3px]"
        style={{
          width: `${v * 100}%`,
          background: TONES[tone],
          transition: 'width .8s cubic-bezier(.2,.8,.2,1)',
        }}
      />
    </div>
  );
}
