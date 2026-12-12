import type { McState, ServerMessage } from '@sd/shared';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyLine, colorizeLine, Console, logDelta } from '../src/components/Console';
import { applyTheme } from '../src/lib/theme';
import { avatarTone } from '../src/pages/minecraft/avatar';
import { McActions } from '../src/pages/minecraft/McActions';
import { MinecraftPage } from '../src/pages/minecraft/MinecraftPage';
import {
  fakeSocketClient,
  jsonResponse,
  renderWithProviders,
  setThemeVars,
  setViewportWidth,
} from './utils';

// jsdom cannot run xterm: a fake terminal records what the console writes.
const terminals = vi.hoisted(
  () =>
    [] as Array<{
      out: string;
      resets: number;
      disposed: boolean;
      options: { theme?: Record<string, string | undefined> };
      themes: Array<Record<string, string | undefined>>;
    }>,
);

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    rec;
    constructor(options: { theme?: Record<string, string | undefined> }) {
      const themes: Array<Record<string, string | undefined>> = [];
      // Like xterm: assigning options.theme re-themes the terminal.
      const opts = {
        get theme() {
          return themes.at(-1);
        },
        set theme(t) {
          if (t) themes.push(t);
        },
      };
      opts.theme = options.theme;
      this.rec = { out: '', resets: 0, disposed: false, options: opts, themes };
      terminals.push(this.rec);
    }
    get options() {
      return this.rec.options;
    }
    loadAddon() {}
    open() {}
    write(s: string) {
      this.rec.out += s;
    }
    scrollToBottom() {}
    reset() {
      this.rec.out = '';
      this.rec.resets++;
    }
    dispose() {
      this.rec.disposed = true;
    }
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
  },
}));

