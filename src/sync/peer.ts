// Связь между устройствами через WebRTC (PeerJS). Без своего сервера и БД:
// бесплатный публичный сигнальный сервер PeerJS нужен только для «знакомства» устройств,
// дальше данные идут напрямую (P2P), в одной Wi‑Fi сети — внутри локальной сети.
import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import type { UnknownAction } from '@reduxjs/toolkit';
import type { GameState } from '../store/gameSlice';
import { REMOTE_ALLOWED } from '../store/gameSlice';
import type { GameStore } from '../store/store';
import { peerIdFor, type HostStatus } from './room';

export type PeerMsg =
  | { type: 'state'; state: GameState; hostNow: number }
  | { type: 'action'; action: UnknownAction }
  | { type: 'hello' };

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

/** Ведущее устройство: принимает подключения пультов, применяет их команды и рассылает состояние. */
export function startPeerHost(store: GameStore, quizId: string, room: string, onStatus: (s: HostStatus) => void) {
  let peer: Peer | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const conns = new Set<DataConnection>();
  const status = (state: HostStatus['state'], error?: string) => onStatus({ state, peers: conns.size, error, at: Date.now() });

  const sendState = (c: DataConnection) => {
    if (c.open) c.send({ type: 'state', state: store.getState().game, hostNow: Date.now() } satisfies PeerMsg);
  };

  let lastRev = -1;
  const unsubscribe = store.subscribe(() => {
    const rev = store.getState().game.rev;
    if (rev === lastRev) return;
    lastRev = rev;
    conns.forEach(sendState);
  });
  // Периодически шлём состояние: подстройка часов и самовосстановление после потерь
  const heartbeat = setInterval(() => conns.forEach(sendState), 5000);

  const open = () => {
    if (stopped) return;
    status('connecting');
    peer = new Peer(peerIdFor(quizId, room), peerOptions());
    peer.on('open', () => status('ready'));
    peer.on('connection', (conn) => {
      conn.on('open', () => {
        conns.add(conn);
        sendState(conn);
        status('ready');
      });
      conn.on('data', (raw) => {
        const msg = raw as PeerMsg;
        if (msg?.type === 'hello') sendState(conn);
        else if (msg?.type === 'action' && REMOTE_ALLOWED.has(msg.action?.type)) {
          store.dispatch({ type: msg.action.type, payload: msg.action.payload });
        }
      });
      const drop = () => {
        conns.delete(conn);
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
        conns.clear();
        clearTimeout(retry);
        retry = setTimeout(open, type === 'unavailable-id' ? 4000 : 3000);
      }
    });
  };
  open();

  return () => {
    stopped = true;
    clearTimeout(retry);
    clearInterval(heartbeat);
    unsubscribe();
    conns.forEach((c) => c.close());
    peer?.destroy();
    onStatus({ state: 'off', peers: 0, at: Date.now() });
  };
}

export type RemoteStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

/** Пульт: подключается к ведущему устройству, отправляет команды, получает состояние. */
export function connectRemote(
  quizId: string,
  room: string,
  handlers: { onState: (s: GameState, hostNow: number) => void; onStatus: (s: RemoteStatus, detail?: string) => void },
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
        scheduleRetry(type === 'peer-unavailable' ? 'Ведущее устройство не найдено. Открыта ли игра на компьютере?' : err.message);
      });
      peer.on('open', () => attach());
      peer.on('disconnected', () => scheduleRetry('Потеряна связь с сервером сопряжения'));
    } else attach();
  };

  const attach = () => {
    if (!peer || stopped) return;
    handlers.onStatus(everConnected ? 'reconnecting' : 'connecting');
    const c = peer.connect(peerIdFor(quizId, room), { reliable: true });
    conn = c;
    c.on('open', () => {
      everConnected = true;
      handlers.onStatus('connected');
      c.send({ type: 'hello' } satisfies PeerMsg);
    });
    c.on('data', (raw) => {
      const msg = raw as PeerMsg;
      if (msg?.type === 'state') handlers.onState(msg.state, msg.hostNow);
    });
    c.on('close', () => conn === c && scheduleRetry('Соединение закрыто'));
    c.on('error', () => conn === c && scheduleRetry('Ошибка соединения'));
  };

  // Вернулись на вкладку (планшет «проснулся») — переподключаемся сразу
  const onVisible = () => {
    if (document.visibilityState === 'visible' && !conn?.open) {
      clearTimeout(retry);
      connect();
    }
  };
  document.addEventListener('visibilitychange', onVisible);
  connect();

  return {
    send(action: UnknownAction) {
      if (conn?.open) conn.send({ type: 'action', action } satisfies PeerMsg);
    },
    isOpen: () => !!conn?.open,
    close() {
      stopped = true;
      clearTimeout(retry);
      document.removeEventListener('visibilitychange', onVisible);
      conn?.close();
      peer?.destroy();
    },
  };
}
