import type { ContainerSummary, McState, MetricsSnapshot, Topology } from '@sd/shared';
import { lazy, Suspense, useState } from 'react';
import { LogoutButton } from '../../components/AppShell';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Button } from '../../components/ui/button';
import { useIsDesktop, useMediaQuery } from '../../lib/use-media-query';
import { useChannel, useChannelError } from '../../lib/ws';
import { Meters } from './Meters';
import { NodePanel } from './NodePanel';
import { TopologyGraph } from './TopologyGraph';
import { TopologyTree } from './TopologyTree';
import { useTopology } from './topology';

const NO_CONTAINERS: ContainerSummary[] = [];

// Recharts is most of the bundle weight; load it after the rest of the page.
const HistoryCharts = lazy(() =>
  import('./HistoryCharts').then((m) => ({ default: m.HistoryCharts })),
);

function SchemaState({ topology }: { topology: ReturnType<typeof useTopology> }) {
  if (topology.isPending) return <p className="py-6 text-[13px] text-mute">Завантажую схему…</p>;
  if (!topology.isError) return null;
  return (
    <div className="flex flex-col items-start gap-3 py-6">
      <p>{topology.error.message}. Схему не вдалося завантажити.</p>
      <Button onClick={() => void topology.refetch()}>Спробувати ще раз</Button>
    </div>
  );
}

export function OverviewPage() {
  const desktop = useIsDesktop();
  // The side panel needs room next to the schema; between 768 and 1024 it goes under it.
  const wide = useMediaQuery('(min-width: 1024px)');
  const topology = useTopology();
  const metrics = useChannel<MetricsSnapshot>('metrics');
  const containers = useChannel<ContainerSummary[]>('containers') ?? NO_CONTAINERS;
  const mc = useChannel<McState>('minecraft');
  const dockerError = useChannelError('containers');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const data: Topology | undefined = topology.data;
  const uptimeSec = metrics?.uptimeSec ?? data?.host.uptimeSec ?? 0;

  if (!desktop) {
    return (
      <div className="flex flex-col gap-5 px-4 pt-1 pb-6">
        <h1 className="sr-only">Огляд</h1>
        <Meters metrics={metrics} layout="rows" />
        {dockerError && <ErrorNotice>{dockerError}</ErrorNotice>}
        {data ? (
          <TopologyTree
            topology={data}
            uptimeSec={uptimeSec}
            expandedId={selectedId}
            onToggle={(id) => setSelectedId((cur) => (cur === id ? null : id))}
            containers={containers}
            mc={mc}
          />
        ) : (
          !dockerError && <SchemaState topology={topology} />
        )}
        <Suspense>
          <HistoryCharts memoryTotalBytes={metrics?.memory.totalBytes ?? null} />
        </Suspense>
        <LogoutButton variant="default" className="mt-2 self-start" />
      </div>
    );
  }

  // Desktop always shows a panel: the picked node, or the first one.
  const selected = data?.nodes.find((n) => n.id === selectedId) ?? data?.nodes[0];
  const panel = selected && (
    <NodePanel
      key={selected.id}
      node={selected}
      containers={containers}
      mc={mc}
      layout={wide ? 'aside' : 'block'}
    />
  );

  return (
    <div className="flex flex-col lg:grid lg:h-[calc(100dvh-56px)] lg:grid-cols-[minmax(0,1fr)_310px]">
      <div className="flex min-w-0 flex-col gap-[22px] px-[26px] py-[22px] lg:overflow-y-auto">
        <h1 className="sr-only">Огляд</h1>
        <Meters metrics={metrics} layout="columns" />
        {dockerError && <ErrorNotice>{dockerError}</ErrorNotice>}
        {data ? (
          <TopologyGraph
            topology={data}
            uptimeSec={uptimeSec}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
          />
        ) : (
          !dockerError && <SchemaState topology={topology} />
        )}
        {!wide && panel && (
          <div className="flex flex-col rounded-xl border border-line bg-raise p-5">{panel}</div>
        )}
        <Suspense>
          <HistoryCharts memoryTotalBytes={metrics?.memory.totalBytes ?? null} />
        </Suspense>
      </div>
      {wide && (
        <aside className="flex min-h-0 flex-col border-l border-line bg-raise p-5">{panel}</aside>
      )}
    </div>
  );
}
