import type {
  ContainerSummary,
  McState,
  MetricsSnapshot,
  ServerMessage,
  SmartReport,
  SystemInfo,
} from '@sd/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HostWindow } from '../src/pages/overview/HostWindow';
import { McWidget } from '../src/pages/overview/McWidget';
import { Neofetch } from '../src/pages/overview/Neofetch';
import { OverviewPage } from '../src/pages/overview/OverviewPage';
import { TopContainers } from '../src/pages/overview/TopContainers';
import { fakeSocketClient, jsonResponse, renderWithProviders } from './utils';

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const METRICS: MetricsSnapshot = {
  at: 1_000,
  cpu: { percent: 12.4, model: 'i5-9400F', cores: 6 },
  memory: { usedBytes: 11.2 * GB, totalBytes: 31.2 * GB },
  disk: { usedBytes: 90.2 * GB, totalBytes: 232 * GB, availBytes: 130 * GB },
  temperatureC: 38,
  network: { rxBytesPerSec: 3_800_000, txBytesPerSec: 1_234_567 },
  uptimeSec: 5100,
  os: 'Ubuntu 24.04.3 LTS',
};

const SMART: Extract<SmartReport, { readable: true }> = {
  configured: true,
  readable: true,
  stale: false,
  checkedAt: 1_781_000_000_000,
  model: 'KINGSTON OM8SGP4256K2-C00',
  firmware: 'SDW03104',
  wearPercent: 3,
  powerOnHours: 4120,
  temperatureC: 34,
  availableSpare: 100,
  spareThreshold: 10,
  mediaErrors: 0,
  criticalWarning: 0,
  unsafeShutdowns: 12,
  writtenBytes: 10_240_000_000_000,
  health: 'good',
};

const INFO: SystemInfo = {
  hostname: 'strlts-server',
  user: 'maksym',
  kernel: '6.8.0-155-generic',
  dockerVersion: '29.10.1',
  timezone: 'Europe/Kyiv',
};

function container(name: string, memoryMb: number | null, over: Partial<ContainerSummary> = {}) {
  return {
    id: name,
    name,
    project: 'pokedrop-prod',
    service: name,
    state: 'running',
    status: 'Up 2 hours',
    startedAt: '2026-12-09T10:00:00Z',
    exitCode: null,
    memoryBytes: memoryMb === null ? null : memoryMb * MB,
    cpuPercent: null,
    rxBps: null,
    txBps: null,
    protected: false,
    kind: null,
    ...over,
  } satisfies ContainerSummary;
}

const MC_STOPPED: McState = {
  status: 'stopped',
  containerId: 'mc1',
  startedAt: null,
  players: [],
  online: 0,
  max: null,
  tps: null,
  memoryBytes: null,
  memoryLimitBytes: null,
  rconProblem: null,
};

const MC_RUNNING: McState = {
  ...MC_STOPPED,
  status: 'running',
  startedAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
  players: [
    { name: 'Steve_01', op: true, dimension: null, pos: null },
    { name: 'Alex', op: false, dimension: null, pos: null },
  ],
  online: 2,
  max: 20,
  tps: 19.96,
};

/** The value next to a neofetch key. */
const rowValue = (key: string) => screen.getByText(key).nextElementSibling;

describe('Neofetch', () => {
  it('shows «—» for an unknown kernel', () => {
    renderWithProviders(
      <Neofetch info={{ ...INFO, kernel: null }} metrics={METRICS} containerCount={8} />,
    );
    expect(rowValue('kernel')).toHaveTextContent(/^—$/);
  });

  it('shows the host facts like neofetch', () => {
    renderWithProviders(<Neofetch info={INFO} metrics={METRICS} containerCount={8} />);
    expect(screen.getByText('maksym@strlts-server')).toBeInTheDocument();
    expect(rowValue('os')).toHaveTextContent('Ubuntu 24.04.3 LTS');
    expect(rowValue('kernel')).toHaveTextContent('6.8.0-155-generic');
    expect(rowValue('uptime')).toHaveTextContent('1 h 25 min');
    expect(rowValue('docker')).toHaveTextContent('29.10.1 · 8 containers');
    expect(rowValue('cpu')).toHaveTextContent('i5-9400F (6)');
    expect(rowValue('memory')).toHaveTextContent('11.2 / 31 GiB');
    expect(rowValue('disk')).toHaveTextContent('90 / 232 GB');
  });
});

