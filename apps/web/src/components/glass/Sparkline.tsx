export function sparkPoints(values: number[], w: number, h: number, max?: number): string {
  if (values.length === 0) return '';
  const top = max ?? Math.max(...values);
  const scale = top > 0 ? top : 1;
  const last = values.length - 1;
  return values
    .map((v, i) => {
      const x = last === 0 ? 0 : (i / last) * w;
      const y = Math.min(h - 1, Math.max(1, h - 1 - (v / scale) * (h - 2)));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

const WIDTH = 300;

export function Sparkline({
  values,
  max,
  height = 40,
  color = 'var(--ac)',
  label,
}: {
  values: number[];
  max?: number;
  height?: number;
  color?: string;
  label: string;
}) {
  return (
    <svg
      role="img"
      aria-label={label}
      className="block w-full"
      height={height}
      viewBox={`0 0 ${WIDTH} ${height}`}
      preserveAspectRatio="none"
    >
      <polyline
        points={sparkPoints(values, WIDTH, height, max)}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
