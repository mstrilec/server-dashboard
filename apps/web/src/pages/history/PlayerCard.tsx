import { dayKey, type PlayerDetail } from '@sd/shared';
import type { ReactNode } from 'react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { ApiRequestError } from '../../lib/api';
import { formatDuration } from '../../lib/format';
import { usePlayerDetail } from '../../lib/history';
import { formatClock, formatDateTime, formatDayShort } from '../../lib/time';

const SESSIONS = 10;

const BADGE: Record<PlayerDetail['advancements'][number]['type'], string> = {
  advancement: 'досягнення',
  goal: 'ціль',
  challenge: 'виклик',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-mut">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </div>
  );
}

function Details({ detail: d, tz }: { detail: PlayerDetail; tz: string }) {
  const advancements = [...d.advancements].reverse();
  return (
    <>
      <dl className="flex flex-col gap-1 text-[13px]">
        <Row label="перший вхід">{formatDateTime(d.firstSeen, tz)}</Row>
        <Row label="останній вхід">{formatDateTime(d.lastSeen, tz)}</Row>
        <Row label="загальний час">{formatDuration(d.totalSeconds)}</Row>
      </dl>
      <section>
        <h3 className="mb-1 text-[12px] text-mut">останні сесії</h3>
        <ul className="flex flex-col gap-0.5 text-[13px] text-sub tabular-nums">
          {d.sessions.slice(0, SESSIONS).map((s) => (
            <li key={s.start}>
              {formatDayShort(dayKey(s.start, tz))} {formatClock(s.start, tz)}–
              {s.end === null ? 'у грі' : formatClock(s.end, tz)}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-1 text-[12px] text-mut">досягнення</h3>
        {advancements.length === 0 ? (
          <p className="text-[13px] text-mut">досягнень ще немає</p>
        ) : (
          <ul className="flex flex-col gap-1 text-[13px]">
            {advancements.map((a) => (
              <li
                key={`${a.at}-${a.title}`}
                data-testid="advancement"
                className="flex items-baseline gap-2"
              >
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{a.title}</span>
                <span className="rounded-full bg-s0 px-2 text-[11px] text-sub">
                  {BADGE[a.type] ?? a.type}
                </span>
                <span className="text-[12px] text-mut tabular-nums">
                  {formatDayShort(dayKey(a.at, tz))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** First and last seen, total time, recent sessions and advancements of one player. */
export function PlayerCard({
  nick,
  tz,
  onClose,
}: {
  nick: string | null;
  tz: string;
  onClose: () => void;
}) {
  const detail = usePlayerDetail(nick);

  let body;
  if (detail.isPending) body = <p className="text-[13px] text-mut">завантажую…</p>;
  else if (detail.isError)
    body =
      detail.error instanceof ApiRequestError && detail.error.status === 404 ? (
        <p className="text-[13px] text-sub">Такого гравця в історії немає</p>
      ) : (
        <ErrorNotice>{detail.error.message}</ErrorNotice>
      );
  else body = <Details detail={detail.data} tz={tz} />;

  return (
    <Dialog open={nick !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-32px)] overflow-y-auto"
      >
        <DialogTitle>{nick}</DialogTitle>
        {body}
      </DialogContent>
    </Dialog>
  );
}
