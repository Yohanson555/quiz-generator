// Связь между устройствами через WebRTC (PeerJS). Без своего сервера и БД:
// бесплатный публичный сигнальный сервер PeerJS нужен только для «знакомства» устройств,
// дальше данные идут напрямую (P2P), в одной Wi‑Fi сети — внутри локальной сети.
//
// К ведущему устройству подключаются две роли:
//  • admin  — пульт ведущего или удалённый экран. Нужен секретный ключ; получает всё состояние игры
//             и может отправлять команды из REMOTE_ALLOWED.
//  • player — телефон капитана команды. Ключ не нужен; может только зарегистрировать команду и сдать
//             ответ, а получает урезанный «вид игрока» — только то, что касается его команды.
import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { UnknownAction } from '@reduxjs/toolkit';
import { answerWindow, REMOTE_ALLOWED, TEAM_NAME_MAX, type GameState, type Reveal, type TimerState } from '../store/gameSlice';
import type { GameActions } from '../store/gameSlice';
import type { GameStore } from '../store/store';
import { buildSteps, findStepIndex, roundCount, type Outline, type Step } from '../quiz/sequence';
import { peerIdFor, type HostStatus } from './room';

export type ConnMeta = { role: 'admin'; key?: string } | { role: 'player' };

/** Что видит телефон капитана */
export interface PlayerView {
  team: { id: string; name: string } | null;
  joinOpen: boolean;
  step: { kind: Step['kind']; questionId?: string; number?: number; round?: number };
  rounds: number;
  reveal: Reveal;
  timer: TimerState;
  /** Принятый ответ команды на текущий вопрос */
  answer: { questionId: string; text: string } | null;
  /** Засчитан ли ответ на текущий вопрос (известно, когда ведущий отметил) */
  correct: boolean;
  score: number;
}

export type PlayerErrorCode = 'closed' | 'join-closed' | 'name-taken' | 'name-empty' | 'no-team' | 'too-many';

export type PeerMsg =
  // ведущий ⇄ пульт
  | { type: 'state'; state: GameState; hostNow: number }
  | { type: 'action'; action: UnknownAction }
  | { type: 'hello' }
  | { type: 'denied' }
  | { type: 'ping' }
  // ведущий ⇄ телефон капитана
  | { type: 'p-hello'; token: string }
  | { type: 'p-join'; token: string; name: string }
  | { type: 'p-answer'; token: string; questionId: string; text: string }
  | { type: 'p-view'; view: PlayerView; hostNow: number }
  | { type: 'p-error'; code: PlayerErrorCode };

/** Свой сигнальный сервер можно задать при сборке: VITE_PEER_HOST, VITE_PEER_PORT, VITE_PEER_PATH. */
function peerOptions(): PeerOptions {
  const env = import.meta.env;
  const opts: PeerOptions = { debug: 1 };
  if (env.VITE_PEER_HOST) {
    opts.host = env.VITE_PEER_HOST;
    opts.port = Number(env.VITE_PEER_PORT ?? 443);
    opts.path = env.VITE_PEER_PATH ?? '/';
    opts.secure = opts.port === 443;
  }
  return opts;
}

const RETRYABLE = new Set(['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed', 'disconnected', 'peer-unavailable']);
const MAX_TEAMS = 100;
const PING_EVERY = 5000;
const PLAYER_TIMEOUT = 16000;
const normName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

export function playerViewFor(state: GameState, outline: Outline, token: string | undefined): PlayerView {
  const steps = buildSteps(outline, state.settings.breakEvery);
  const step = steps[findStepIndex(steps, state.stepId)];
  const team = token ? state.teams.find((t) => t.device === token) : undefined;
  const questionId = step.kind === 'question' ? step.questionId : undefined;
  const given = team && questionId ? state.answers[questionId]?.[team.id] : undefined;
  let score = 0;
  if (team) for (const q of Object.values(state.marks)) if (q[team.id]) score++;
  return {
    team: team ? { id: team.id, name: team.name } : null,
    joinOpen: state.joinOpen,
    step:
      step.kind === 'question'
        ? { kind: 'question', questionId: step.questionId, number: step.qIndex + 1, round: step.round }
        : step.kind === 'break'
          ? { kind: 'break', round: step.round }
          : { kind: step.kind },
    rounds: roundCount(outline.questionIds.length, state.settings.breakEvery),
    reveal: state.reveal,
    timer: state.timer,
    answer: given && questionId ? { questionId, text: given.text } : null,
    correct: !!(team && questionId && state.marks[questionId]?.[team.id]),
    score,
  };
}

