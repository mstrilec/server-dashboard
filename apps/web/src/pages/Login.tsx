import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Wallpaper } from '../components/glass/Wallpaper';
import { Window } from '../components/glass/Window';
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
      setError('Enter the password');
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
      if (err instanceof ApiRequestError && err.status === 401) setError('Wrong password');
      else setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center px-6 py-10">
      <Wallpaper />
      <Window className="w-full max-w-[340px]">
        <form onSubmit={(e) => void submit(e)} className="flex flex-col" noValidate>
          {/* Lets password managers file the password under a name. */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="strlts"
            readOnly
            hidden
          />
          <label htmlFor={fieldId} className="mb-2 text-[13px] text-sub">
            strlts login:
          </label>
          <Input
            id={fieldId}
            type="password"
            name="password"
            aria-label="Password"
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <p id={errorId} className="mt-2 min-h-5 text-[13px] text-bad">
            {error && <span role="alert">{error}</span>}
          </p>
          <Button type="submit" variant="primary" disabled={pending} className="mt-3 self-start">
            {pending ? 'Logging in…' : 'Log in'}
          </Button>
        </form>
      </Window>
    </main>
  );
}