beforeEach(() => {
  terminals.length = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

const GB = 1024 ** 3;

const RUNNING: McState = {
  status: 'running',
  containerId: 'mc1',
  startedAt: new Date(Date.now() - (3 * 3600 + 12 * 60) * 1000).toISOString(),
  players: [
    {
      name: 'Steve_01',
      op: false,
      dimension: 'minecraft:overworld',
      pos: { x: 212.4, y: 64, z: -1034.7 },
    },
    { name: 'Alex', op: true, dimension: 'minecraft:overworld', pos: { x: 198, y: 70, z: -1012 } },
    {
      name: 'ded_control',
      op: false,
      dimension: 'minecraft:the_nether',
      pos: { x: 30, y: 88, z: -125 },
    },
  ],
  online: 3,
  max: 20,
  tps: 18.6,
  memoryBytes: 9.8 * GB,
  memoryLimitBytes: 20 * GB,
  rconProblem: null,
};

const STARTING: McState = {
  ...RUNNING,
  status: 'starting',
  startedAt: new Date().toISOString(),
  players: [],
  online: 0,
  max: null,
  tps: null,
  memoryBytes: 2 * GB,
};

type Handler = (url: string, init: RequestInit | undefined) => Response | undefined;

function mockApi(handler: Handler = () => undefined) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/minecraft/schedule')
      return jsonResponse(200, {
        settings: { enabled: true, time: '05:00' },
        nextRunAt: null,
        phase: 'idle',
        lastResult: null,
      });
    return handler(url, init) ?? jsonResponse(200, { output: '' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function posts(fetchMock: ReturnType<typeof mockApi>, url: string) {
  return fetchMock.mock.calls
    .filter(([u, init]) => String(u) === url && init?.method === 'POST')
    .map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined));
}

function renderPage(state?: McState, more: ServerMessage[] = []) {
  const { client, sockets } = fakeSocketClient();
  renderWithProviders(<MinecraftPage />, { socket: client, route: '/minecraft' });
  act(() => sockets[0]!.open());
  if (state) act(() => sockets[0]!.receive({ type: 'minecraft', data: state }));
  act(() => more.forEach((m) => sockets[0]!.receive(m)));
  return { socket: sockets[0]! };
}

const players = () => screen.getByRole('region', { name: 'гравці' });

describe('MinecraftPage', () => {
  it('shows a neutral loading state before the first minecraft message', () => {
    mockApi();
    renderPage();
    expect(screen.getByText('Чекаю на стан сервера…')).toBeInTheDocument();
    expect(screen.queryByText(/не створено/)).not.toBeInTheDocument();
  });

  it('while starting, disables the command field and restart, says «Запускається…»', () => {
    mockApi();
    renderPage(STARTING);
    expect(screen.getByText('Запускається…')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('введи команду без /')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Перезапустити' })).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a server stuck in starting can still be stopped, after a confirmation', async () => {
    const fetchMock = mockApi((url) =>
      url === '/api/minecraft/stop' ? jsonResponse(204) : undefined,
    );
    renderPage(STARTING);
    const stop = screen.getByRole('button', { name: 'Зупинити' });
    expect(stop).toBeEnabled();
    await userEvent.click(stop);
    expect(posts(fetchMock, '/api/minecraft/stop')).toHaveLength(0);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Зупинити' }));
    await waitFor(() => expect(posts(fetchMock, '/api/minecraft/stop')).toHaveLength(1));
  });

  it('explains a rejected RCON password', () => {
    mockApi();
    renderPage({ ...STARTING, rconProblem: 'auth' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'RCON відхилив пароль. Перевір rcon.password у server.properties і RCON_PASSWORD у deploy/.env та deploy/minecraft/.env',
    );
  });

  it('explains a start that takes over 5 minutes', () => {
    mockApi();
    renderPage({ ...STARTING, rconProblem: 'slow' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Сервер стартує вже понад 5 хвилин, а RCON не відповідає. Перевір enable-rcon і rcon.port у server.properties або журнал контейнера',
    );
  });

  it('without Docker: says so instead of the create-container hint, no actions', () => {
    mockApi();
    renderPage({ ...STARTING, status: 'unknown', containerId: null, startedAt: null });
    expect(screen.getByText("Немає зв'язку з Docker")).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Немає зв'язку з Docker (socket-proxy). Перевір: docker compose -f deploy/compose.yml ps",
    );
    expect(screen.queryByText(/docker compose up -d/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Запустити|Зупинити/ })).not.toBeInTheDocument();
  });

  it('shows status, uptime and facts of a running server', () => {
    mockApi();
    renderPage(RUNNING);
    expect(screen.getByRole('heading', { name: 'all the mods 10' })).toBeInTheDocument();
    expect(screen.getByText('Працює 3 год 12 хв')).toBeInTheDocument();
    const server = screen.getByRole('region', { name: 'all the mods 10' });
    expect(within(server).getByText('18.6')).toBeInTheDocument();
    expect(within(server).getByText('9.8 з 20 GB')).toBeInTheDocument();
    expect(within(server).getByText('3 з 20')).toBeInTheDocument();
    expect(within(server).getByText('25588')).toBeInTheDocument();
    expect(within(players()).getByText('3 з 20')).toBeInTheDocument();
    expect(within(players()).getByText('Overworld, 212 / 64 / -1035')).toBeInTheDocument();
    expect(within(players()).getByText('Nether, 30 / 88 / -125')).toBeInTheDocument();
  });

  it('crashed: red «Впав» and only «Запустити», which posts without a confirmation', async () => {
    const fetchMock = mockApi();
    renderPage({ ...RUNNING, status: 'crashed', players: [], online: 0, startedAt: null });
    expect(screen.getByText('Впав')).toHaveClass('text-bad');
    expect(screen.queryByRole('button', { name: 'Зупинити' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'all the mods 10' })).not.toHaveTextContent('9.8');
    await userEvent.click(screen.getByRole('button', { name: 'Запустити' }));
    await waitFor(() => expect(posts(fetchMock, '/api/minecraft/start')).toHaveLength(1));
    expect(await screen.findByText('Запускається…')).toBeInTheDocument();
  });

  it('missing container: says so and how to create it', () => {
    mockApi();
    renderPage({ ...STARTING, status: 'missing', containerId: null, startedAt: null });
    expect(screen.getByText('Контейнер не створено')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'нічний перезапуск' })).toHaveLength(1);
    expect(screen.getByText(/docker compose up -d/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Запустити' })).not.toBeInTheDocument();
  });

  it('«Зупинити» asks first, then posts', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(screen.getByRole('button', { name: 'Зупинити' }));
    expect(posts(fetchMock, '/api/minecraft/stop')).toHaveLength(0);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Зупинити' }));
    await waitFor(() => expect(posts(fetchMock, '/api/minecraft/stop')).toHaveLength(1));
  });

  it('restart says it is restarting, not done: the server needs minutes to load', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(screen.getByRole('button', { name: 'Перезапустити' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Перезапустити' }));
    await waitFor(() => expect(posts(fetchMock, '/api/minecraft/restart')).toHaveLength(1));
    expect(await screen.findByText('Перезапускається…')).toBeInTheDocument();
    expect(screen.queryByText('Перезапущено')).not.toBeInTheDocument();
  });

  it('«Кікнути» opens a dialog and posts the kick with the reason', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(within(players()).getByRole('button', { name: /Alex/ }));
    await userEvent.click(within(players()).getByRole('button', { name: 'Кікнути' }));
    const dialog = await screen.findByRole('dialog', { name: 'Кікнути Alex?' });
    await userEvent.type(within(dialog).getByLabelText("Причина (необов'язково)"), 'афк');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Кікнути' }));
    await waitFor(() =>
      expect(posts(fetchMock, '/api/minecraft/players/Alex/kick')).toEqual([{ reason: 'афк' }]),
    );
  });

  it('a kick without a reason sends an empty body', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(within(players()).getByRole('button', { name: /Steve_01/ }));
    await userEvent.click(within(players()).getByRole('button', { name: 'Кікнути' }));
    const dialog = await screen.findByRole('dialog', { name: 'Кікнути Steve_01?' });
    await userEvent.type(within(dialog).getByLabelText("Причина (необов'язково)"), '   ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Кікнути' }));
    await waitFor(() =>
      expect(posts(fetchMock, '/api/minecraft/players/Steve_01/kick')).toEqual([{}]),
    );
  });

  it('an op player offers «Забрати op», others «Видати op»', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(within(players()).getByRole('button', { name: /Alex/ }));
    expect(within(players()).getByRole('button', { name: 'Забрати op' })).toBeInTheDocument();
    await userEvent.click(within(players()).getByRole('button', { name: /Steve_01/ }));
    await userEvent.click(within(players()).getByRole('button', { name: 'Видати op' }));
    await waitFor(() =>
      expect(posts(fetchMock, '/api/minecraft/players/Steve_01/op')).toHaveLength(1),
    );
  });

  it('says nobody is online when the list is empty', () => {
    mockApi();
    renderPage({ ...RUNNING, players: [], online: 0 });
    expect(within(players()).getByText('Нікого немає онлайн')).toBeInTheDocument();
  });
});

