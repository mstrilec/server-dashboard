import type { SmartReport } from '@sd/shared';
import { StatusDot } from '../../components/glass/StatusDot';
import { smartSummary } from '../../lib/smart';

const HINTS = {
  stale: 'report is stale, check: systemctl status strlts-smart.timer',
  unconfigured: 'SMART is not set up: sudo bash ~/server-dashboard/deploy/smart/install.sh',
  unreadable: 'report is unreadable',
} as const;

function describe(smart: SmartReport): { tone: 'ok' | 'warn' | 'bad' | 'off'; text: string } {
  if (!smart.configured) return { tone: 'off', text: HINTS.unconfigured };
  if (!smart.readable) return { tone: 'off', text: HINTS.unreadable };
  if (smart.stale) return { tone: 'off', text: HINTS.stale };
  const tone = { good: 'ok', warn: 'warn', bad: 'bad' } as const;
  return { tone: tone[smart.health], text: smartSummary(smart) };
}

/** One nvme line: state dot plus wear / hours / temperature, or what is wrong with the report. */
export function SmartRow({ smart }: { smart: SmartReport }) {
  const { tone, text } = describe(smart);
  return (
    <div className="mt-3.5 flex items-start gap-2 text-[13px]">
      <span className="mt-[5px]">
        <StatusDot tone={tone} />
      </span>
      <span className="font-bold">nvme</span>
      <span className="min-w-0 break-words text-sub">{text}</span>
    </div>
  );
}
