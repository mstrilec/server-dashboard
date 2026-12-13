import type { ContainerSeries, ContainerSummary, MetricsSnapshot } from '@sd/shared';
import { act, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { colorizeLine, matchesQuery } from '../src/components/Console';
import { SocketContext, useChannelError } from '../src/lib/ws';
import { ContainersPage } from '../src/pages/containers/ContainersPage';
import { groupContainers } from '../src/pages/containers/groups';
import { LogsPage } from '../src/pages/logs/LogsPage';
import { fakeSocketClient, jsonResponse, renderWithProviders, setThemeVars } from './utils';

// jsdom cannot run xterm: a fake terminal records what the console writes.
const terminals = vi.hoisted(() => [] as Array<{ out: string; resets: number; scrolls: number }>);

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    rec = { out: '', resets: 0, scrolls: 0 };
    constructor() {
      terminals.push(this.rec);
    }
    loadAddon() {}
    open() {}
    write(s: string) {
      this.rec.out += s;
    }
    scrollToBottom() {
      this.rec.scrolls++;
    }
    reset() {
      this.rec.out = '';
      this.rec.resets++;
    }
    dispose() {}
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
  },
}));

beforeEach(() => {
  terminals.length = 0;
  setThemeVars('catppuccin');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

function box(over: Partial<ContainerSummary> & Pick<ContainerSummary, 'id' | 'name'>) {
  return {
    project: null,
    service: null,
    state: 'running',
    status: 'Up 3 hours',
    startedAt: null,
    exitCode: null,
    memoryBytes: 256 * 1024 ** 2,
    cpuPercent: null,
    rxBps: null,
    txBps: null,
    protected: false,
    kind: null,
    ...over,
  } satisfies ContainerSummary;
}

const LIST: ContainerSummary[] = [
  box({ id: 'w1', name: 'pokedrop-web-1', project: 'pokedrop', service: 'web' }),
  box({
    id: 'd1',
    name: 'pokedrop-db-1',
    project: 'pokedrop',
    service: 'db',
    protected: true,
    memoryBytes: 1.5 * 1024 ** 3,
  }),
  box({
    id: 'w2',
    name: 'pokedrop-worker-1',
    project: 'pokedrop',
    service: 'worker',
    state: 'exited',
    status: 'Exited (0) 2 days ago',
    memoryBytes: null,
  }),
  box({ id: 'a1', name: 'alpha-api-1', project: 'alpha', service: 'api' }),
  box({ id: 'z1', name: 'zabbix' }),
];

type Handler = (url: string, init: RequestInit | undefined) => Response | undefined;

function mockApi(handler: Handler = () => undefined) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    return handler(String(input), init) ?? jsonResponse(204);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const posts = (f: ReturnType<typeof mockApi>) =>
  f.mock.calls.filter(([, init]) => init?.method === 'POST').map(([u]) => String(u));

function setup(ui: ReactNode, route: string, list: ContainerSummary[] | null = LIST) {
  const { client, sockets } = fakeSocketClient();
  renderWithProviders(ui, { socket: client, route });
  const socket = sockets[0]!;
  act(() => socket.open());
  if (list) act(() => socket.receive({ type: 'containers', data: list }));
  return { socket };
}

const DOCKER_DOWN = {
  type: 'error',
  message: 'Cannot reach Docker (socket-proxy). Check: docker compose -f deploy/compose.yml ps',
  channel: 'containers',
} as const;

describe('groupContainers', () => {
  it('orders projects alphabetically, standalone last, rows by name', () => {
    const groups = groupContainers(LIST);
    expect(groups.map((g) => g.project)).toEqual(['alpha', 'pokedrop', null]);
    expect(groups[1]!.containers.map((c) => c.id)).toEqual(['d1', 'w1', 'w2']);
  });
});

describe('ContainersPage', () => {
  const page = <ContainersPage />;

  it('shows one window per project, «other» last, with the running count', () => {
    mockApi();
    setup(page, '/containers');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['who eats resources', 'alpha', 'pokedrop', 'other']);
    const pokedrop = screen.getByRole('region', { name: 'pokedrop' });
    expect(pokedrop).toHaveClass('glass-window');
    expect(within(pokedrop).getByText('2 of 3')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'other' })).getByText('zabbix')).toBeVisible();
    expect(within(pokedrop).getByText('Exited (0) 2 days ago')).toBeInTheDocument();
    expect(within(pokedrop).getByText('1.5 GB')).toBeInTheDocument();
  });

  it('has no «Stop» for a protected container, but keeps «Restart»', () => {
    mockApi();
    setup(page, '/containers');
    const db = screen.getByText('db').closest('li')!;
    expect(within(db).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    expect(within(db).getByRole('button', { name: 'Restart' })).toBeEnabled();
    const web = screen.getByText('web').closest('li')!;
    expect(within(web).getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });

  it('shows «Start» instead of «Stop» for a stopped container', async () => {
    const fetchMock = mockApi();
    setup(page, '/containers');
    const worker = screen.getByText('worker').closest('li')!;
    expect(within(worker).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    await userEvent.click(within(worker).getByRole('button', { name: 'Start' }));
    expect(posts(fetchMock)).toEqual(['/api/containers/w2/start']);
    expect(await screen.findByText('Starting…')).toBeInTheDocument();
  });

  it('does not send «Stop» until it is confirmed', async () => {
    const fetchMock = mockApi();
    setup(page, '/containers');
    const web = screen.getByText('web').closest('li')!;
    await userEvent.click(within(web).getByRole('button', { name: 'Stop' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stop web?' });
    expect(posts(fetchMock)).toEqual([]);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(posts(fetchMock)).toEqual([]);

    await userEvent.click(within(web).getByRole('button', { name: 'Stop' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stop' }),
    );
    expect(posts(fetchMock)).toEqual(['/api/containers/w1/stop']);
    expect(await screen.findByText('Stopped')).toBeInTheDocument();
  });

  it('restarts without asking, disables the row meanwhile and says it is under way', async () => {
    let release!: () => void;
    const fetchMock = vi.fn((url: RequestInfo | URL) =>
      String(url) === '/api/containers/history'
        ? Promise.resolve(jsonResponse(200, []))
        : new Promise<Response>((resolve) => (release = () => resolve(jsonResponse(204)))),
    );
    vi.stubGlobal('fetch', fetchMock);
    setup(page, '/containers');
    const web = screen.getByText('web').closest('li')!;
    await userEvent.click(within(web).getByRole('button', { name: 'Restart' }));
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/restart'))).toHaveLength(1);
    expect(within(web).getByRole('button', { name: 'Restart' })).toBeDisabled();
    expect(within(web).getByRole('button', { name: 'Stop' })).toBeDisabled();
    const other = screen.getByText('api').closest('li')!;
    expect(within(other).getByRole('button', { name: 'Restart' })).toBeEnabled();
    release();
    expect(await screen.findByText('Restarting…')).toBeInTheDocument();
    expect(within(web).getByRole('button', { name: 'Restart' })).toBeEnabled();
  });

  it("shows the API's message when an action fails", async () => {
    mockApi(() => jsonResponse(404, { error: 'not_found', message: 'Container not found' }));
    setup(page, '/containers');
    const web = screen.getByText('web').closest('li')!;
    await userEvent.click(within(web).getByRole('button', { name: 'Restart' }));
    expect(await screen.findByText('Container not found')).toBeInTheDocument();
    expect(within(web).getByRole('button', { name: 'Restart' })).toBeEnabled();
  });

  it('links «Logs» to the container’s log', () => {
    mockApi();
    setup(page, '/containers');
    const web = screen.getByText('web').closest('li')!;
    expect(within(web).getByRole('link', { name: 'Logs' })).toHaveAttribute('href', '/logs/w1');
  });

  it('says Docker is unreachable instead of loading forever, and recovers', () => {
    mockApi();
    const { socket } = setup(page, '/containers', null);
    act(() => socket.receive(DOCKER_DOWN));
    expect(screen.getByRole('alert')).toHaveTextContent(DOCKER_DOWN.message);
    expect(screen.queryByText('Loading containers…')).not.toBeInTheDocument();
    act(() => socket.receive({ type: 'containers', data: LIST }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(4);
  });

  it('shows — for a missing rx and the live numbers elsewhere', () => {
    mockApi();
    setup(
      page,
      '/containers',
      LIST.map((c) => (c.id === 'w1' ? { ...c, cpuPercent: 12.34, rxBps: null, txBps: 2500 } : c)),
    );
    const web = screen.getByText('web').closest('li')!;
    expect(within(web).getByLabelText('cpu')).toHaveTextContent('12.3%');
    expect(within(web).getByLabelText('↓ rx')).toHaveTextContent('—');
    expect(within(web).getByLabelText('↑ tx')).toHaveTextContent('2.5 KB/s');
  });

  it('labels the columns above each group and on narrow rows', () => {
    mockApi();
    setup(
      page,
      '/containers',
      LIST.map((c) =>
        c.id === 'w1' ? { ...c, cpuPercent: 23.3, memoryBytes: 11 * 1024 ** 3, rxBps: 1100 } : c,
      ),
    );
    const pokedrop = screen.getByRole('region', { name: 'pokedrop' });
    const row = within(pokedrop).getByText('web').closest('li')!;
    const header = within(pokedrop).getByText('net ↓').parentElement!;
    expect(
      Array.from(header.children)
        .map((e) => e.textContent)
        .filter(Boolean),
    ).toEqual(['status', 'cpu', 'ram', 'net ↓', 'net ↑']);
    expect(header).toHaveClass('hidden', 'md:grid', '-mx-2', 'px-2');
    expect(header).toHaveAttribute('aria-hidden', 'true');
    const cols = 'md:grid-cols-[minmax(0,1fr)_minmax(0,160px)_56px_64px_80px_80px_272px]';
    expect(header).toHaveClass(cols);
    expect(row).toHaveClass(cols);
    expect(within(row).getByLabelText('cpu')).toHaveTextContent('cpu 23.3%');
    expect(within(row).getByText('11 GB').parentElement).toHaveTextContent('ram 11 GB');
    expect(within(row).getByText('ram')).toHaveClass('md:hidden');
    expect(within(row).getByText('cpu')).toHaveClass('md:hidden');
  });

  it('labels the columns of «who eats resources»', () => {
    mockApi();
    setup(page, '/containers');
    const win = screen.getByRole('region', { name: 'who eats resources' });
    for (const t of ['container', 'cpu', 'ram'])
      expect(within(win).getByText(t)).toBeInTheDocument();
  });

  it('draws 24 h sparklines from the history series of the container key', async () => {
    const series: ContainerSeries[] = [
      {
        key: 'pokedrop/web',
        label: 'web',
        points: [
          { at: 1, cpu: 1, memBytes: 100, rxBps: null, txBps: null },
          { at: 2, cpu: null, memBytes: 200, rxBps: null, txBps: null },
          { at: 3, cpu: 3, memBytes: 300, rxBps: null, txBps: null },
        ],
      },
    ];
    mockApi((url) => (url === '/api/containers/history' ? jsonResponse(200, series) : undefined));
    setup(page, '/containers');
    const web = screen.getByText('web').closest('li')!;
    expect(
      await within(web).findByRole('img', { name: 'web: cpu, last 24 h' }),
    ).toBeInTheDocument();
    expect(within(web).getByRole('img', { name: 'web: memory, last 24 h' })).toBeInTheDocument();
    const api = screen.getByText('api').closest('li')!;
    expect(within(api).queryByRole('img')).not.toBeInTheDocument();
  });

  it('«who eats resources» lists running containers by cpu, biggest first', () => {
    mockApi();
    const { socket } = setup(
      page,
      '/containers',
      LIST.map((c) => {
        if (c.id === 'a1') return { ...c, cpuPercent: 80 };
        if (c.id === 'd1') return { ...c, cpuPercent: 20 };
        if (c.id === 'w1') return { ...c, cpuPercent: 5 };
        return c;
      }),
    );
    act(() =>
      socket.receive({
        type: 'metrics',
        data: { cpu: { percent: 1, model: 'x', cores: 4 } } as MetricsSnapshot,
      }),
    );
    const win = screen.getByRole('region', { name: 'who eats resources' });
    const rows = within(win).getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('[data-name]')?.textContent)).toEqual([
      'alpha/api',
      'pokedrop/db',
      'pokedrop/web',
      'zabbix',
    ]);
    // 80 % of 4 cores = 20 % of the scale
    expect(within(rows[0]!).getByRole('meter', { name: 'cpu' })).toHaveAttribute(
      'aria-valuenow',
      '20',
    );
    expect(within(rows[0]!)).toBeDefined();
    expect(within(rows[0]!).getByText('80.0%')).toBeInTheDocument();
    expect(within(rows[3]!).getByText('—')).toBeInTheDocument();
  });

  it('says so while loading and when there are none', () => {
    mockApi();
    const { socket } = setup(page, '/containers', null);
    expect(screen.getByText('Loading containers…')).toBeInTheDocument();
    act(() => socket.receive({ type: 'containers', data: [] }));
    expect(screen.getByText(/No containers/)).toBeInTheDocument();
  });
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const logsRoutes = (
  <>
    <Routes>
      <Route path="/logs/:containerId?" element={<LogsPage />} />
    </Routes>
    <Where />
  </>
);

const lines = (...text: string[]) => text;
const out = () => terminals[0]!.out.replace('[?25l', '');

describe('LogsPage', () => {
  it('lists every container in the select, grouped by project', () => {
    mockApi();
    setup(logsRoutes, '/logs');
    const select = screen.getByRole('combobox', { name: 'Container' });
    const groups = [...select.querySelectorAll('optgroup')].map((g) => g.label);
    expect(groups).toEqual(['alpha', 'pokedrop', 'other']);
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Choose a container', 'api', 'db', 'web', 'worker', 'zabbix']);
    expect(screen.getByText(/Choose a container to/)).toBeInTheDocument();
  });

  it('selecting a container navigates to its log', async () => {
    mockApi();
    setup(logsRoutes, '/logs');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Container' }), 'w1');
    expect(screen.getByTestId('where')).toHaveTextContent('/logs/w1');
  });

  it('subscribes to the container in the URL and streams its lines', () => {
    mockApi();
    const { socket } = setup(logsRoutes, '/logs/w1');
    expect(socket.sent).toContainEqual({ type: 'subscribe', channel: 'logs:w1' });
    expect(screen.getByRole('combobox', { name: 'Container' })).toHaveValue('w1');
    act(() => socket.receive({ type: 'log', containerId: 'w1', lines: lines('hello', 'world') }));
    expect(out()).toBe('hello\r\nworld');
  });

  it('says «Container not found» for an unknown id and keeps the select usable', async () => {
    mockApi();
    const { socket } = setup(logsRoutes, '/logs/ghost');
    expect(screen.getByRole('alert')).toHaveTextContent('Container not found');
    expect(socket.sent).not.toContainEqual({ type: 'subscribe', channel: 'logs:ghost' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Container' }), 'a1');
    expect(screen.getByTestId('where')).toHaveTextContent('/logs/a1');
  });

  it('does not call an id unknown before the container list has loaded', () => {
    mockApi();
    setup(logsRoutes, '/logs/w1', null);
    expect(screen.queryByText('Container not found')).not.toBeInTheDocument();
  });

  it('says Docker is unreachable when the container list cannot be loaded', () => {
    mockApi();
    const { socket } = setup(logsRoutes, '/logs/w1', null);
    act(() => socket.receive(DOCKER_DOWN));
    expect(screen.getByRole('alert')).toHaveTextContent(DOCKER_DOWN.message);
  });

  it('shows the server’s error for a log channel', () => {
    mockApi();
    const { socket } = setup(logsRoutes, '/logs/w1');
    act(() =>
      socket.receive({ type: 'error', message: 'Could not fetch the logs', channel: 'logs:w1' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not fetch the logs');
  });

  it('search keeps only the lines with a match, ignoring case, and counts them', async () => {
    mockApi();
    const { socket } = setup(logsRoutes, '/logs/w1');
    act(() =>
      socket.receive({
        type: 'log',
        containerId: 'w1',
        lines: lines('start ok', 'ERROR: boom', 'idle', 'an error again'),
      }),
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Search the log' }), 'error');
    expect(screen.getByText('Matches: 2')).toBeInTheDocument();
    expect(out()).not.toContain('start ok');
    expect(out()).not.toContain('idle');
    expect(out()).toContain('ERROR');
    expect(out()).toContain('an ');
    // matches sit on the accent background (catppuccin --ac #cba6f7)
    expect(out()).toContain('\x1b[48;2;203;166;247m');
  });

  it('clearing the search restores the live view', async () => {
    mockApi();
    const { socket } = setup(logsRoutes, '/logs/w1');
    act(() =>
      socket.receive({
        type: 'log',
        containerId: 'w1',
        lines: lines('start ok', '[19:14:40] [Server thread/ERROR]: boom'),
      }),
    );
    const live = out();
    const search = screen.getByRole('textbox', { name: 'Search the log' });
    await userEvent.type(search, 'boom');
    expect(out()).not.toContain('start ok');
    await userEvent.clear(search);
    expect(out()).toBe(live);
    // ERROR in --bad (catppuccin #f38ba8)
    expect(live).toContain('\x1b[38;2;243;139;168m');
    expect(screen.queryByText(/Matches/)).not.toBeInTheDocument();
  });

  it('pause freezes the view, counts new lines, and «Resume» catches up', async () => {
    mockApi();
    const { socket } = setup(logsRoutes, '/logs/w1');
    act(() => socket.receive({ type: 'log', containerId: 'w1', lines: lines('one') }));
    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));
    const scrolls = terminals[0]!.scrolls;
    expect(screen.getByText('New lines: 0')).toBeInTheDocument();

    act(() => socket.receive({ type: 'log', containerId: 'w1', lines: lines('two', 'three') }));
    expect(screen.getByText('New lines: 2')).toBeInTheDocument();
    expect(out()).toBe('one');
    expect(terminals[0]!.scrolls).toBe(scrolls);

    await userEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(out()).toBe('one\r\ntwo\r\nthree');
    expect(terminals[0]!.scrolls).toBeGreaterThan(scrolls);
    expect(screen.queryByText(/New lines/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });
});

describe('colorizeLine with a search', () => {
  const palette = {
    ac: '#F0B23E',
    onAc: '#2A1E05',
    ok: '#6FA35B',
    warn: '#E0AF68',
    bad: '#E58A77',
    dim: '#5E6A80',
  };
  const MARK = '\x1b[48;2;240;178;62m\x1b[38;2;42;30;5m';

  it('changes nothing without a query', () => {
    const line = '[19:14:40] [Server thread/ERROR]: boom';
    expect(colorizeLine(line, palette, '')).toBe(colorizeLine(line, palette));
  });

  it('marks every match, keeping the case of the line, inside the line colour', () => {
    const red = '\x1b[38;2;229;138;119m';
    expect(colorizeLine('[19:14:40] [x/ERROR]: Boom boom', palette, 'BOOM')).toBe(
      `\x1b[38;2;94;106;128m[19:14:40]\x1b[39m${red} [x/ERROR]: \x1b[39m` +
        `${MARK}Boom\x1b[39m\x1b[49m${red} \x1b[39m${MARK}boom\x1b[39m\x1b[49m`,
    );
  });

  it('marks a match in the timestamp too', () => {
    expect(colorizeLine('[19:14:40] hi', palette, '14:4')).toContain(`${MARK}14:4\x1b[39m\x1b[49m`);
  });

  it('treats the query as plain text and never writes it out itself', () => {
    expect(colorizeLine('a.b (c) axb', palette, '.b (c')).toBe(
      `a${MARK}.b (c\x1b[39m\x1b[49m) axb`,
    );
    const hostile = '\x1b[31m';
    expect(colorizeLine('plain text', palette, hostile)).toBe('plain text');
    expect(colorizeLine('has [31m inside', palette, '[31m')).not.toContain('\x1b[31m');
  });

  it('matches on the text the console shows, without control characters', () => {
    expect(matchesQuery('a\u009b2Jb', 'a2jb')).toBe(true);
    expect(matchesQuery('Помилка', 'ПОМИЛКА')).toBe(true);
    expect(matchesQuery('anything', '')).toBe(false);
  });
});

describe('useChannelError', () => {
  it('reports the server error for a channel and clears it on reconnect', () => {
    const { client, sockets } = fakeSocketClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SocketContext.Provider value={client}>{children}</SocketContext.Provider>
    );
    const { result } = renderHook(() => useChannelError('logs:x'), { wrapper });
    act(() => sockets[0]!.open());
    expect(result.current).toBeNull();
    act(() =>
      sockets[0]!.receive({ type: 'error', message: 'Container not found', channel: 'logs:x' }),
    );
    expect(result.current).toBe('Container not found');
    // an error about another channel is not ours
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => sockets[0]!.receive({ type: 'error', message: 'other message', channel: 'logs:y' }));
    expect(result.current).toBe('Container not found');
    act(() => sockets[0]!.drop());
    expect(client.peekError('logs:x')).toBe('Container not found');
    client.close();
  });

  it('clears the error once data arrives on the channel', () => {
    const { client, sockets } = fakeSocketClient();
    const { result } = renderHook(() => useChannelError('containers'), {
      wrapper: ({ children }) => (
        <SocketContext.Provider value={client}>{children}</SocketContext.Provider>
      ),
    });
    act(() => sockets[0]!.open());
    act(() => sockets[0]!.receive(DOCKER_DOWN));
    expect(result.current).toBe(DOCKER_DOWN.message);
    act(() => sockets[0]!.receive({ type: 'containers', data: [] }));
    expect(result.current).toBeNull();
    client.close();
  });

  it('is null without a channel', () => {
    const { client } = fakeSocketClient();
    const { result } = renderHook(() => useChannelError(null), {
      wrapper: ({ children }) => (
        <SocketContext.Provider value={client}>{children}</SocketContext.Provider>
      ),
    });
    expect(result.current).toBeNull();
  });
});