describe('TeleportForm', () => {
  const form = () => screen.getByRole('form', { name: 'телепорт' });

  it('rejects x = abc with «Вкажи координати числами» and sends nothing', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(within(form()).getByRole('radio', { name: 'На координати' }));
    await userEvent.type(within(form()).getByLabelText('x'), 'abc');
    await userEvent.type(within(form()).getByLabelText('y'), '64');
    await userEvent.type(within(form()).getByLabelText('z'), '10');
    await userEvent.click(within(form()).getByRole('button', { name: 'Телепортувати' }));
    expect(within(form()).getByText('Вкажи координати числами')).toBeInTheDocument();
    expect(posts(fetchMock, '/api/minecraft/teleport')).toHaveLength(0);
  });

  it('rejects coordinates outside the world', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(within(form()).getByRole('radio', { name: 'На координати' }));
    await userEvent.type(within(form()).getByLabelText('x'), '1');
    await userEvent.type(within(form()).getByLabelText('y'), '5000');
    await userEvent.type(within(form()).getByLabelText('z'), '1');
    await userEvent.click(within(form()).getByRole('button', { name: 'Телепортувати' }));
    expect(within(form()).getByRole('alert')).toHaveTextContent(/поза межами світу/);
    expect(posts(fetchMock, '/api/minecraft/teleport')).toHaveLength(0);
  });

  it('sends decimal and negative coordinates', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(within(form()).getByRole('radio', { name: 'На координати' }));
    await userEvent.type(within(form()).getByLabelText('x'), '-12.5');
    await userEvent.type(within(form()).getByLabelText('y'), '64');
    await userEvent.type(within(form()).getByLabelText('z'), '7,5');
    await userEvent.click(within(form()).getByRole('button', { name: 'Телепортувати' }));
    await waitFor(() =>
      expect(posts(fetchMock, '/api/minecraft/teleport')).toEqual([
        { who: 'Steve_01', to: { x: -12.5, y: 64, z: 7.5 } },
      ]),
    );
  });

  it('«Телепортувати» on a player fills «Кого»; «До кого» leaves that player out', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.click(within(players()).getByRole('button', { name: /ded_control/ }));
    await userEvent.click(within(players()).getByRole('button', { name: 'Телепортувати' }));
    expect(within(form()).getByLabelText('Кого')).toHaveValue('ded_control');
    const target = within(form()).getByLabelText('До кого');
    expect(within(target).queryByRole('option', { name: 'ded_control' })).not.toBeInTheDocument();
    await userEvent.selectOptions(target, 'Alex');
    await userEvent.click(within(form()).getByRole('button', { name: 'Телепортувати' }));
    await waitFor(() =>
      expect(posts(fetchMock, '/api/minecraft/teleport')).toEqual([
        { who: 'ded_control', to: { player: 'Alex' } },
      ]),
    );
  });
});