export interface HostSession {
  store: GameStore;
  actions: GameActions;
  outline: Outline;
}

/** Ведущее устройство: принимает подключения, применяет команды и рассылает состояние. */
export function startPeerHost(session: HostSession, quizId: string, room: string, adminKey: string, onStatus: (s: HostStatus) => void) {
  const { store, actions, outline } = session;
  let peer: Peer | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const admins = new Set<DataConnection>();
  /** Телефоны капитанов и их токены (токен известен после p-hello / p-join) */
  const players = new Map<DataConnection, string | undefined>();
  /** Когда от телефона последний раз что-то приходило — молчащие дольше PLAYER_TIMEOUT считаются отключёнными */
  const lastSeen = new Map<DataConnection, number>();

  const status = (state: HostStatus['state'], error?: string) =>
    onStatus({ state, peers: admins.size, players: players.size, error, at: Date.now() });

  const game = () => store.getState().game;
  const send = (c: DataConnection, msg: PeerMsg) => {
    if (c.open) c.send(msg);
  };
  const sendState = (c: DataConnection) => send(c, { type: 'state', state: game(), hostNow: Date.now() });
  const sendView = (c: DataConnection) => send(c, { type: 'p-view', view: playerViewFor(game(), outline, players.get(c)), hostNow: Date.now() });
  const broadcast = () => {
    admins.forEach(sendState);
    players.forEach((_t, c) => sendView(c));
  };

  /** Отметить в состоянии, какие команды сейчас на связи */
  const syncPresence = () => {
    if (stopped) return;
    const s = game();
    const online = new Set(players.values());
    const next: Record<string, true> = {};
    for (const t of s.teams) if (t.device && online.has(t.device)) next[t.id] = true;
    const cur = s.presence;
    const same = Object.keys(next).length === Object.keys(cur).length && Object.keys(next).every((id) => cur[id]);
    if (!same) store.dispatch(actions.setPresence(next));
  };

  let lastRev = -1;
  const unsubscribe = store.subscribe(() => {
    const rev = game().rev;
    if (rev === lastRev) return;
    lastRev = rev;
    broadcast();
    queueMicrotask(syncPresence);
  });
  // Периодически шлём состояние: подстройка часов и самовосстановление после потерь
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const [c, t] of lastSeen) if (now - t > PLAYER_TIMEOUT) c.close();
    broadcast();
  }, 5000);

  const onPlayerMessage = (conn: DataConnection, msg: PeerMsg) => {
    const token = 'token' in msg && typeof msg.token === 'string' ? msg.token.slice(0, 64) : undefined;
    if (!token) return;
    players.set(conn, token);
    const s = game();
    const team = s.teams.find((t) => t.device === token);
    const fail = (code: PlayerErrorCode) => send(conn, { type: 'p-error', code });

    if (msg.type === 'p-join' && !team) {
      const name = String(msg.name ?? '').trim().replace(/\s+/g, ' ').slice(0, TEAM_NAME_MAX);
      const same = s.teams.find((t) => normName(t.name) === normName(name));
      if (!name) fail('name-empty');
      else if (!s.joinOpen) fail('join-closed');
      else if (same?.device) fail('name-taken');
      // Ведущий заранее завёл команду с таким названием — капитан «забирает» её себе
      else if (same) store.dispatch(actions.bindDevice({ teamId: same.id, device: token }));
      else if (s.teams.length >= MAX_TEAMS) fail('too-many');
      else store.dispatch(actions.addTeam(name, token));
    } else if (msg.type === 'p-answer') {
      if (!team) fail('no-team');
      else {
        const steps = buildSteps(outline, s.settings.breakEvery);
        const step = steps[findStepIndex(steps, s.stepId)];
        if (answerWindow(s, step, Date.now()) !== msg.questionId) fail('closed');
        else store.dispatch(actions.submitAnswer({ teamId: team.id, questionId: msg.questionId, text: String(msg.text ?? '') }));
      }
    }
    // Ответ телефону — всегда актуальный вид (он же подтверждение приёма)
    sendView(conn);
    syncPresence();
  };

  const open = () => {
    if (stopped) return;
    status('connecting');
    peer = new Peer(peerIdFor(quizId, room), peerOptions());
    peer.on('open', () => status('ready'));
    peer.on('connection', (conn) => {
      const meta = (conn.metadata ?? {}) as Partial<ConnMeta> & { key?: string };
      const isPlayer = meta.role === 'player';
      conn.on('open', () => {
        if (isPlayer) {
          players.set(conn, undefined);
          lastSeen.set(conn, Date.now());
        } else if (meta.key !== adminKey) {
          // Пульт без верного ключа — отказ. Код комнаты знают все игроки, ключ — только ведущий.
          send(conn, { type: 'denied' });
          setTimeout(() => conn.close(), 500);
          return;
        } else {
          admins.add(conn);
          sendState(conn);
        }
        status('ready');
      });
      conn.on('data', (raw) => {
        const msg = raw as PeerMsg;
        if (!msg || typeof msg !== 'object') return;
        if (isPlayer) {
          if (!players.has(conn)) return;
          lastSeen.set(conn, Date.now());
          if (msg.type !== 'ping') onPlayerMessage(conn, msg);
        } else if (admins.has(conn)) {
          if (msg.type === 'hello') sendState(conn);
          else if (msg.type === 'action' && REMOTE_ALLOWED.has(msg.action?.type)) {
            store.dispatch({ type: msg.action.type, payload: msg.action.payload });
          }
        }
      });
      const drop = () => {
        admins.delete(conn);
        lastSeen.delete(conn);
        if (players.delete(conn)) syncPresence();
        status(peer?.open ? 'ready' : 'connecting');
      };
      conn.on('close', drop);
      conn.on('error', drop);
    });
    peer.on('disconnected', () => {
      if (!stopped && peer && !peer.destroyed) setTimeout(() => peer && !peer.destroyed && peer.reconnect(), 2000);
    });
    peer.on('error', (err) => {
      const type = (err as { type?: string }).type ?? 'unknown';
      status('error', type === 'unavailable-id' ? 'Комната занята другим окном, повтор…' : String(err.message ?? type));
      if (RETRYABLE.has(type) || type === 'unknown') {
        peer?.destroy();
        admins.clear();
        players.clear();
        lastSeen.clear();
        syncPresence();
        clearTimeout(retry);
        retry = setTimeout(open, type === 'unavailable-id' ? 4000 : 3000);
      }
    });
  };
  open();
  syncPresence();

  return () => {
    clearTimeout(retry);
    clearInterval(heartbeat);
    unsubscribe();
    admins.forEach((c) => c.close());
    players.forEach((_t, c) => c.close());
    admins.clear();
    players.clear();
    syncPresence();
    stopped = true;
    peer?.destroy();
    onStatus({ state: 'off', peers: 0, players: 0, at: Date.now() });
  };
}

