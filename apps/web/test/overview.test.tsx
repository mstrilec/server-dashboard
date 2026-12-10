import type {
  ContainerSummary,
  McState,
  MetricsSnapshot,
  ServerMessage,
  Topology,
  TopologyNode,
} from '@sd/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OverviewPage } from '../src/pages/overview/OverviewPage';
import { nodeStatusText, statusLine } from '../src/pages/overview/topology';
import { fakeSocketClient, jsonResponse, renderWithProviders, setViewportWidth } from './utils';

const GB = 1024 ** 3;

function node(over: Partial<TopologyNode> & Pick<TopologyNode, 'id' | 'label'>): TopologyNode {
  return {
    side: 'left',
    kind: 'project',
    status: 'ok',
    running: 0,
    total: 0,
    description: null,
    containerIds: [],
    ...over,
  };
}

const POKEDROP_IDS = ['p1', 'p2', 'p3', 'p4', 'p5'];

const TOPOLOGY: Topology = {
  host: { label: 'strlts-server', os: 'Ubuntu 24.04', uptimeSec: 5100 },
  nodes: [
    node({
      id: 'minecraft',
      label: 'Minecraft',
      kind: 'minecraft',
      status: 'stopped',
      total: 1,
      containerIds: ['mc1'],
    }),
    node({
      id: 'pokedrop',
      label: 'pokedrop',
      status: 'partial',
      running: 4,
      total: 5,
      containerIds: POKEDROP_IDS,
    }),
    node({
      id: 'tailscale',
      label: 'Tailscale',
      side: 'right',
      kind: 'static',
      status: 'static',
      description: 'Funnel для pokedrop',
    }),
    node({
      id: 'photos',
      label: 'Фото і відео',
      side: 'right',
      kind: 'planned',
      status: 'planned',
    }),
  ],
};

function container(id: string, service: string, over: Partial<ContainerSummary> = {}) {
  return {
    id,
    name: `pokedrop-${service}-1`,
    project: 'pokedrop-prod',
    service,
    state: 'running',
    status: 'Up 2 hours',
    startedAt: '2026-12-09T10:00:00Z',
    exitCode: null,
    memoryBytes: 180 * 1024 * 1024,
    protected: false,
    kind: null,
    ...over,
  } satisfies ContainerSummary;
}

const CONTAINERS: ContainerSummary[] = [
  container('p1', 'web'),
  container('p2', 'api'),
  container('p3', 'worker'),
  container('p4', 'postgres'),
  container('p5', 'redis', { state: 'exited', exitCode: 1, memoryBytes: null }),
  container('mc1', 'mc', {
    name: 'minecraft',
    project: 'minecraft',
    state: 'exited',
    exitCode: 0,
    memoryBytes: null,
    kind: 'minecraft',
  }),
];

const METRICS: MetricsSnapshot = {
  at: Date.now(),
  cpu: { percent: 7.2, model: 'Ryzen', cores: 12 },
  memory: { usedBytes: 2.4 * GB, totalBytes: 31.2 * GB },
  disk: { usedBytes: 71.3 * GB, totalBytes: 232 * GB, availBytes: 149 * GB },
  temperatureC: 35.4,
  network: { rxBytesPerSec: 0, txBytesPerSec: 0 },
  uptimeSec: 5100,
  os: 'Ubuntu 24.04',
};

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

type Handler = (url: string, init: RequestInit | undefined) => Response | undefined;