describe('CommandInput', () => {
  const field = () => screen.getByPlaceholderText('введи команду без /');

  it('sends on Enter, clears the field, and recalls history with arrows', async () => {
    const fetchMock = mockApi();
    renderPage(RUNNING);
    await userEvent.type(field(), 'time set day{Enter}');
    await waitFor(() =>
      expect(posts(fetchMock, '/api/minecraft/command')).toEqual([{ command: 'time set day' }]),
    );
    await waitFor(() => expect(field()).toHaveValue(''));
    await userEvent.type(field(), 'list{Enter}');
    await waitFor(() => expect(field()).toHaveValue(''));
    await userEvent.type(field(), '{ArrowUp}');
    expect(field()).toHaveValue('list');
    await userEvent.type(field(), '{ArrowUp}');
    expect(field()).toHaveValue('time set day');
    await userEvent.type(field(), '{ArrowDown}{ArrowDown}');
    expect(field()).toHaveValue('');
  });

  it('shows the API error under the field and keeps the text', async () => {
    mockApi((url) =>
      url === '/api/minecraft/command'
        ? jsonResponse(409, { error: 'mc_not_ready', message: 'Сервер ще запускається' })
        : undefined,
    );
    renderPage(RUNNING);
    await userEvent.type(field(), 'say hi{Enter}');
    expect(await screen.findByText('Сервер ще запускається')).toBeInTheDocument();
    expect(field()).toHaveValue('say hi');
  });
});

describe('layout', () => {
  const windows = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

  it('is one column on a phone: state, players, console, teleport, schedule', () => {
    setViewportWidth(390);
    mockApi();
    renderPage(RUNNING);
    expect(windows()).toEqual([
      'all the mods 10',
      'гравці',
      'консоль',
      'телепорт',
      'нічний перезапуск',
    ]);
  });

  it('places the windows on the 12-column grid from 1024 px', () => {
    mockApi();
    renderPage(RUNNING);
    const win = (name: string) => screen.getByRole('region', { name });
    expect(win('all the mods 10')).toHaveClass('lg:col-span-8');
    expect(win('гравці')).toHaveClass('lg:col-span-4');
    expect(win('консоль')).toHaveClass('lg:col-span-8');
    expect(win('телепорт')).toHaveClass('lg:col-span-4');
  });
});

