import type { MetricsPoint } from '@sd/shared';
import { useQuery } from '@tanstack/react-query';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis, type AxisDomain } from 'recharts';
import { Window } from '../../components/glass/Window';
import { api } from '../../lib/api';

const GB = 1024 ** 3;
/** The server stores one point a minute. */
const REFRESH_MS = 60_000;

const time = (at: number) =>
  new Date(at).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

const AXIS_TICK = { fill: 'var(--mut)', fontSize: 11 };

interface Row {
  at: number;
  value: number | null;
}

interface Series {
  label: string;
  unit: string;
  rows: Row[];
  format: (v: number) => string;
  domain: AxisDomain;
}

function ChartTooltip({
  active,
  payload,
  series,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: Row }>;
  series: Series;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row || row.value === null) return null;
  return (
    <div className="rounded-md border border-line bg-s1 px-2.5 py-1.5 text-xs">
      <div className="text-mut tabular-nums">{time(row.at)}</div>
      <div className="font-semibold tabular-nums">
        {series.format(row.value)} {series.unit}
      </div>
    </div>
  );
}

function Chart({ series }: { series: Series }) {
  const hasData = series.rows.some((r) => r.value !== null);
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 text-[12px] text-mut">
        {series.label}, {series.unit}
      </figcaption>
      {hasData ? (
        <LineChart
          responsive
          data={series.rows}
          style={{ width: '100%', height: 120 }}
          margin={{ top: 4, right: 16, bottom: 0, left: 0 }}
          className="tabular-nums"
        >
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis
            dataKey="at"
            type="number"
            scale="time"
            domain={['dataMin', 'dataMax']}
            tickFormatter={time}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            minTickGap={36}
          />
          <YAxis
            domain={series.domain}
            tickFormatter={series.format}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={34}
            tickCount={3}
          />
          <Tooltip
            cursor={{ stroke: 'var(--line)', strokeWidth: 1 }}
            content={(props) => <ChartTooltip {...props} series={series} />}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke="var(--ac)"
            strokeWidth={1.5}
            dot={false}
            activeDot={{ r: 3, fill: 'var(--ac)', stroke: 'none' }}
            isAnimationActive={false}
            connectNulls={false}
          />
        </LineChart>
      ) : (
        <p className="flex h-[120px] items-center text-[13px] text-mut">sensor reports no data</p>
      )}
    </figure>
  );
}

/** CPU, memory and temperature over the last 24 hours, in their own window. */
export function HistoryCharts({
  memoryTotalBytes,
  index,
  className,
}: {
  memoryTotalBytes: number | null;
  index?: number;
  className?: string;
}) {
  const history = useQuery({
    queryKey: ['metrics-history'],
    queryFn: () => api<MetricsPoint[]>('/api/metrics/history'),
    refetchInterval: REFRESH_MS,
  });
  const points = history.data ?? [];

  let body;
  if (history.isPending) {
    body = null;
  } else if (history.isError) {
    body = (
      <p className="text-[13px] text-mut">{history.error.message}. Could not load the history.</p>
    );
  } else if (points.length < 2) {
    body = <p className="text-[13px] text-mut">History will appear in a few minutes</p>;
  } else {
    const series: Series[] = [
      {
        label: 'cpu',
        unit: '%',
        rows: points.map((p) => ({ at: p.at, value: p.cpu })),
        format: (v) => String(Math.round(v)),
        domain: [0, 100],
      },
      {
        label: 'memory',
        unit: 'GB',
        rows: points.map((p) => ({ at: p.at, value: p.memUsedBytes / GB })),
        format: (v) => String(v < 10 ? Number(v.toFixed(1)) : Math.round(v)),
        domain: [0, memoryTotalBytes ? Math.ceil(memoryTotalBytes / GB) : 'auto'],
      },
      {
        label: 'temperature',
        unit: '°C',
        rows: points.map((p) => ({ at: p.at, value: p.tempC })),
        format: (v) => String(Math.round(v)),
        domain: [(min: number) => Math.floor(min - 5), (max: number) => Math.ceil(max + 5)],
      },
    ];
    body = (
      <div className="grid gap-6 md:grid-cols-3">
        {series.map((s) => (
          <Chart key={s.label} series={s} />
        ))}
      </div>
    );
  }

  return (
    <Window title="last 24 hours" index={index} className={className}>
      {body}
    </Window>
  );
}
