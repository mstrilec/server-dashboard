import type { MetricsSnapshot, SmartReport, SystemInfo } from '@sd/shared';
import { Window } from '../../components/glass/Window';
import { formatUptime, plural } from '../../lib/format';

const GIB = 1024 ** 3;
const NONE = '—';

export const UBUNTU_ART = [
  '             .-:::::-.        ',
  '         .-::::::::::::-.  (@)',
  "       .:::::'      ':::::.   ",
  "      ::::'   .-''-.   '::::  ",
  ' (@) ::::    /      \\    :::: ',
  '      ::::   \\      /   ::::  ',
  "       '::::.  '--'  .::::'   ",
  "         '-:::::::::::-'  (@) ",
  "             '-:::::-'        ",
].join('\n');

const SWATCHES = ['s0', 'bad', 'ok', 'warn', 'info', 'ac', 'c2', 'tx'] as const;

function dockerLine(version: string | null | undefined, count: number | null): string {
  const v = version ?? NONE;
  if (count === null) return v;
  return `${v} · ${count} ${plural(count, 'контейнер', 'контейнери', 'контейнерів')}`;
}

/** Wear and temperature of a fresh report; everything else is «—» (details live in the host window). */
function nvmeLine(smart: SmartReport | undefined): string {
  if (!smart?.configured || !smart.readable || smart.stale) return NONE;
  const parts = [`знос ${smart.wearPercent}%`];
  if (smart.temperatureC !== null) parts.push(`${smart.temperatureC}°C`);
  return parts.join(' · ');
}

function rows(
  info: SystemInfo | undefined,
  m: MetricsSnapshot | undefined,
  containerCount: number | null,
  smart: SmartReport | undefined,
): Array<[string, string]> {
  return [
    ['os', m?.os ?? NONE],
    ['kernel', info?.kernel ?? NONE],
    ['uptime', m ? formatUptime(m.uptimeSec) : NONE],
    ['docker', dockerLine(info?.dockerVersion, containerCount)],
    ['cpu', m ? `${m.cpu.model} (${m.cpu.cores})` : NONE],
    [
      'memory',
      m
        ? `${(m.memory.usedBytes / GIB).toFixed(1)} / ${Math.round(m.memory.totalBytes / GIB)} GiB`
        : NONE,
    ],
    [
      'disk',
      m?.disk
        ? `${Math.round(m.disk.usedBytes / GIB)} / ${Math.round(m.disk.totalBytes / GIB)} GB`
        : NONE,
    ],
    ['nvme', nvmeLine(smart)],
  ];
}

/** `❯ neofetch` with the Ubuntu logo, host facts and the theme's colour blocks. */
export function Neofetch({
  info,
  metrics,
  containerCount,
  smart,
  index,
  className,
}: {
  info: SystemInfo | undefined;
  metrics: MetricsSnapshot | undefined;
  containerCount: number | null;
  smart?: SmartReport | undefined;
  index?: number;
  className?: string;
}) {
  return (
    <Window index={index} className={className}>
      <p className="text-[13px]">
        <span className="text-ac">❯</span> neofetch
      </p>
      <div className="mt-3 flex flex-wrap gap-x-[34px] gap-y-3">
        <pre aria-hidden="true" className="pt-8 text-[12px] leading-[1.2] text-ac">
          {UBUNTU_ART}
        </pre>
        <div className="min-w-0 text-[13px] leading-[1.85]">
          <p className="font-bold text-ac">{info ? `${info.user}@${info.hostname}` : NONE}</p>
          <p aria-hidden="true" className="mb-1 text-mut">
            ────────────────────
          </p>
          <dl>
            {rows(info, metrics, containerCount, smart).map(([k, v]) => (
              <div key={k} className="flex">
                <dt className="w-[110px] shrink-0 text-ac">{k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <div aria-hidden="true" className="mt-3.5 flex">
            {SWATCHES.map((s) => (
              <i key={s} className="block h-5 w-[30px]" style={{ background: `var(--${s})` }} />
            ))}
          </div>
        </div>
      </div>
      <p className="mt-[22px] text-[13px]">
        <span className="text-ac">❯</span>{' '}
        <span
          aria-hidden="true"
          className="inline-block h-4 w-[9px] bg-tx align-[-3px]"
          style={{ animation: 'blink 1.1s steps(1) infinite' }}
        />
      </p>
    </Window>
  );
}
