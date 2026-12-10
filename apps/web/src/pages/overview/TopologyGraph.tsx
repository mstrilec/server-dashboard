import type { Topology, TopologyNode } from '@sd/shared';
import { StatusSquare } from '../../components/StatusSquare';
import { cn } from '../../lib/cn';
import { formatUptime } from '../../lib/format';
import { nodeStatusText, nodeTone } from './topology';

const WIRE = 'border-wire';

function NodeCard({
  node,
  selected,
  onSelect,
}: {
  node: TopologyNode;
  selected: boolean;
  onSelect: () => void;
}) {
  const planned = node.kind === 'planned';
  const tone = nodeTone(node);
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'block w-full rounded-lg border-[1.5px] px-3.5 py-[11px] text-left text-[13px]',
        'transition-colors duration-150',
        planned ? 'border-dashed bg-transparent' : 'bg-raise',
        selected ? 'border-lamp' : 'border-line hover:border-wire',
      )}
    >
      <span
        className={cn(
          'mb-0.5 flex items-center gap-[7px] text-sm',
          planned ? 'font-medium text-mute' : 'font-semibold',
        )}
      >
        {tone && <StatusSquare tone={tone} />}
        <span className="truncate">{node.label}</span>
      </span>
      <span className="block text-mute">{nodeStatusText(node)}</span>
    </button>
  );
}

/**
 * One side of the schema. Each node carries its own stub to the column's
 * spine and its own piece of the spine, so the lines meet node centres
 * whatever the node heights are.
 */
function Column({
  side,
  nodes,
  selectedId,
  onSelect,
}: {
  side: 'left' | 'right';
  nodes: TopologyNode[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const left = side === 'left';
  return (
    <div className="flex flex-col gap-[26px]">
      {nodes.map((n, i) => {
        const selected = n.id === selectedId;
        return (
          <div key={n.id} className={cn('relative', left ? 'pr-5' : 'pl-5')}>
            <NodeCard node={n} selected={selected} onSelect={() => onSelect(n.id)} />
            <span
              aria-hidden
              className={cn(
                'absolute top-1/2 w-5 border-t-[1.5px]',
                left ? 'right-0' : 'left-0',
                selected ? 'border-lamp' : WIRE,
              )}
            />
            {nodes.length > 1 && (
              <span
                aria-hidden
                className={cn(
                  'absolute',
                  left ? 'right-0 border-r-[1.5px]' : 'left-0 border-l-[1.5px]',
                  i === 0 ? 'top-1/2' : '-top-[13px]',
                  i === nodes.length - 1 ? 'bottom-1/2' : '-bottom-[13px]',
                  WIRE,
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Desktop schema: left services, the host in the middle, right services. */
export function TopologyGraph({
  topology,
  uptimeSec,
  selectedId,
  onSelect,
}: {
  topology: Topology;
  uptimeSec: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const left = topology.nodes.filter((n) => n.side === 'left');
  const right = topology.nodes.filter((n) => n.side === 'right');
  const { host } = topology;
  const facts = [host.os !== 'unknown' ? host.os : null, `працює ${formatUptime(uptimeSec)}`]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      role="group"
      aria-label="Схема сервера"
      className="grid grid-cols-[minmax(0,1fr)_34px_auto_34px_minmax(0,1fr)] items-center py-6"
    >
      <Column side="left" nodes={left} selectedId={selectedId} onSelect={onSelect} />
      <div className={cn(left.length > 0 && `border-t-[1.5px] ${WIRE}`)} />
      <div className="max-w-72 rounded-lg border-[1.5px] border-hub-line bg-raise px-5 py-4 text-[13px]">
        <b className="mb-1 block font-display text-base font-bold">{host.label}</b>
        <span className="text-mute">{facts}</span>
      </div>
      <div className={cn(right.length > 0 && `border-t-[1.5px] ${WIRE}`)} />
      <Column side="right" nodes={right} selectedId={selectedId} onSelect={onSelect} />
    </div>
  );
}