export type RemoteStatus = 'connecting' | 'connected' | 'reconnecting' | 'error' | 'denied';

/** Общий клиент: подключается к ведущему устройству и переподключается при обрывах. */
function connectToHost(
  quizId: string,
  room: string,
  metadata: ConnMeta,
  handlers: {
    onOpen: (send: (m: PeerMsg) => void) => void;
    onMessage: (m: PeerMsg) => void;
    onStatus: (s: RemoteStatus, detail?: string) => void;
  },
) {
  let peer: Peer | null = null;
  let conn: DataConnection | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let everConnected = false;

  const scheduleRetry = (detail?: string) => {
    if (stopped) return;
    handlers.onStatus(everConnected ? 'reconnecting' : 'error', detail);
    clearTimeout(retry);
    retry = setTimeout(connect, 2500);
  };

  const connect = () => {
    if (stopped) return;
    conn?.close();
    if (!peer || peer.destroyed || peer.disconnected) {
      peer?.destroy();
      peer = new Peer(peerOptions());
      peer.on('error', (err) => {
        const type = (err as { type?: string }).type;
        scheduleRetry(type === 'peer-unavailable' ? 'Игра не найдена. Проверьте код и что игра открыта у ведущего.' : err.message);
      });
      peer.on('open', () => attach());
      peer.on('disconnected', () => scheduleRetry('Потеряна связь с сервером сопряжения'));
    } else attach();
  };

  const send = (m: PeerMsg) => {
    if (conn?.open) conn.send(m);
  };

  const attach = () => {
    if (!peer || stopped) return;
    handlers.onStatus(everConnected ? 'reconnecting' : 'connecting');
    const c = peer.connect(peerIdFor(quizId, room), { reliable: true, metadata });
    conn = c;
    c.on('open', () => {
      everConnected = true;
      handlers.onStatus('connected');
      handlers.onOpen(send);
    });
    c.on('data', (raw) => {
      const msg = raw as PeerMsg;
      if (msg?.type === 'denied') {
        stopped = true;
        clearTimeout(retry);
        handlers.onStatus('denied', 'Неверный ключ ведущего. Откройте актуальную ссылку из раздела «Подключение».');
        return;
      }
      if (msg && typeof msg === 'object') handlers.onMessage(msg);
    });
    c.on('close', () => conn === c && scheduleRetry('Соединение закрыто'));
    c.on('error', () => conn === c && scheduleRetry('Ошибка соединения'));
  };

  // Вернулись на вкладку (устройство «проснулось») — переподключаемся сразу
  const onVisible = () => {
    if (document.visibilityState === 'visible' && !stopped && !conn?.open) {
      clearTimeout(retry);
      connect();
    }
  };
  document.addEventListener('visibilitychange', onVisible);
  // Страницу закрывают или перезагружают — закрываем соединение сразу, чтобы ведущий это увидел
  const onHide = (e: PageTransitionEvent) => {
    if (e.persisted) return;
    conn?.close();
    peer?.destroy();
  };
  window.addEventListener('pagehide', onHide);
  const ping = metadata.role === 'player' ? setInterval(() => send({ type: 'ping' }), PING_EVERY) : undefined;
  connect();

  return {
    send,
    isOpen: () => !!conn?.open,
    close() {
      stopped = true;
      clearTimeout(retry);
      clearInterval(ping);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', onHide);
      conn?.close();
      peer?.destroy();
    },
  };
}

