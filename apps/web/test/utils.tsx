import type { ServerMessage } from '@sd/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '../src/components/Toast';
import { SocketClient, SocketContext } from '../src/lib/ws';

/** jsdom has no matchMedia: answer `(min-width: Npx)` queries for the given width. */
export function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => {
      const m = /\(min-width:\s*(\d+)px\)/.exec(query);
      return {
        matches: m ? width >= Number(m[1]) : false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      };
    },
  });
}

export class FakeSocket {
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  /** Connection dropped or refused (e.g. 401 on upgrade). */
  drop(): void {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(msg: ServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

export function fakeSocketClient(onConnectFailed: () => void = () => {}) {
  const sockets: FakeSocket[] = [];
  const client = new SocketClient({
    url: 'ws://test/api/ws',
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s as unknown as WebSocket;
    },
    onConnectFailed,
  });
  return { client, sockets };
}

export function jsonResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
  });
}

export function renderWithProviders(
  ui: ReactNode,
  opts: { route?: string; socket?: SocketClient } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const socket = opts.socket ?? fakeSocketClient().client;
  return render(
    <QueryClientProvider client={queryClient}>
      <SocketContext.Provider value={socket}>
        <ToastProvider>
          <MemoryRouter initialEntries={[opts.route ?? '/']}>{ui}</MemoryRouter>
        </ToastProvider>
      </SocketContext.Provider>
    </QueryClientProvider>,
  );
}
