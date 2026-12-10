import { Link } from 'react-router';
import { Window } from '../../components/glass/Window';
import { formatCountdown, minusMinutes, useSchedule } from '../../lib/schedule';
import { useNow } from '../../lib/time';

/** Countdown to the nightly restart and what happens around it. */
export function ScheduleWidget({ index, className }: { index?: number; className?: string }) {
  const { data: state } = useSchedule();
  const now = useNow();
  const time = state?.settings.time;
  return (
    <Window
      title={
        <Link to="/minecraft" className="hover:text-tx">
          перезапуск
        </Link>
      }
      index={index}
      className={className}
    >
      {state &&
        time &&
        (!state.settings.enabled ? (
          <p className="text-[15px] text-mut">вимкнено</p>
        ) : (
          <>
            <p className="text-[30px] leading-none font-medium tabular-nums">
              {state.nextRunAt === null ? '—' : formatCountdown(state.nextRunAt - now)}
            </p>
            <ul className="mt-3 flex flex-col gap-1 text-[12.5px] text-sub tabular-nums">
              <li>{`${minusMinutes(time, 5)} «через 5 хв»`}</li>
              <li>{`${minusMinutes(time, 1)} «через 1 хв»`}</li>
              <li>{`${time} save-all → стоп → старт`}</li>
            </ul>
          </>
        ))}
    </Window>
  );
}