describe('Neofetch nvme line', () => {
  const nvme = (smart: SmartReport | undefined) => {
    renderWithProviders(
      <Neofetch info={INFO} metrics={METRICS} containerCount={8} smart={smart} />,
    );
    return rowValue('nvme');
  };

  it('shows wear and temperature for a fresh report', () => {
    expect(nvme(SMART)).toHaveTextContent(/^wear 3% · 34°C$/);
  });

  it('leaves out an unknown temperature', () => {
    expect(nvme({ ...SMART, temperatureC: null })).toHaveTextContent(/^wear 3%$/);
  });

  it.each([
    ['stale', { ...SMART, stale: true }],
    ['unreadable', { configured: true, readable: false, error: 'report is unreadable' }],
    ['unconfigured', { configured: false }],
    ['loading', undefined],
  ] as Array<[string, SmartReport | undefined]>)('shows «—» when %s', (_n, smart) => {
    expect(nvme(smart)).toHaveTextContent(/^—$/);
  });
});

describe('HostWindow', () => {
  const row = () => screen.getByText('nvme').parentElement;

  it('shows wear, hours and temperature of the nvme', () => {
    renderWithProviders(<HostWindow metrics={METRICS} smart={SMART} />);
    expect(row()).toHaveTextContent('wear 3% · 4 120 h · 34°C');
  });

  it('colours the dot by health and greys it when stale', () => {
    const dot = () => row()?.querySelector('span[aria-hidden]') as HTMLElement;
    const { unmount } = renderWithProviders(
      <HostWindow metrics={METRICS} smart={{ ...SMART, health: 'warn' }} />,
    );
    expect(dot().style.background).toBe('var(--warn)');
    unmount();
    renderWithProviders(<HostWindow metrics={METRICS} smart={{ ...SMART, stale: true }} />);
    expect(dot().style.background).toBe('var(--mut)');
    expect(row()).toHaveTextContent('report is stale, check: systemctl status strlts-smart.timer');
  });

  it('says SMART is not configured and how to set it up', () => {
    renderWithProviders(<HostWindow metrics={METRICS} smart={{ configured: false }} />);
    expect(row()).toHaveTextContent(
      'SMART is not set up: sudo bash ~/server-dashboard/deploy/smart/install.sh',
    );
  });

  it('says the report is unreadable without hiding the other metrics', () => {
    renderWithProviders(
      <HostWindow
        metrics={METRICS}
        smart={{ configured: true, readable: false, error: 'report is unreadable' }}
      />,
    );
    expect(row()).toHaveTextContent('report is unreadable');
    expect(screen.getByText('12%')).toBeInTheDocument();
  });

  it('does not fall over without a temperature sensor', () => {
    renderWithProviders(<HostWindow metrics={{ ...METRICS, temperatureC: null }} />);
    expect(screen.getByText('12%')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'ram' })).toHaveAttribute('aria-valuenow', '36');
  });

  it('computes the disk share like df: used / (used + available)', () => {
    renderWithProviders(<HostWindow metrics={METRICS} />);
    // 90.2 / (90.2 + 130) = 41 %, not 90.2 / 232 = 39 %.
    expect(screen.getByRole('meter', { name: 'disk /' })).toHaveAttribute('aria-valuenow', '41');
  });
});

describe('McWidget', () => {
  it('offers only "Start" when stopped', () => {
    renderWithProviders(<McWidget mc={MC_STOPPED} />);
    expect(screen.getByText('stopped')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Start']);
  });

  it('offers "Restart" and "Stop" when running', () => {
    renderWithProviders(<McWidget mc={MC_RUNNING} />);
    expect(screen.getByText('running 3 h')).toBeInTheDocument();
    expect(screen.getByText('TPS 20.0')).toBeInTheDocument();
    expect(screen.getByText('2 of 20')).toBeInTheDocument();
    expect(screen.getByLabelText('Steve_01')).toHaveTextContent('S');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Restart', 'Stop']);
  });

  it('asks before stopping and then posts /api/minecraft/stop', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(204));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<McWidget mc={MC_RUNNING} />);

    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(fetchMock).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/minecraft/stop',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});

describe('TopContainers', () => {
  const LIST = [
    container('a', 10),
    container('b', 600),
    container('c', null, { state: 'exited', exitCode: 1 }),
    container('d', 300),
    container('dashboard', 9000, { protected: true }),
    container('e', 50),
    container('f', 400),
    container('g', 20),
    container('h', 5),
  ];

  it('lists the six largest by memory, without protected containers', () => {
    renderWithProviders(<TopContainers containers={LIST} error={null} />);
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.firstElementChild?.textContent);
    expect(names).toEqual(['b', 'f', 'd', 'e', 'g', 'a']);
    expect(screen.queryByText('dashboard')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'all containers' })).toHaveAttribute(
      'href',
      '/containers',
    );
  });
});

