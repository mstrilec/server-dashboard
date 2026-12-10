import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { StatusSquare } from './StatusSquare';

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
 * Short confirmations («Перезапущено») and action errors: bottom centre on
 * desktop (clear of the side panel's buttons), above the tabs on a phone.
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
        className="pointer-events-none fixed right-4 bottom-[calc(69px+env(safe-area-inset-bottom))] z-50 flex max-w-[calc(100vw-32px)] flex-col items-end gap-2 md:right-auto md:bottom-[26px] md:left-1/2 md:-translate-x-1/2 md:items-center"
      >
        {items.map((t) => (
          <li
            key={t.id}
            className="flex items-center gap-2.5 rounded-md border border-line bg-raise-2 px-3.5 py-2.5 text-[13px]"
          >
            <StatusSquare tone={t.tone} />
            <span className={t.tone === 'bad' ? 'text-red-text' : undefined}>{t.text}</span>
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
