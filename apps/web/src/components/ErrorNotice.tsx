import { cn } from '../lib/cn';

/** A problem the owner has to fix on the server (Docker unreachable, RCON misconfigured). */
export function ErrorNotice({ children, className }: { children: string; className?: string }) {
  return (
    <p
      role="alert"
      className={cn(
        'rounded-md border border-bad/60 bg-bad/10 px-3.5 py-3 text-[13px] text-bad',
        className,
      )}
    >
      {children}
    </p>
  );
}