describe('TopContainers by cpu', () => {
  it('sorts by cpu, then memory', () => {
    const list = [
      container('mem-big', 900, { cpuPercent: 1 }),
      container('cpu-high', 10, { cpuPercent: 50 }),
      container('tie-big', 500, { cpuPercent: 1 }),
      container('idle', 5),
    ];
    renderWithProviders(<TopContainers containers={list} error={null} />);
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.firstElementChild?.textContent);
    expect(names).toEqual(['cpu-high', 'mem-big', 'tie-big', 'idle']);
  });

  it('labels the columns', () => {
    renderWithProviders(<TopContainers containers={[container('web', 10)]} error={null} />);
    const heads = screen.getAllByRole('columnheader');
    expect(heads.map((h) => h.textContent)).toEqual(['container', 'cpu', 'ram']);
    for (const h of heads) expect(h).toHaveAttribute('scope', 'col');
  });

  it('keeps the name column wide, truncated, with the full name in a tooltip', () => {
    const long = 'a-very-long-container-name-that-does-not-fit-1';
    renderWithProviders(
      <TopContainers containers={[container(long, 10, { cpuPercent: 12.3 })]} error={null} />,
    );
    const cell = screen.getByText(long).closest('td')!;
    expect(cell).toHaveClass('w-full', 'truncate');
    expect(cell).toHaveAttribute('title', long);
  });
});

describe('OverviewPage', () => {
  const LIVE: ServerMessage[] = [
    { type: 'metrics', data: METRICS },
    { type: 'containers', data: [container('web', 160), container('api', 100)] },
    { type: 'minecraft', data: MC_STOPPED },
  ];

  function mockApi(extra: (url: string) => Response | undefined = () => undefined) {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      const custom = extra(url);
      if (custom) return custom;
      if (url === '/api/system') return jsonResponse(200, INFO);
      if (url === '/api/metrics/history') return jsonResponse(200, []);
      if (url === '/api/disk/smart') return jsonResponse(200, SMART);
      return jsonResponse(404, { error: 'not_found', message: 'Not found' });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  function renderOverview(messages: ServerMessage[] = LIVE) {
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<OverviewPage />, { socket: client });
    act(() => sockets[0]!.open());
    act(() => messages.forEach((m) => sockets[0]!.receive(m)));
  }

  it('fills every window from the live channels and /api/system', async () => {
    mockApi();
    renderOverview();
    expect(await screen.findByText('maksym@strlts-server')).toBeInTheDocument();
    expect(rowValue('docker')).toHaveTextContent('29.10.1 · 2 containers');
    expect(await screen.findByText('wear 3% · 4 120 h · 34°C')).toBeInTheDocument();
    expect(screen.getByText('wear 3% · 34°C')).toBeInTheDocument();
    expect(screen.getByText('↑ 1.2 MB/s')).toBeInTheDocument();
    expect(screen.getByText('↓ 3.8 MB/s')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
    // HistoryCharts is a lazy chunk (recharts); its first import is slow under a parallel run.
    expect(
      await screen.findByText('History will appear in a few minutes', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  it('starts Minecraft and shows the server error when it fails', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/minecraft/start'
        ? jsonResponse(409, { error: 'port_busy', message: 'Port 25588 is in use' })
        : undefined,
    );
    renderOverview();

    await userEvent.click(screen.getByRole('button', { name: 'Start' }));

    expect(await screen.findByText('Port 25588 is in use')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(
        ([u, init]) => String(u) === '/api/minecraft/start' && init?.method === 'POST',
      ),
    ).toHaveLength(1);
  });

  it('says Docker is unreachable in the containers window', async () => {
    const message =
      'Cannot reach Docker (socket-proxy). Check: docker compose -f deploy/compose.yml ps';
    mockApi();
    renderOverview([{ type: 'error', message, channel: 'containers' }]);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });
});
