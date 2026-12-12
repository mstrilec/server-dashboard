import { useState } from 'react';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import type { McAction } from './McActions';

// Start and restart return before Minecraft has loaded (1–3 min): say it is under way.
const DONE: Record<McAction, string> = {
  start: 'Запускається…',
  stop: 'Зупинено',
  restart: 'Перезапускається…',
};

/** POST /api/minecraft/:action with a toast; the action being sent is `pending`. */
export function useMcAction(): {
  pending: McAction | null;
  act: (action: McAction) => Promise<void>;
} {
  const toast = useToast();
  const [pending, setPending] = useState<McAction | null>(null);

  const act = async (action: McAction) => {
    setPending(action);
    try {
      await api(`/api/minecraft/${action}`, { method: 'POST' });
      toast(DONE[action]);
    } catch (err) {
      // Stop and restart run inside a ConfirmDialog, which shows the error itself.
      if (action === 'start') toast(err instanceof Error ? err.message : String(err), 'bad');
      throw err;
    } finally {
      setPending(null);
    }
  };

  return { pending, act };
}
