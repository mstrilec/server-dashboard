import type { WorldState } from '@sd/shared';
import { worldGlyph, worldLabel } from '../../lib/world';
import { useMediaQuery } from '../../lib/use-media-query';

/** The world in the top bar: the full line from 768 px, the phase glyph on a phone. */
export function WorldBadge({ world }: { world: WorldState | undefined }) {
  const wide = useMediaQuery('(min-width: 768px)');
  const label = worldLabel(world);
  if (!label) return null;
  if (wide) return <span>{label}</span>;
  return (
    <span role="img" aria-label={label} title={label} className="text-[15px] text-mut">
      {worldGlyph(world)}
    </span>
  );
}
