import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../lib/api';
import { useSocketClient } from '../../lib/ws';

export function useLogout(): { logout: () => Promise<void>; pending: boolean } {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const socket = useSocketClient();
  const [pending, setPending] = useState(false);

  const logout = async () => {
    setPending(true);
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // Leave anyway: the login page is where the user wanted to be.
    }
    socket.close();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

  return { logout, pending };
}