describe('McActions', () => {
  const noop = async () => {};

  it('while starting: restart waits for RCON (disabled), stop stays available', () => {
    renderWithProviders(<McActions mc={STARTING} pending={null} onAction={noop} />);
    expect(screen.getByRole('button', { name: 'Перезапустити' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Зупинити' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Запустити' })).not.toBeInTheDocument();
  });

  it('disables both while an action is being sent', () => {
    renderWithProviders(<McActions mc={RUNNING} pending="stop" onAction={noop} />);
    expect(screen.getByRole('button', { name: 'Перезапустити' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Зупинити' })).toBeDisabled();
  });
});

describe('avatarTone', () => {
  const TONES = ['ac', 'ok', 'warn', 'info', 'c2'];

  it('gives the same nick the same tone', () => {
    for (const nick of ['Steve_01', 'Alex', 'ded_control', 'A'])
      expect(avatarTone(nick)).toBe(avatarTone(nick));
  });

  it('always returns one of the 5 tones', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const tone = avatarTone(`player_${i}`);
      expect(TONES).toContain(tone);
      seen.add(tone);
    }
    expect(seen.size).toBe(5);
    expect(TONES).toContain(avatarTone(''));
  });
});

describe('phone layout', () => {
  it('shows the actions as two full-width buttons above the console', () => {
    setViewportWidth(390);
    mockApi();
    renderPage(RUNNING);
    const restart = screen.getByRole('button', { name: 'Перезапустити' });
    expect(restart).toHaveClass('w-full');
    expect(screen.getByRole('button', { name: 'Зупинити' })).toHaveClass('w-full');
  });
});

describe('console lines', () => {
  const palette = {
    ac: '#F0B23E',
    onAc: '#2A1E05',
    ok: '#6FA35B',
    warn: '#E0AF68',
    bad: '#E58A77',
    dim: '#5E6A80',
  };

  it('classifies panel echo, errors, warnings and joins', () => {
    expect(classifyLine('[Панель] tp ded_control Steve_01')).toBe('panel');
    expect(classifyLine('[19:01:02] [Server thread/ERROR] [mod/]: boom')).toBe('error');
    expect(classifyLine('[19:01:02] [Server thread/WARN] [mod/]: hmm')).toBe('warn');
    expect(classifyLine('[19:01:02] [Server thread/INFO]: Alex joined the game')).toBe('join');
    expect(classifyLine('[19:01:02] [Server thread/INFO]: Saved the game')).toBeNull();
    expect(classifyLine('ERRORS were none')).toBeNull();
  });

  it('leaves chat plain even when it mimics the panel, a level or a join', () => {
    const chat = '[19:01:02] [Server thread/INFO] [minecraft/MinecraftServer]: <Steve_01> ';
    expect(classifyLine(`${chat}[Панель] stop`)).toBeNull();
    expect(classifyLine(`${chat}ERROR WARN`)).toBeNull();
    expect(classifyLine(`${chat}[x/ERROR]`)).toBeNull();
    expect(classifyLine(`${chat}Alex joined the game`)).toBeNull();
    expect(colorizeLine(`${chat}[Панель] stop`, palette)).not.toContain('240;178;62');
  });

  it('drops C1 controls that xterm would read as CSI / OSC', () => {
    expect(colorizeLine('<Steve_01> \u009b2J', palette)).toBe('<Steve_01> 2J');
    expect(colorizeLine('<Steve_01> \u009d8;;http://x\u0007link', palette)).toBe(
      '<Steve_01> 8;;http://xlink',
    );
  });

  it('dims the timestamp, colours the rest with 24-bit SGR and drops raw ESC', () => {
    expect(colorizeLine('[19:14:40] [Server thread/INFO]: Alex joined the game', palette)).toBe(
      '\x1b[38;2;94;106;128m[19:14:40]\x1b[39m' +
        '\x1b[38;2;111;163;91m [Server thread/INFO]: Alex joined the game\x1b[39m',
    );
    expect(colorizeLine('[Панель] op Alex', palette)).toBe(
      '\x1b[38;2;240;178;62m[Панель] op Alex\x1b[39m',
    );
    expect(colorizeLine('plain \x1b]0;evil\x07text', palette)).toBe('plain ]0;eviltext');
  });

  it('colours [Панель] with ac, joins with ok, WARN with warn and ERROR with bad', () => {
    const fg = (hex: string) =>
      `\x1b[38;2;${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(';')}m`;
    expect(colorizeLine('[Панель] list', palette)).toContain(fg(palette.ac));
    expect(
      colorizeLine('[19:01:02] [Server thread/INFO]: Alex joined the game', palette),
    ).toContain(fg(palette.ok));
    expect(colorizeLine('[19:01:02] [Server thread/WARN] [mod/]: hmm', palette)).toContain(
      fg(palette.warn),
    );
    expect(colorizeLine('[19:01:02] [Server thread/ERROR] [mod/]: boom', palette)).toContain(
      fg(palette.bad),
    );
  });

  it('writes no colour codes for a missing theme variable', () => {
    const none = { ac: '', onAc: '', ok: '', warn: '', bad: '', dim: '' };
    expect(colorizeLine('[19:14:40] [Server thread/ERROR]: boom', none)).toBe(
      '[19:14:40] [Server thread/ERROR]: boom',
    );
  });

  it('takes the xterm theme from the theme variables and re-themes on strlts:theme', () => {
    const mocha = setThemeVars('catppuccin');
    document.documentElement.style.setProperty('--ac-soft', '#cba6f72e');
    render(<Console lines={['[Панель] list']} />);
    const t = terminals[0]!;
    expect(t.options.theme).toMatchObject({
      background: mocha.bg2,
      foreground: mocha.tx,
      cursor: mocha.ac,
      selectionBackground: '#cba6f72e',
    });
    const before = t.out;

    const gruvbox = setThemeVars('gruvbox');
    act(() => applyTheme('gruvbox'));
    expect(t.themes).toHaveLength(2);
    expect(t.options.theme).toMatchObject({
      background: gruvbox.bg2,
      foreground: gruvbox.tx,
      cursor: gruvbox.ac,
    });
    // Line colours are baked into the written text: it is repainted with the new accent.
    expect(t.resets).toBe(1);
    expect(t.out).not.toBe(before);
    expect(t.out).toContain('\x1b[38;2;250;189;47m[Панель] list');
  });

  it('derives the selection from --ac when --ac-soft is a color-mix() xterm cannot read', () => {
    const mocha = setThemeVars('catppuccin');
    document.documentElement.style.setProperty(
      '--ac-soft',
      'color-mix(in srgb, #cba6f7 18%, transparent)',
    );
    render(<Console lines={[]} />);
    expect(terminals[0]!.options.theme?.selectionBackground).toBe(`${mocha.ac}2e`);
  });

  it('finds the new lines of a capped buffer', () => {
    expect(logDelta([], ['a', 'b'])).toEqual({ reset: false, added: ['a', 'b'] });
    expect(logDelta(['a', 'b'], ['a', 'b', 'c'])).toEqual({ reset: false, added: ['c'] });
    expect(logDelta(['a', 'b', 'c'], ['c', 'd', 'e'])).toEqual({ reset: false, added: ['d', 'e'] });
    expect(logDelta(['a', 'b'], [])).toEqual({ reset: true, added: [] });
    expect(logDelta(['a', 'b'], ['x', 'y'])).toEqual({ reset: true, added: ['x', 'y'] });
  });

  it('Console appends only new lines and starts over on reset', () => {
    const { rerender, unmount } = render(<Console lines={['one']} />);
    const t = terminals[0]!;
    expect(t.out).toContain('one');
    rerender(<Console lines={['one', 'two']} />);
    expect(t.out.match(/one/g)).toHaveLength(1);
    expect(t.out).toContain('\r\ntwo');
    rerender(<Console lines={['fresh']} />);
    expect(t.resets).toBe(1);
    expect(t.out).not.toContain('one');
    expect(t.out).toContain('fresh');
    unmount();
    expect(t.disposed).toBe(true);
  });

  it('the page streams the minecraft container log into the console', () => {
    mockApi();
    renderPage(RUNNING, [
      { type: 'log', containerId: 'mc1', lines: ['[19:15:02] Made Alex a server operator'] },
    ]);
    expect(terminals.at(-1)!.out).toContain('Made Alex a server operator');
  });
});
