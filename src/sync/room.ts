// Подключение других устройств. Хранится в localStorage ведущего компьютера:
//  • код комнаты — открытый, по нему подключаются телефоны капитанов (его можно показывать на экране);
//  • ключ ведущего — секретный, нужен пульту ведущего и удалённому экрану (полный доступ к игре).
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const roomKey = (quizId: string) => `quizgen:${quizId}:room`;
const statusKey = (quizId: string) => `quizgen:${quizId}:peer-status`;
const adminKeyKey = (quizId: string) => `quizgen:${quizId}:admin-key`;
const LOCAL_EVENT = 'quizgen-local-storage';

export function generateRoomCode(len = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

export const normalizeRoomCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Код для пульта ведущего вводится вручную как «комната-ключ». */
export function parseAccessCode(input: string): { room: string; key?: string } {
  const [room = '', key] = input.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return { room, key };
}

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
  /** Новый код комнаты всегда выдаётся вместе с новым ключом ведущего */
  set: (room: string | null) => {
    write(adminKeyKey(quizId), room ? generateRoomCode(8) : null);
    write(roomKey(quizId), room);
  },
  /** Ключ ведущего; для комнат, созданных старой версией, создаётся при первом обращении */
  adminKey: () => {
    let key = localStorage.getItem(adminKeyKey(quizId));
    if (!key && localStorage.getItem(roomKey(quizId))) {
      key = generateRoomCode(8);
      localStorage.setItem(adminKeyKey(quizId), key);
    }
    return key;
  },
  subscribe: (cb: () => void) => subscribeKey(roomKey(quizId), cb),
});

export type HostStatus = {
  state: 'off' | 'connecting' | 'ready' | 'error';
  /** Подключено пультов/экранов ведущего */
  peers: number;
  /** Подключено телефонов капитанов */
  players?: number;
  error?: string;
  at: number;
};

export const hostStatusStore = (quizId: string) => ({
  get: (): string | null => localStorage.getItem(statusKey(quizId)),
  set: (s: HostStatus | null) => write(statusKey(quizId), s ? JSON.stringify(s) : null),
  subscribe: (cb: () => void) => subscribeKey(statusKey(quizId), cb),
});
