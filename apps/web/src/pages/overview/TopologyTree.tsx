import type { ContainerSummary, McState, Topology, TopologyNode } from '@sd/shared';
import { StatusSquare } from '../../components/StatusSquare';
import { cn } from '../../lib/cn';
import { formatUptime } from '../../lib/format';
import { NodePanel, StartMinecraftButton } from './NodePanel';
import { nodeStatusText, nodeTone } from './topology';

function TreeItem({
  node,
  last,
  expanded,
  onToggle,
  containers,
  mc,
}: {
  node: TopologyNode;
  last: boolean;
  expanded: boolean;
  onToggle: () => void;
  containers: ContainerSummary[];
  mc: McState | undefined;
}) {
  const tone = nodeTone(node);
  const expandable = node.kind === 'project' || node.kind === 'minecraft';
  const canStart =
    node.kind === 'minecraft' && (mc?.status === 'stopped' || mc?.status === 'crashed');
  const panelId = `node-panel-${node.id}`;

  const title = (
    <>
      <b className="block truncate text-sm font-semibold">{node.label}</b>
      <span className="block text-[13px] text-mute">{nodeStatusText(node)}</span>
    </>
  );

  return (
    <li className="relative pt-2.5 pl-4">
      {/* Spine from the hub down past this item. The last item stops at its own centre. */}
      {!last && (
        <span aria-hidden className="absolute top-0 bottom-0 left-0 border-l-[1.5px] border-wire" />
      )}
      <div className="relative">
        <span aria-hidden className="absolute top-1/2 -left-4 w-4 border-t-[1.5px] border-wire" />
        {last && (
          <span
            aria-hidden
            className="absolute -top-2.5 bottom-1/2 -left-4 border-l-[1.5px] border-wire"
          />
        )}
        <div
          className={cn(
            'flex items-center gap-2 rounded-lg border-[1.5px] bg-raise px-3 py-2.5',
            expanded ? 'border-lamp' : 'border-line',
          )}
        >
          {tone && <StatusSquare tone={tone} />}
          {expandable ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={onToggle}
              className="min-w-0 flex-1 text-left"
            >
              {title}
            </button>
          ) : (
            <div className="min-w-0 flex-1">{title}</div>
          )}
          {canStart && <StartMinecraftButton />}
        </div>
      </div>
      {expanded && (
        <div id={panelId} className="mt-2 flex flex-col rounded-lg border border-line bg-raise p-3">
          <NodePanel node={node} containers={containers} mc={mc} layout="inline" />
        </div>
      )}
    </li>
  );
}

/** Phone schema: the host on top, services as a vertical tree under it. */
export function TopologyTree({
  topology,
  uptimeSec,
  expandedId,
  onToggle,
  containers,
  mc,
}: {
  topology: Topology;
  uptimeSec: number;
  expandedId: string | null;
  onToggle: (id: string) => void;
  containers: ContainerSummary[];
  mc: McState | undefined;
}) {
  // Planned services only make sense on the wide schema; the phone shows what runs.
  const nodes = topology.nodes.filter((n) => n.kind !== 'planned');

  return (
    <div className="flex flex-col">
      <div className="rounded-lg border-[1.5px] border-hub-line bg-raise px-4 py-3.5 text-[13px]">
        <b className="mb-0.5 block font-display text-[15px] font-bold">{topology.host.label}</b>
        <span className="text-mute">працює {formatUptime(uptimeSec)}</span>
      </div>
      {nodes.length > 0 && (
        // Indented so the spine meets the flat part of the hub's bottom edge, not its corner.
        <ul aria-label="Схема сервера" className="flex flex-col pl-3.5">
          {nodes.map((n, i) => (
            <TreeItem
              key={n.id}
              node={n}
              last={i === nodes.length - 1}
              expanded={n.id === expandedId}
              onToggle={() => onToggle(n.id)}
              containers={containers}
              mc={mc}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
