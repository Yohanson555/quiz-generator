// Код комнаты для подключения пульта с другого устройства. Хранится в localStorage ведущего компьютера.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const roomKey = (quizId: string) => `quizgen:${quizId}:room`;
const statusKey = (quizId: string) => `quizgen:${quizId}:peer-status`;
const LOCAL_EVENT = 'quizgen-local-storage';

export function generateRoomCode(len = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export const normalizeRoomCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const peerIdFor = (quizId: string, room: string) => `quizgen-${quizId}-${normalizeRoomCode(room)}`;

function write(key: string, value: string | null) {
  if (value == null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
  // событие storage не приходит в ту же вкладку — сообщаем вручную
  window.dispatchEvent(new CustomEvent(LOCAL_EVENT, { detail: key }));
}

/** Подписка на изменения ключа localStorage (из этой и других вкладок). */
export function subscribeKey(key: string, cb: () => void) {
  const onStorage = (e: StorageEvent) => e.key === key && cb();
  const onLocal = (e: Event) => (e as CustomEvent).detail === key && cb();
  window.addEventListener('storage', onStorage);
  window.addEventListener(LOCAL_EVENT, onLocal);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(LOCAL_EVENT, onLocal);
  };
}

export const roomStore = (quizId: string) => ({
  key: roomKey(quizId),
  get: () => localStorage.getItem(roomKey(quizId)),
  set: (room: string | null) => write(roomKey(quizId), room),
  subscribe: (cb: () => void) => subscribeKey(roomKey(quizId), cb),
});

export type HostStatus = { state: 'off' | 'connecting' | 'ready' | 'error'; peers: number; error?: string; at: number };

export const hostStatusStore = (quizId: string) => ({
  get: (): string | null => localStorage.getItem(statusKey(quizId)),
  set: (s: HostStatus | null) => write(statusKey(quizId), s ? JSON.stringify(s) : null),
  subscribe: (cb: () => void) => subscribeKey(statusKey(quizId), cb),
});
