import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { StatusDot } from './glass/StatusDot';

export type ToastTone = 'ok' | 'bad';
type ShowToast = (text: string, tone?: ToastTone) => void;

interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}

/** Errors stay longer: they usually say what to do next. */
const DURATION_MS: Record<ToastTone, number> = { ok: 3000, bad: 6000 };
const MAX_VISIBLE = 3;

const ToastContext = createContext<ShowToast | null>(null);

/**
 * Short confirmations («Перезапущено») and action errors: bottom centre, above the dock.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const show = useCallback<ShowToast>((text, tone = 'ok') => {
    const id = nextId.current++;
    setItems((prev) => [...prev, { id, text, tone }].slice(-MAX_VISIBLE));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setItems((prev) => prev.filter((t) => t.id !== id));
    }, DURATION_MS[tone]);
    timers.current.add(timer);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <ol
        aria-live="polite"
        aria-label="Сповіщення"
        className="pointer-events-none fixed bottom-[calc(96px+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col items-center gap-2"
      >
        {items.map((t) => (
          <li
            key={t.id}
            className="glass-bar flex items-center gap-2.5 rounded-[10px] border border-line px-3.5 py-2.5 text-[13px]"
          >
            <StatusDot tone={t.tone} />
            <span className={t.tone === 'bad' ? 'text-bad' : undefined}>{t.text}</span>
          </li>
        ))}
      </ol>
    </ToastContext.Provider>
  );
}

export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast must be used inside <ToastProvider>');
  return show;
}