function mockApi(extra: Handler = () => undefined) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = extra(url, init);
    if (custom) return custom;
    if (url === '/api/topology') return jsonResponse(200, TOPOLOGY);
    if (url === '/api/metrics/history') return jsonResponse(200, []);
    return jsonResponse(404, { error: 'not_found', message: 'Немає такого' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function calls(fetchMock: ReturnType<typeof mockApi>, url: string, method = 'GET') {
  return fetchMock.mock.calls.filter(
    ([u, init]) => String(u) === url && (init?.method ?? 'GET') === method,
  );
}

async function renderOverview(messages: ServerMessage[] = []) {
  const { client, sockets } = fakeSocketClient();
  renderWithProviders(<OverviewPage />, { socket: client });
  act(() => sockets[0]!.open());
  act(() => messages.forEach((m) => sockets[0]!.receive(m)));
  await screen.findByText('strlts-server');
  return { client, socket: sockets[0]! };
}

const LIVE: ServerMessage[] = [
  { type: 'metrics', data: METRICS },
  { type: 'containers', data: CONTAINERS },
  { type: 'minecraft', data: MC_STOPPED },
];

describe('statusLine', () => {
  it('says everything works when all nodes are ok or static', () => {
    const t: Topology = {
      ...TOPOLOGY,
      nodes: [
        node({ id: 'a', label: 'pokedrop', status: 'ok', running: 5, total: 5 }),
        node({ id: 'b', label: 'Tailscale', kind: 'static', status: 'static' }),
        node({ id: 'c', label: 'AI-хмара', kind: 'planned', status: 'planned' }),
      ],
    };
    expect(statusLine(t).text).toBe('Усе працює');
  });

  it('names the single stopped Minecraft', () => {
    const t: Topology = {
      ...TOPOLOGY,
      nodes: [
        node({ id: 'a', label: 'pokedrop', status: 'ok', running: 5, total: 5 }),
        node({ id: 'mc', label: 'Minecraft', kind: 'minecraft', status: 'stopped' }),
      ],
    };
    expect(statusLine(t).text).toBe('Усе працює, крім Minecraft');
  });

  it('lists every node that is not working', () => {
    expect(statusLine(TOPOLOGY).text).toBe('Не працює: Minecraft, pokedrop');
  });
});

describe('nodeStatusText', () => {
  it.each([
    [
      node({ id: 'a', label: 'a', status: 'ok', running: 5, total: 5 }),
      '5 контейнерів, усі працюють',
    ],
    [
      node({ id: 'a', label: 'a', status: 'ok', running: 3, total: 3 }),
      '3 контейнери, усі працюють',
    ],
    [node({ id: 'a', label: 'a', status: 'ok', running: 1, total: 1 }), 'Працює'],
    [node({ id: 'a', label: 'a', status: 'partial', running: 4, total: 5 }), 'Працюють 4 з 5'],
    [node({ id: 'a', label: 'a', status: 'down', total: 2 }), 'Не працює'],
    [node({ id: 'a', label: 'a', kind: 'minecraft', status: 'stopped' }), 'Зупинений'],
    [node({ id: 'a', label: 'a', kind: 'planned', status: 'planned' }), 'заплановано'],
    [
      node({ id: 'a', label: 'a', kind: 'static', status: 'static', description: 'Funnel' }),
      'Funnel',
    ],
  ])('%#', (n, text) => {
    expect(nodeStatusText(n)).toBe(text);
  });
});

describe('OverviewPage on desktop', () => {
  it('shows a partial node as «Працюють 4 з 5»', async () => {
    mockApi();
    await renderOverview(LIVE);
    const schema = screen.getByRole('group', { name: 'Схема сервера' });
    const pokedrop = within(schema).getByRole('button', { name: /^pokedrop/ });
    expect(pokedrop).toHaveTextContent('Працюють 4 з 5');
    expect(within(schema).getByText('Ubuntu 24.04, працює 1 год 25 хв')).toBeInTheDocument();
  });

  it('shows the meters from the metrics snapshot', async () => {
    mockApi();
    await renderOverview(LIVE);
    expect(screen.getByText('7 %')).toBeInTheDocument();
    expect(screen.getByText('2.4 з 31 GB')).toBeInTheDocument();
    expect(screen.getByText('71 з 232 GB')).toBeInTheDocument();
    expect(screen.getByText('35 °C')).toBeInTheDocument();
  });

  it('computes the disk share like df: used / (used + available)', async () => {
    mockApi();
    await renderOverview(LIVE);
    // 71.3 / (71.3 + 149) = 32 %, not 71.3 / 232 = 31 %: the root reserve is left out.
    expect(screen.getByRole('meter', { name: 'Диск' })).toHaveAttribute('aria-valuenow', '32');
  });

  it('shows «—» when the temperature sensor is unavailable', async () => {
    mockApi();
    await renderOverview([{ type: 'metrics', data: { ...METRICS, temperatureC: null } }]);
    const meter = screen.getByRole('meter', { name: 'Температура' });
    expect(meter.parentElement).toHaveTextContent('Температура—');
  });

  it('opens the pokedrop panel with five «Перезапустити» buttons', async () => {
    mockApi();
    await renderOverview(LIVE);
    expect(screen.queryAllByRole('button', { name: 'Перезапустити' })).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: /^pokedrop/ }));

    const panel = screen.getByRole('region', { name: 'pokedrop' });
    expect(within(panel).getAllByRole('button', { name: 'Перезапустити' })).toHaveLength(5);
    expect(within(panel).getByRole('button', { name: 'Перезапустити все' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Відкрити всі логи' })).toHaveAttribute(
      'href',
      '/logs/p1',
    );
  });

  it('restarts one container and says «Перезапущено»', async () => {
    const fetchMock = mockApi((url, init) =>
      url === '/api/containers/p2/restart' && init?.method === 'POST'
        ? jsonResponse(204)
        : undefined,
    );
    await renderOverview(LIVE);
    await userEvent.click(screen.getByRole('button', { name: /^pokedrop/ }));
    const panel = screen.getByRole('region', { name: 'pokedrop' });

    await userEvent.click(within(panel).getAllByRole('button', { name: 'Перезапустити' })[1]!);

    expect(await screen.findByText('Перезапущено')).toBeInTheDocument();
    expect(calls(fetchMock, '/api/containers/p2/restart', 'POST')).toHaveLength(1);
  });

  it('shows the API message when a restart fails', async () => {
    mockApi((url) =>
      url === '/api/containers/p1/restart'
        ? jsonResponse(404, { error: 'not_found', message: 'Контейнер не знайдено' })
        : undefined,
    );
    await renderOverview(LIVE);
    await userEvent.click(screen.getByRole('button', { name: /^pokedrop/ }));
    const panel = screen.getByRole('region', { name: 'pokedrop' });

    await userEvent.click(within(panel).getAllByRole('button', { name: 'Перезапустити' })[0]!);

    expect(await screen.findByText('Контейнер не знайдено')).toBeInTheDocument();
  });

  it('says Docker is unreachable instead of a broken schema', async () => {
    const message =
      "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps";
    mockApi((url) =>
      url === '/api/topology'
        ? jsonResponse(503, { error: 'docker_unavailable', message })
        : undefined,
    );
    const { client, sockets } = fakeSocketClient();
    renderWithProviders(<OverviewPage />, { socket: client });
    act(() => sockets[0]!.open());
    act(() => sockets[0]!.receive({ type: 'error', message, channel: 'containers' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText(/Схему не вдалося завантажити/)).not.toBeInTheDocument();
  });

  it('the Minecraft node says Docker is unreachable, not that the container is missing', async () => {
    mockApi();
    await renderOverview([
      ...LIVE,
      { type: 'minecraft', data: { ...MC_STOPPED, status: 'unknown', containerId: null } },
    ]);
    await userEvent.click(screen.getByRole('button', { name: /^Minecraft/ }));
    const panel = screen.getByRole('region', { name: 'Minecraft' });
    expect(within(panel).getByRole('alert')).toHaveTextContent(
      "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps",
    );
    expect(within(panel).queryByText('Контейнер не знайдено')).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: /Запустити|Зупинити/ }),
    ).not.toBeInTheDocument();
  });

  it('says history is coming when there are no points yet', async () => {
    mockApi();
    await renderOverview(LIVE);
    expect(await screen.findByText("Історія з'явиться за кілька хвилин")).toBeInTheDocument();
  });
});

describe('OverviewPage on a phone', () => {
  it('starts Minecraft from the tree', async () => {
    setViewportWidth(390);
    const fetchMock = mockApi((url, init) =>
      url === '/api/minecraft/start' && init?.method === 'POST' ? jsonResponse(204) : undefined,
    );
    await renderOverview(LIVE);

    const tree = screen.getByRole('list', { name: 'Схема сервера' });
    await userEvent.click(within(tree).getByRole('button', { name: 'Запустити' }));

    await waitFor(() => expect(calls(fetchMock, '/api/minecraft/start', 'POST')).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Вийти' })).toBeInTheDocument();
  });

  it('shows the start error from the server', async () => {
    setViewportWidth(390);
    mockApi((url) =>
      url === '/api/minecraft/start'
        ? jsonResponse(409, { error: 'port_busy', message: 'Порт 25588 зайнятий' })
        : undefined,
    );
    await renderOverview(LIVE);

    await userEvent.click(screen.getByRole('button', { name: 'Запустити' }));

    expect(await screen.findByText('Порт 25588 зайнятий')).toBeInTheDocument();
  });
});
