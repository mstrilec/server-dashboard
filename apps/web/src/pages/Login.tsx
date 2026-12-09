import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { api, ApiRequestError } from '../lib/api';

export function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fieldId = useId();
  const errorId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    if (!password) {
      setError('Введи пароль');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api('/api/auth/login', { method: 'POST', body: { password } });
      queryClient.setQueryData(['me'], true);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : '/', { replace: true });
    } catch (err) {
      setPending(false);
      setPassword('');
      if (err instanceof ApiRequestError && err.status === 401) setError('Неправильний пароль');
      else setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <main className="flex min-h-dvh flex-col px-6 pt-[18vh] pb-10">
      <div className="mx-auto w-full max-w-[320px]">
        <h1 className="font-display text-[34px] leading-none font-bold">strlts</h1>
        <p className="mt-3 text-mute">Панель домашнього сервера</p>

        <form onSubmit={(e) => void submit(e)} className="mt-10 flex flex-col" noValidate>
          {/* Lets password managers file the password under a name. */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="strlts"
            readOnly
            hidden
          />
          <label htmlFor={fieldId} className="mb-1.5 text-[13px] text-mute">
            Пароль
          </label>
          <Input
            id={fieldId}
            type="password"
            name="password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <p id={errorId} className="mt-2 min-h-5 text-[13px] text-red-text">
            {error && <span role="alert">{error}</span>}
          </p>
          <Button type="submit" variant="primary" disabled={pending} className="mt-3 self-start">
            {pending ? 'Входжу…' : 'Увійти'}
          </Button>
        </form>
      </div>
    </main>
  );
}
