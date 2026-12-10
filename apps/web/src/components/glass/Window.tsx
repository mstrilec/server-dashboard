import { useId, type ReactNode } from 'react';

export function Window({
  title,
  actions,
  index,
  className = '',
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  index?: number;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={title ? titleId : undefined}
      className={`glass-window ${className}`.trim()}
      style={index === undefined ? undefined : { animationDelay: `${index * 60}ms` }}
    >
      {(title || actions) && (
        <header className="mb-3 flex items-center justify-between gap-3">
          {title ? (
            <h2 id={titleId} className="font-mono text-[12px] font-medium text-mut">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
