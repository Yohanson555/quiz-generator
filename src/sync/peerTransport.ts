import type Peer from 'peerjs';
import type { DataConnection, PeerOptions } from 'peerjs';
import type { PeerServerConfig } from './peerOptions';

export const PEER_CONNECT_TIMEOUT = 12000;
export const PEER_RETRY_DELAY = 2500;

export type PeerFactory = (options: PeerOptions, id?: string) => Peer;
export interface PeerServerStatus {
  id: PeerServerConfig['id'];
  label: string;
  state: 'connecting' | 'ready' | 'error';
  error?: string;
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const permanentError = (error: { type?: string }) => error.type === 'browser-incompatible' || error.type === 'invalid-id';

/** Один и тот же ведущий доступен через каждый сервер, даже при разной доступности сетей. */
export function listenOnPeerServers(
  servers: PeerServerConfig[],
  hostId: string,
  handlers: {
    createPeer: PeerFactory;
    onConnection: (connection: DataConnection) => void;
    onStatus: (statuses: PeerServerStatus[]) => void;
  },
) {
  interface Slot {
    server: PeerServerConfig;
    state: PeerServerStatus['state'];
    blocked?: boolean;
    error?: string;
    peer?: Peer;
    connections: Set<DataConnection>;
    retry?: ReturnType<typeof setTimeout>;
    deadline?: ReturnType<typeof setTimeout>;
  }
  let stopped = false;
  const slots: Slot[] = servers.map((server) => ({ server, state: 'connecting', connections: new Set() }));
  const publish = () => {
    if (!stopped) handlers.onStatus(slots.map(({ server, state, error }) => ({ id: server.id, label: server.label, state, error })));
  };
  const fail = (slot: Slot, message: string, retry = true) => {
    if (stopped || slot.blocked) return;
    clearTimeout(slot.deadline);
    slot.state = 'error';
    slot.error = message;
    if (!retry) {
      slot.blocked = true;
      clearTimeout(slot.retry);
      slot.retry = undefined;
    }
    if (retry && !slot.blocked && !slot.retry) slot.retry = setTimeout(() => { slot.retry = undefined; open(slot); }, PEER_RETRY_DELAY);
    publish();
  };
  const armDeadline = (slot: Slot, peer: Peer) => {
    clearTimeout(slot.deadline);
    slot.deadline = setTimeout(() => {
      if (stopped || slot.peer !== peer || peer.open) return;
      if ([...slot.connections].some((connection) => connection.open)) {
        // Отмена зависшей попытки сигналинга сохраняет уже открытые P2P-соединения.
        peer.disconnect();
      } else {
        slot.peer = undefined;
        peer.destroy();
      }
      fail(slot, 'Сервер не ответил вовремя');
    }, PEER_CONNECT_TIMEOUT);
  };
  const open = (slot: Slot) => {
    if (stopped || slot.blocked) return;
    clearTimeout(slot.retry);
    slot.retry = undefined;
    slot.state = 'connecting';
    slot.error = undefined;
    publish();
    const previous = slot.peer;
    if (previous && !previous.destroyed) {
      if (previous.open) {
        slot.state = 'ready';
        publish();
      } else {
        armDeadline(slot, previous);
        if (previous.disconnected) {
          try { previous.reconnect(); } catch (error) { fail(slot, errorText(error)); }
        }
      }
      return;
    }
    let peer: Peer;
    try { peer = handlers.createPeer(slot.server.options, hostId); } catch (error) {
      fail(slot, errorText(error), false);
      return;
    }
    slot.peer = peer;
    const active = () => !stopped && slot.peer === peer;
    armDeadline(slot, peer);
    peer.on('open', () => {
      if (!active()) return;
      clearTimeout(slot.deadline);
      clearTimeout(slot.retry);
      slot.retry = undefined;
      slot.state = 'ready';
      slot.error = undefined;
      publish();
    });
    peer.on('connection', (connection) => {
      if (!active()) { connection.close(); return; }
      slot.connections.add(connection);
      connection.on('close', () => slot.connections.delete(connection));
      handlers.onConnection(connection);
    });
    peer.on('disconnected', () => {
      if (active()) fail(slot, 'Потеряна связь с сервером сопряжения');
    });
    peer.on('error', (error) => {
      if (!active()) return;
      // Ошибка отдельного WebRTC-канала не требует перезапускать весь сигналинг.
      if (error.type === 'webrtc' || error.type === 'peer-unavailable') return;
      fail(slot, error.type === 'unavailable-id' ? 'Код комнаты занят на этом сервере' : errorText(error), !permanentError(error));
    });
    peer.on('close', () => {
      if (!active()) return;
      slot.peer = undefined;
      fail(slot, 'Соединение с сервером закрыто');
    });
  };
  slots.forEach(open);
  return () => {
    if (stopped) return;
    stopped = true;
    for (const slot of slots) {
      clearTimeout(slot.retry);
      clearTimeout(slot.deadline);
      const peer = slot.peer;
      slot.peer = undefined;
      slot.connections.forEach((connection) => connection.close());
      slot.connections.clear();
      peer?.destroy();
    }
  };
}

/** Клиент сначала ищет ведущего на основном сервере, затем на резервном. */
export function connectViaPeerServers(
  servers: PeerServerConfig[],
  hostId: string,
  metadata: unknown,
  handlers: {
    createPeer: PeerFactory;
    onOpen: () => void;
    onMessage: (message: unknown) => void;
    onStatus: (status: 'connecting' | 'connected' | 'reconnecting' | 'error', detail?: string) => void;
  },
) {
  if (!servers.length) throw new Error('Не задан сервер сопряжения');
  let stopped = false;
  let everConnected = false;
  let generation = 0;
  let peer: Peer | undefined;
  let connection: DataConnection | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    generation++;
    clearTimeout(retry);
    clearTimeout(deadline);
    const oldConnection = connection;
    const oldPeer = peer;
    connection = undefined;
    peer = undefined;
    oldConnection?.close();
    oldPeer?.destroy();
  };
  const start = (index: number) => {
    if (stopped) return;
    release();
    const attempt = generation;
    const server = servers[index];
    const active = () => !stopped && generation === attempt;
    const fail = (detail: string, retryable = true) => {
      if (!active()) return;
      release();
      if (!retryable) {
        handlers.onStatus('error', detail);
      } else if (index + 1 < servers.length) {
        start(index + 1);
      } else {
        handlers.onStatus(everConnected ? 'reconnecting' : 'error', detail);
        retry = setTimeout(() => start(0), PEER_RETRY_DELAY);
      }
    };
    handlers.onStatus(everConnected ? 'reconnecting' : 'connecting', index > 0 ? 'Пробуем резервный сервер…' : undefined);
    deadline = setTimeout(() => fail(`${server.label}: превышено время подключения`), PEER_CONNECT_TIMEOUT);
    let currentPeer: Peer;
    try { currentPeer = handlers.createPeer(server.options); } catch (error) { fail(errorText(error)); return; }
    peer = currentPeer;
    currentPeer.on('open', () => {
      if (!active()) return;
      let currentConnection: DataConnection;
      try { currentConnection = currentPeer.connect(hostId, { reliable: true, metadata }); } catch (error) {
        fail(errorText(error));
        return;
      }
      connection = currentConnection;
      const current = () => active() && connection === currentConnection;
      currentConnection.on('open', () => {
        if (!current()) return;
        clearTimeout(deadline);
        everConnected = true;
        handlers.onStatus('connected');
        handlers.onOpen();
      });
      currentConnection.on('data', (data) => {
        if (current()) handlers.onMessage(data);
      });
      currentConnection.on('close', () => { if (current()) fail('Соединение с ведущим закрыто'); });
      currentConnection.on('error', (error) => { if (current()) fail(errorText(error)); });
    });
    currentPeer.on('error', (error) => {
      if (!active() || connection?.open) return;
      const detail = error.type === 'peer-unavailable' ? 'Игра не найдена. Проверьте код и что игра открыта у ведущего.' : errorText(error);
      fail(`${server.label}: ${detail}`, !permanentError(error));
    });
    currentPeer.on('disconnected', () => {
      // Сигналинг уже не нужен работающему каналу к ведущему.
      if (active() && !connection?.open) fail('Потеряна связь с сервером сопряжения');
    });
    currentPeer.on('close', () => { if (active()) fail('Подключение закрыто'); });
  };
  start(0);
  return {
    send(message: unknown) { if (!stopped && connection?.open) connection.send(message); },
    isOpen: () => !stopped && !!connection?.open,
    reconnect() { if (!stopped && !connection?.open) start(0); },
    close() { stopped = true; release(); },
  };
}