/** Пульт ведущего / удалённый экран: отправляет команды, получает полное состояние. */
export function connectRemote(
  quizId: string,
  room: string,
  key: string | undefined,
  handlers: { onState: (s: GameState, hostNow: number) => void; onStatus: (s: RemoteStatus, detail?: string) => void },
) {
  const client = connectToHost(quizId, room, { role: 'admin', key }, {
    onOpen: (send) => send({ type: 'hello' }),
    onMessage: (msg) => msg.type === 'state' && handlers.onState(msg.state, msg.hostNow),
    onStatus: handlers.onStatus,
  });
  return {
    send: (action: UnknownAction) => client.send({ type: 'action', action }),
    isOpen: client.isOpen,
    close: client.close,
  };
}

/** Телефон капитана команды. */
export function connectPlayer(
  quizId: string,
  room: string,
  token: string,
  handlers: {
    onView: (v: PlayerView, hostNow: number) => void;
    onError: (code: PlayerErrorCode) => void;
    onStatus: (s: RemoteStatus, detail?: string) => void;
  },
) {
  const client = connectToHost(quizId, room, { role: 'player' }, {
    onOpen: (send) => send({ type: 'p-hello', token }),
    onMessage: (msg) => {
      if (msg.type === 'p-view') handlers.onView(msg.view, msg.hostNow);
      else if (msg.type === 'p-error') handlers.onError(msg.code);
    },
    onStatus: handlers.onStatus,
  });
  return {
    join: (name: string) => client.send({ type: 'p-join', token, name }),
    answer: (questionId: string, text: string) => client.send({ type: 'p-answer', token, questionId, text }),
    isOpen: client.isOpen,
    close: client.close,
  };
}
