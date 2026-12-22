// Связь между устройствами через WebRTC (PeerJS), без БД:
// публичный или собственный сигнальный сервер нужен только для «знакомства» устройств,
// дальше данные идут напрямую (P2P) или через TURN. В одной Wi‑Fi сети возможен прямой локальный обмен.
//
// К ведущему устройству подключаются две роли:
//  • admin  — пульт ведущего или удалённый экран. Нужен секретный ключ; получает всё состояние игры
//             и может отправлять команды из REMOTE_ALLOWED.
//  • player — телефон капитана команды. Ключ не нужен; может только зарегистрировать команду и сдать
//             ответ, а получает урезанный «вид игрока» — только то, что касается его команды.
import Peer, { type DataConnection } from 'peerjs';
import type { UnknownAction } from '@reduxjs/toolkit';
import { answerWindow, REMOTE_ALLOWED, TEAM_NAME_MAX, type GameState, type Reveal, type TimerState } from '../store/gameSlice';
import type { GameActions } from '../store/gameSlice';
import type { GameStore } from '../store/store';
import { buildSteps, findStepIndex, roundCount, type Outline, type Step } from '../quiz/sequence';
import { peerIdFor, type HostStatus } from './room';
import { createPeerServers } from './peerOptions';
import { connectViaPeerServers, listenOnPeerServers, type PeerFactory, type PeerServerStatus } from './peerTransport';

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

const peerServers = () => createPeerServers(import.meta.env);
const createPeer: PeerFactory = (options, id) => id === undefined ? new Peer(options) : new Peer(id, options);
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
  let stopped = false;
  let signaling: PeerServerStatus[] = [];
  let stopTransport = () => {};
  const admins = new Set<DataConnection>();
  /** Телефоны капитанов и их токены (токен известен после p-hello / p-join) */
  const players = new Map<DataConnection, string | undefined>();
  /** Когда от телефона последний раз что-то приходило — молчащие дольше PLAYER_TIMEOUT считаются отключёнными */
  const lastSeen = new Map<DataConnection, number>();

  const status = (error?: string) => {
    if (stopped) return;
    const state = error ? 'error' : signaling.some((s) => s.state === 'ready') ? 'ready'
      : signaling.some((s) => s.state === 'connecting') ? 'connecting' : 'error';
    const warnings = signaling.filter((s) => s.error).map((s) => `${s.label}: ${s.error}`).join('; ');
    onStatus({ state, peers: admins.size, players: players.size, error: error ?? (warnings || undefined), at: Date.now() });
  };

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

  const onConnection = (conn: DataConnection) => {
    let dropped = false;
    const meta = (conn.metadata ?? {}) as Partial<ConnMeta> & { key?: string };
    const isPlayer = meta.role === 'player';
    conn.on('open', () => {
      if (stopped || dropped) { conn.close(); return; }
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
      status();
    });
    conn.on('data', (raw) => {
      if (stopped) return;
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
      dropped = true;
      admins.delete(conn);
      lastSeen.delete(conn);
      if (players.delete(conn)) syncPresence();
      status();
    };
    conn.on('close', drop);
    conn.on('error', drop);
  };
  try {
    stopTransport = listenOnPeerServers(peerServers(), peerIdFor(quizId, room), {
      createPeer,
      onConnection,
      onStatus: (statuses) => { signaling = statuses; status(); },
    });
  } catch (error) {
    status(error instanceof Error ? error.message : String(error));
  }
  syncPresence();

  return () => {
    stopped = true;
    clearInterval(heartbeat);
    unsubscribe();
    stopTransport();
    admins.clear();
    players.clear();
    lastSeen.clear();
    if (Object.keys(game().presence).length) store.dispatch(actions.setPresence({}));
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
  let stopped = false;
  let client: ReturnType<typeof connectViaPeerServers> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  const send = (message: PeerMsg) => client?.send(message);

  // Вернулись на вкладку (устройство «проснулось») — переподключаемся сразу
  const onVisible = () => {
    if (document.visibilityState === 'visible' && !stopped) client?.reconnect();
  };
  // Страницу закрывают или перезагружают — закрываем соединение сразу, чтобы ведущий это увидел
  const onHide = (e: PageTransitionEvent) => {
    if (!e.persisted) close();
  };
  const close = () => {
    stopped = true;
    clearInterval(ping);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pagehide', onHide);
    client?.close();
  };
  try {
    client = connectViaPeerServers(peerServers(), peerIdFor(quizId, room), metadata, {
      createPeer,
      onOpen: () => handlers.onOpen(send),
      onMessage: (raw) => {
        const message = raw as PeerMsg;
        if (message?.type === 'denied') {
          close();
          handlers.onStatus('denied', 'Неверный ключ ведущего. Откройте актуальную ссылку из раздела «Подключение».');
        } else if (message && typeof message === 'object') handlers.onMessage(message);
      },
      onStatus: handlers.onStatus,
    });
  } catch (error) {
    handlers.onStatus('error', error instanceof Error ? error.message : String(error));
  }
  if (stopped) client?.close();
  else if (client) {
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', onHide);
    if (metadata.role === 'player') ping = setInterval(() => send({ type: 'ping' }), PING_EVERY);
  }

  return {
    send,
    isOpen: () => client?.isOpen() ?? false,
    close,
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
