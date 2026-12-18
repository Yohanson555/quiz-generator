// Синхронизация окон/вкладок одного браузера на одном компьютере через BroadcastChannel.
// Например: «Экран» на проекторе (второй монитор) и «Панель ведущего» на ноутбуке.
import { nanoid, type UnknownAction } from "@reduxjs/toolkit";
import type { GameState } from '../store/gameSlice';
import type { GameStore } from '../store/store';

type Msg = { type: 'state'; from: string; state: GameState } | { type: 'hello'; from: string };

export function setupLocalSync(store: GameStore, quizId: string, replaceState: (s: GameState) => UnknownAction) {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const tabId = nanoid();
  const channel = new BroadcastChannel(`quizgen:${quizId}`);
  let lastRev = store.getState().game.rev;
  let applying = false;

  const post = (msg: Msg) => channel.postMessage(msg);

  const unsubscribe = store.subscribe(() => {
    const s = store.getState().game;
    if (applying || s.rev === lastRev) return;
    lastRev = s.rev;
    post({ type: 'state', from: tabId, state: s });
  });

  channel.onmessage = (e: MessageEvent<Msg>) => {
    const msg = e.data;
    const cur = store.getState().game;
    if (msg.type === 'hello') {
      post({ type: 'state', from: tabId, state: cur });
      return;
    }
    // Последний писатель побеждает; при равных ревизиях — детерминированно по id вкладки
    const incoming = msg.state;
    if (incoming.rev > cur.rev || (incoming.rev === cur.rev && msg.from > tabId && incoming !== cur)) {
      applying = true;
      store.dispatch(replaceState(incoming));
      applying = false;
      lastRev = incoming.rev;
    }
  };

  post({ type: 'hello', from: tabId });
  return () => {
    unsubscribe();
    channel.close();
  };
}
