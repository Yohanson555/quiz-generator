import type { PeerOptions } from 'peerjs';

interface PeerEnvironment {
  [key: string]: unknown;
  VITE_PEER_HOST?: string;
  VITE_PEER_PORT?: string;
  VITE_PEER_PATH?: string;
  VITE_PEER_SECURE?: string;
  VITE_PEER_ICE_SERVERS?: string;
  VITE_PEER_BACKUP_HOST?: string;
  VITE_PEER_BACKUP_PORT?: string;
  VITE_PEER_BACKUP_PATH?: string;
  VITE_PEER_BACKUP_SECURE?: string;
}

export interface PeerServerConfig {
  id: 'primary' | 'backup';
  label: string;
  options: PeerOptions;
}

const DEFAULT_BACKUP_HOST = 'peerjs.untill.proxydns.com';
const DEFAULT_BACKUP_PATH = '/peerjs';

function parseIceServers(json: string): RTCIceServer[] {
  const message = 'VITE_PEER_ICE_SERVERS: ожидается JSON-массив STUN/TURN-серверов с полем urls';
  let servers: unknown;
  try {
    servers = JSON.parse(json);
  } catch {
    throw new Error(message);
  }
  if (!Array.isArray(servers)) throw new Error(message);
  for (const server of servers) {
    if (!server || typeof server !== 'object') throw new Error(message);
    const urls = typeof server.urls === 'string' ? [server.urls] : server.urls;
    if (!Array.isArray(urls) || !urls.length || urls.some((url: unknown) => typeof url !== 'string' || !/^(stun|stuns|turn|turns):\S+$/.test(url))) {
      throw new Error(message);
    }
    if (server.username !== undefined && typeof server.username !== 'string') throw new Error(message);
    if (server.credential !== undefined && typeof server.credential !== 'string') throw new Error(message);
  }
  return servers as RTCIceServer[];
}

/** Общие настройки для ведущего, пультов и телефонов капитанов. */
export function createPeerOptions(env: PeerEnvironment): PeerOptions {
  const options: PeerOptions = { debug: 1 };
  const host = env.VITE_PEER_HOST?.trim();
  if (host) {
    const port = Number(env.VITE_PEER_PORT?.trim() || 443);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('VITE_PEER_PORT: ожидается порт от 1 до 65535');
    options.host = host;
    options.port = port;
    options.path = env.VITE_PEER_PATH?.trim() || '/';
    options.secure = port === 443;
  }
  const secure = env.VITE_PEER_SECURE?.trim();
  if (secure) {
    if (secure !== 'true' && secure !== 'false') throw new Error('VITE_PEER_SECURE: ожидается true или false');
    options.secure = secure === 'true';
  }
  const iceServers = env.VITE_PEER_ICE_SERVERS?.trim();
  if (iceServers) options.config = { iceServers: parseIceServers(iceServers) };
  return options;
}

/** Серверы в порядке предпочтения клиентов. ICE-настройки общие для обоих. */
export function createPeerServers(env: PeerEnvironment): PeerServerConfig[] {
  const primary: PeerServerConfig = { id: 'primary', label: 'Основной сервер', options: createPeerOptions(env) };
  const backupHost = env.VITE_PEER_BACKUP_HOST?.trim() ?? DEFAULT_BACKUP_HOST;
  if (!backupHost) return [primary];
  const backup: PeerServerConfig = {
    id: 'backup',
    label: 'Резервный сервер',
    options: createPeerOptions({
      VITE_PEER_HOST: backupHost,
      VITE_PEER_PORT: env.VITE_PEER_BACKUP_PORT,
      VITE_PEER_PATH: env.VITE_PEER_BACKUP_PATH ?? (backupHost.toLowerCase() === DEFAULT_BACKUP_HOST ? DEFAULT_BACKUP_PATH : undefined),
      VITE_PEER_SECURE: env.VITE_PEER_BACKUP_SECURE,
      VITE_PEER_ICE_SERVERS: env.VITE_PEER_ICE_SERVERS,
    }),
  };
  const address = ({ options }: PeerServerConfig) => JSON.stringify([
    (options.host ?? '0.peerjs.com').toLowerCase(),
    options.port ?? 443,
    (options.path ?? '/').replace(/\/+$/, '') || '/',
    options.secure ?? true,
  ]);
  return address(primary) === address(backup) ? [primary] : [primary, backup];
}
