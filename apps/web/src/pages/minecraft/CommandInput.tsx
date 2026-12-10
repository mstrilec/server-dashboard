import type { CommandResult } from '@sd/shared';
import { useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';

const HISTORY = 50;

/**
 * Raw console command. The echo and the reply arrive in the console through
 * the log stream («[Панель] …»), so the response body is not shown again here.
 */
export function CommandInput({ disabled }: { disabled: boolean }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const history = useRef<string[]>([]);
  // Position while browsing history; history.length = the line being typed.
  const cursor = useRef(0);
  const draft = useRef('');

  const send = async () => {
    const command = value.trim();
    if (!command || sending) return;
    setSending(true);
    setError(null);
    try {
      await api<CommandResult>('/api/minecraft/command', { method: 'POST', body: { command } });
      const h = history.current.filter((c) => c !== command);
      h.push(command);
      history.current = h.slice(-HISTORY);
      cursor.current = history.current.length;
      draft.current = '';
      setValue('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const h = history.current;
    if (e.key === 'ArrowUp' && cursor.current > 0) {
      e.preventDefault();
      if (cursor.current === h.length) draft.current = value;
      cursor.current--;
      setValue(h[cursor.current]!);
    } else if (e.key === 'ArrowDown' && cursor.current < h.length) {
      e.preventDefault();
      cursor.current++;
      setValue(cursor.current === h.length ? draft.current : h[cursor.current]!);
    }
  };

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label
        className={cn(
          'flex items-center gap-2 rounded-md border bg-console px-3.5 font-mono text-[12.5px]',
          'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2',
          'has-[input:focus-visible]:outline-lamp has-[input:disabled]:opacity-50',
          error ? 'border-red' : 'border-transparent',
        )}
      >
        <span aria-hidden className="text-console-dim select-none">
          ›
        </span>
        <span className="sr-only">Команда</span>
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            cursor.current = history.current.length;
            if (error) setError(null);
          }}
          onKeyDown={onKeyDown}
          disabled={disabled}
          readOnly={sending}
          maxLength={256}
          placeholder="введи команду без /"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'mc-command-error' : undefined}
          className="h-[38px] min-w-0 flex-1 bg-transparent text-console-text outline-none placeholder:text-console-dim touch:h-11"
        />
      </label>
      {error && (
        <p id="mc-command-error" role="alert" className="text-[13px] text-red-text">
          {error}
        </p>
      )}
    </form>
  );
}
