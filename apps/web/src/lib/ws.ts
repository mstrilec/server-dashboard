import type { Channel, ClientMessage, ServerMessage } from '@sd/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { api, ApiRequestError, redirectToLogin } from './api';

export type ConnectionState = 'online' | 'reconnecting';
type Listener = (msg: ServerMessage) => void;

const OPEN = 1;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;
/** Log lines kept per channel so a second subscriber sees the same history. */
const LOG_REPLAY = 2000;

interface ChannelEntry {
  listeners: Set<Listener>;
  /** Called when a reconnect is about to replay the server's tail. */
  resets: Set<() => void>;
  /** Latest `data` of metrics / containers / minecraft. */
  value: unknown;
  log: string[];
  /** The server's last error about this channel (unknown container, no Docker); cleared by data. */
  error: string | null;
}

export interface SocketClientOptions {
  url: string;
  createSocket?: (url: string) => WebSocket;
  /** A connection closed before it ever opened (no session → upgrade refused). */
  onConnectFailed?: () => void;
}

function keepLast<T>(items: T[], cap: number): T[] {
  return items.length > cap ? items.slice(items.length - cap) : items;
}

/**
 * One WebSocket for the whole tab. Connects on the first subscription,
 * reconnects with 1 → 2 → 4 … ≤ 30 s pauses and re-subscribes every
 * active channel once it is back.
 */
export class SocketClient {
  private socket: WebSocket | null = null;
  private readonly channels = new Map<Channel, ChannelEntry>();
  private state: ConnectionState = 'online';
  private readonly stateListeners = new Set<() => void>();
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hadConnection = false;
  private readonly createSocket: (url: string) => WebSocket;
  private readonly onConnectFailed: () => void;

  constructor(private readonly opts: SocketClientOptions) {
    this.createSocket = opts.createSocket ?? ((url) => new WebSocket(url));
    this.onConnectFailed = opts.onConnectFailed ?? (() => {});
  }

  subscribe(channel: Channel, listener: Listener, onReset?: () => void): () => void {
    let entry = this.channels.get(channel);
    if (!entry) {
      entry = { listeners: new Set(), resets: new Set(), value: undefined, log: [], error: null };
      this.channels.set(channel, entry);
      this.send({ type: 'subscribe', channel });
    }
    const current = entry;
    current.listeners.add(listener);
    if (onReset) current.resets.add(onReset);
    if (current.log.length > 0) {
      listener({ type: 'log', containerId: channel.slice('logs:'.length), lines: current.log });
    }
    this.ensureConnected();

    return () => {
      current.listeners.delete(listener);
      if (onReset) current.resets.delete(onReset);
      if (current.listeners.size === 0 && this.channels.get(channel) === current) {
        this.channels.delete(channel);
        this.send({ type: 'unsubscribe', channel });
      }
    };
  }

  /** Latest data received on a snapshot channel. */
  peek<T>(channel: Channel): T | undefined {
    return this.channels.get(channel)?.value as T | undefined;
  }

  /** The server's error for this channel, until the next (re)subscribe. */
  peekError(channel: Channel): string | null {
    return this.channels.get(channel)?.error ?? null;
  }

  getState = (): ConnectionState => this.state;

  onStateChange = (fn: () => void): (() => void) => {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  };

  /** Skip the remaining back-off pause (tab visible again, network back). */
  retryNow(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.connect();
  }

  /** Drop the connection without reconnecting (logout). A later subscribe reconnects. */
  close(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.attempt = 0;
    this.setState('online');
  }

  private ensureConnected(): void {
    if (!this.socket && !this.timer) this.connect();
  }

  private connect(): void {
    this.timer = null;
    if (this.channels.size === 0) {
      this.setState('online');
      return;
    }
    const socket = this.createSocket(this.opts.url);
    this.socket = socket;
    let opened = false;

    socket.onopen = () => {
      opened = true;
      this.attempt = 0;
      for (const entry of this.channels.values()) entry.error = null;
      if (this.hadConnection) {
        for (const entry of this.channels.values()) {
          entry.log = [];
          entry.resets.forEach((reset) => reset());
        }
      }
      this.hadConnection = true;
      for (const channel of this.channels.keys()) this.send({ type: 'subscribe', channel });
      this.setState('online');
    };
    socket.onmessage = (ev: MessageEvent) => this.dispatch(ev.data);
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (!opened) this.onConnectFailed();
      if (this.channels.size === 0) {
        this.setState('online');
        return;
      }
      this.setState('reconnecting');
      const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** this.attempt);
      this.attempt++;
      this.timer = setTimeout(() => this.connect(), delay);
    };
  }

  private send(msg: ClientMessage): void {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify(msg));
  }

  private dispatch(raw: unknown): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(String(raw)) as ServerMessage;
    } catch {
      return;
    }
    if (msg.type === 'error') {
      const entry = msg.channel ? this.channels.get(msg.channel) : undefined;
      if (!entry) {
        console.warn('[ws]', msg.message);
        return;
      }
      entry.error = msg.message;
      entry.listeners.forEach((listener) => listener(msg));
      return;
    }
    const channel: Channel = msg.type === 'log' ? `logs:${msg.containerId}` : msg.type;
    const entry = this.channels.get(channel);
    if (!entry) return;
    entry.error = null; // data again: whatever went wrong has recovered
    if (msg.type === 'log') entry.log = keepLast(entry.log.concat(msg.lines), LOG_REPLAY);
    else entry.value = msg.data;
    entry.listeners.forEach((listener) => listener(msg));
  }

  private setState(next: ConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    this.stateListeners.forEach((fn) => fn());
  }
}

async function checkSession(): Promise<void> {
  try {
    await api('/api/auth/me');
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) redirectToLogin();
  }
}

let shared: SocketClient | null = null;

export function getSocketClient(): SocketClient {
  if (!shared) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const client = new SocketClient({
      url: `${proto}//${window.location.host}/api/ws`,
      onConnectFailed: () => void checkSession(),
    });
    window.addEventListener('online', () => client.retryNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') client.retryNow();
    });
    shared = client;
  }
  return shared;
}

/** Tests inject a client; the app uses the shared one. */
export const SocketContext = createContext<SocketClient | null>(null);

export function useSocketClient(): SocketClient {
  return useContext(SocketContext) ?? getSocketClient();
}

export function useChannel<T>(channel: Channel): T | undefined {
  const client = useSocketClient();
  const subscribe = useCallback(
    (notify: () => void) => client.subscribe(channel, notify),
    [client, channel],
  );
  return useSyncExternalStore(subscribe, () => client.peek<T>(channel));
}

/** The server's error about one channel (e.g. «Контейнер не знайдено» for a logs channel). */
export function useChannelError(channel: Channel | null): string | null {
  const client = useSocketClient();
  const subscribe = useCallback(
    (notify: () => void) => (channel ? client.subscribe(channel, notify) : () => {}),
    [client, channel],
  );
  return useSyncExternalStore(subscribe, () => (channel ? client.peekError(channel) : null));
}

export function useConnection(): ConnectionState {
  const client = useSocketClient();
  return useSyncExternalStore(client.onStateChange, client.getState);
}

/** Live log lines of one container, at most `cap`, oldest dropped first. */
export function useLogLines(containerId: string | null, cap = 2000): string[] {
  const client = useSocketClient();
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    setLines([]);
    if (!containerId) return;
    return client.subscribe(
      `logs:${containerId}`,
      (msg) => {
        if (msg.type === 'log') setLines((prev) => keepLast(prev.concat(msg.lines), cap));
      },
      () => setLines([]),
    );
  }, [client, containerId, cap]);

  return lines;
}
