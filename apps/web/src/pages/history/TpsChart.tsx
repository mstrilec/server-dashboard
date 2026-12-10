import type { HistoryEvent, TpsPoint } from '@sd/shared';
import { CartesianGrid, Line, LineChart, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Window } from '../../components/glass/Window';
import { eventText, useRecentLags, useTps, worstLags } from '../../lib/history';
import { formatClock } from '../../lib/time';

const AXIS_TICK = { fill: 'var(--mut)', fontSize: 11 };

/** TPS of the sample closest in time to `at`. */
function nearestTps(points: TpsPoint[], at: number): number | null {
  let best: TpsPoint | null = null;
  for (const p of points) if (!best || Math.abs(p.at - at) < Math.abs(best.at - at)) best = p;
  return best?.tps ?? null;
}

function ChartTooltip({
  active,
  payload,
  tz,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TpsPoint }>;
  tz: string;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="rounded-md border border-line bg-s1 px-2.5 py-1.5 text-xs">
      <div className="text-mut tabular-nums">{formatClock(p.at, tz)}</div>
      <div className="font-semibold tabular-nums">
        {p.tps.toFixed(1)} tps · {Math.round(p.mspt)} мс
      </div>
    </div>
  );
}

function Chart({ points, lags, tz }: { points: TpsPoint[]; lags: HistoryEvent[]; tz: string }) {
  const min = Math.min(...points.map((p) => p.tps));
  const times = [...points.map((p) => p.at), ...lags.map((l) => l.at)];
  return (
    <LineChart
      responsive
      data={points}
      style={{ width: '100%', height: 160 }}
      margin={{ top: 6, right: 16, bottom: 0, left: 0 }}
      className="tabular-nums"
    >
      <CartesianGrid stroke="var(--line)" vertical={false} />
      <XAxis
        dataKey="at"
        type="number"
        scale="time"
        domain={[Math.min(...times), Math.max(...times)]}
        tickFormatter={(at: number) => formatClock(at, tz)}
        tick={AXIS_TICK}
        tickLine={false}
        axisLine={false}
        minTickGap={36}
      />
      <YAxis
        domain={[0, 20]}
        ticks={[0, 10, 20]}
        tick={AXIS_TICK}
        tickLine={false}
        axisLine={false}
        width={28}
      />
      <Tooltip
        cursor={{ stroke: 'var(--line)', strokeWidth: 1 }}
        content={(props) => <ChartTooltip {...props} tz={tz} />}
        isAnimationActive={false}
      />
      <Line
        type="monotone"
        dataKey="tps"
        stroke="var(--c2)"
        strokeWidth={1.5}
        dot={false}
        activeDot={{ r: 3, fill: 'var(--c2)', stroke: 'none' }}
        isAnimationActive={false}
      />
      {lags.map((l) => (
        <ReferenceDot
          key={l.id}
          x={l.at}
          y={nearestTps(points, l.at) ?? min}
          r={3.5}
          fill="var(--bad)"
          stroke="none"
        />
      ))}
    </LineChart>
  );
}

/** Overworld TPS over 24 hours with lag dots, and the three worst lags under it. */
export function TpsChart({
  tz,
  index,
  className,
}: {
  tz: string;
  index?: number;
  className?: string;
}) {
  const tps = useTps();
  const lags = useRecentLags();
  const lagList = lags.data ?? [];
  const worst = worstLags(lagList);

  let body;
  if (tps.isPending) body = <p className="text-[13px] text-mut">завантажую…</p>;
  else if (tps.isError) body = <ErrorNotice>{tps.error.message}</ErrorNotice>;
  else if (tps.data.length === 0) body = <p className="text-[13px] text-mut">даних ще немає</p>;
  else body = <Chart points={tps.data} lags={lagList} tz={tz} />;

  return (
    <Window title="tps за добу" index={index} className={className}>
      <div className="flex flex-col gap-3">
        {body}
        {lags.isError ? (
          <ErrorNotice>{lags.error.message}</ErrorNotice>
        ) : (
          worst.length > 0 && (
            <div>
              <h3 className="mb-1 text-[12px] text-mut">найгірші моменти</h3>
              <ul className="flex flex-col gap-0.5 text-[13px] text-sub tabular-nums">
                {worst.map((l) => (
                  <li key={l.id}>
                    {formatClock(l.at, tz)} {eventText(l)}
                  </li>
                ))}
              </ul>
            </div>
          )
        )}
      </div>
    </Window>
  );
}
