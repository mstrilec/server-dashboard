import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { cn } from '../../lib/cn';

export interface SegmentedProps<V extends string> {
  value: V;
  onValueChange: (value: V) => void;
  options: ReadonlyArray<{ value: V; label: string }>;
  'aria-label': string;
  className?: string;
}

export function Segmented<V extends string>({
  value,
  onValueChange,
  options,
  className,
  ...aria
}: SegmentedProps<V>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      // Radix lets a single group be emptied by clicking the active item; keep one selected.
      onValueChange={(next) => {
        if (next) onValueChange(next as V);
      }}
      className={cn('flex rounded-md bg-console p-[3px]', className)}
      {...aria}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          className={cn(
            'flex-1 rounded-sm px-2 py-1.5 text-[13px] text-mute touch:min-h-11',
            'transition-colors duration-150 hover:text-text',
            'data-[state=on]:bg-control data-[state=on]:text-text',
          )}
        >
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
