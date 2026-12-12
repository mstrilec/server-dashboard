import { PixelSprite } from '../../components/glass/PixelSprite';
import { Window } from '../../components/glass/Window';
import { useMood } from '../../lib/mood';

export function MoodWindow({ index, className }: { index?: number; className?: string }) {
  const { mood, caption } = useMood();
  return (
    <Window index={index} className={className}>
      <div className="flex items-center gap-4">
        <PixelSprite mood={mood} scale={5} label={caption} />
        <p className="text-[13px] text-tx">Настрій: {caption}</p>
      </div>
    </Window>
  );
}
