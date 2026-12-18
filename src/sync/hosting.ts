// Выбор окна, которое обслуживает подключения пультов. Если на компьютере открыто несколько окон игры
// (экран + панель ведущего), «хостом» становится только одно (Web Locks API). Закрыли его — эстафету
// автоматически подхватывает другое окно.
import type { GameStore } from '../store/store';
import { startPeerHost } from './peer';
import { hostStatusStore, roomStore } from './room';

export function runHostElection(store: GameStore, quizId: string) {
  const rooms = roomStore(quizId);
  const statuses = hostStatusStore(quizId);
  const ac = new AbortController();

  const lead = async () => {
    let stopHost = null as (() => void) | null;
    const apply = () => {
      stopHost?.();
      stopHost = null;
      const room = rooms.get();
      if (room) stopHost = startPeerHost(store, quizId, room, (s) => statuses.set(s));
      else statuses.set(null);
    };
    const onHide = () => statuses.set({ state: 'off', peers: 0, at: Date.now() });
    apply();
    const unsubscribe = rooms.subscribe(apply);
    window.addEventListener('pagehide', onHide);
    await new Promise<void>((resolve) => ac.signal.addEventListener('abort', () => resolve()));
    window.removeEventListener('pagehide', onHide);
    unsubscribe();
    stopHost?.();
  };

  if ('locks' in navigator) {
    navigator.locks.request(`quizgen:${quizId}:peer-host`, { signal: ac.signal }, lead).catch(() => {});
  } else {
    void lead();
  }
  return () => ac.abort();
}
