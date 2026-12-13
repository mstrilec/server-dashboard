import type { ContainerSummary, McState, MetricsSnapshot } from '@sd/shared';
import { lazy, Suspense } from 'react';
import { useSmart } from '../../lib/smart';
import { useSystemInfo } from '../../lib/system';
import { useChannel, useChannelError } from '../../lib/ws';
import { HostWindow } from './HostWindow';
import { McWidget } from './McWidget';
import { MoodWindow } from './MoodWindow';
import { Neofetch } from './Neofetch';
import { NetworkWindow } from './NetworkWindow';
import { ScheduleWidget } from './ScheduleWidget';
import { TopContainers } from './TopContainers';

const NO_CONTAINERS: ContainerSummary[] = [];

// Recharts is most of the bundle weight; load it after the rest of the page.
const HistoryCharts = lazy(() =>
  import('./HistoryCharts').then((m) => ({ default: m.HistoryCharts })),
);

/**
 * Layout A. From 1024 px a 12-column grid:
 *   rows 1–2  neofetch (1–7)        | host (8–12), network (8–12)
 *   rows 3–4  containers (1–4), schedule (5–7) | minecraft (8–12), mood (8–12)
 *   row 5     history (1–12)
 * Narrower, one column in DOM order: host, minecraft, mood, containers, schedule,
 * neofetch, network, history.
 */
export function OverviewPage() {
  const system = useSystemInfo();
  const smart = useSmart();
  const metrics = useChannel<MetricsSnapshot>('metrics');
  const containers = useChannel<ContainerSummary[]>('containers');
  const mc = useChannel<McState>('minecraft');
  const dockerError = useChannelError('containers');

  return (
    <div className="flex flex-col gap-4 px-4 py-4 lg:grid lg:grid-cols-12 lg:gap-[22px] lg:px-6 lg:py-6">
      <h1 className="sr-only">Overview</h1>
      <HostWindow
        metrics={metrics}
        smart={smart.data}
        index={2}
        className="lg:col-span-5 lg:col-start-8 lg:row-start-1"
      />
      <McWidget mc={mc} index={4} className="lg:col-span-5 lg:col-start-8 lg:row-start-3" />
      <MoodWindow index={4} className="lg:col-span-5 lg:col-start-8 lg:row-start-4" />
      <TopContainers
        containers={containers ?? NO_CONTAINERS}
        error={dockerError}
        index={4}
        className="lg:col-span-4 lg:col-start-1 lg:row-span-2 lg:row-start-3"
      />
      <ScheduleWidget
        index={4}
        className="lg:col-span-3 lg:col-start-5 lg:row-span-2 lg:row-start-3"
      />
      <Neofetch
        info={system.data}
        metrics={metrics}
        containerCount={containers ? containers.length : null}
        smart={smart.data}
        index={1}
        className="lg:col-span-7 lg:col-start-1 lg:row-span-2 lg:row-start-1"
      />
      <NetworkWindow
        metrics={metrics}
        index={3}
        className="lg:col-span-5 lg:col-start-8 lg:row-start-2"
      />
      <Suspense>
        <HistoryCharts
          memoryTotalBytes={metrics?.memory.totalBytes ?? null}
          index={5}
          className="lg:col-span-12 lg:row-start-5"
        />
      </Suspense>
    </div>
  );
}
