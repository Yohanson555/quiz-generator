import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { UnknownAction } from '@reduxjs/toolkit';
import { Provider, useDispatch, useSelector } from 'react-redux';
import type { Quiz } from './quiz/types';
import { buildSteps, findStepIndex, roundCount, type Outline, type Step } from './quiz/sequence';
import { createGameStore, type AppDispatch, type RootState } from './store/store';
import type { GameActions, GameState } from './store/gameSlice';
import { setupLocalSync } from './sync/local';
import { runHostElection } from './sync/hosting';
import { connectRemote, type RemoteStatus } from './sync/peer';
import { clock } from './sync/clock';
import { roomStore } from './sync/room';

export interface SessionInfo {
  quiz: Quiz;
  outline: Outline;
  actions: GameActions;
  /** local — это устройство хранит состояние; remote — пульт, подключённый к другому устройству */
  mode: 'local' | 'remote';
  room?: string;
  /** Ключ ведущего (для пульта/удалённого экрана) */
  accessKey?: string;
  remote?: { status: RemoteStatus; detail?: string; synced: boolean };
}

const SessionContext = createContext<SessionInfo | null>(null);

export function useSession(): SessionInfo {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession вне GameSession');
  return s;
}

export const useGame = <T,>(selector: (s: GameState) => T) => useSelector((s: RootState) => selector(s.game));
export const useAppDispatch = () => useDispatch<AppDispatch>();

const noSubscribe = () => () => {};

/** Код комнаты для подключения телефонов капитанов (null — подключение выключено). */
export function useRoomCode(): string | null {
  const { quiz, mode, room } = useSession();
  const rooms = roomStore(quiz.id);
  const local = useSyncExternalStore(mode === 'local' ? rooms.subscribe : noSubscribe, rooms.get);
  return mode === 'local' ? local : (room ?? null);
}

/** Текущий экран, вопрос и сведения о раунде. */
export function useStep() {
  const { quiz, outline } = useSession();
  const stepId = useGame((s) => s.stepId);
  const breakEvery = useGame((s) => s.settings.breakEvery);
  return useMemo(() => {
    const steps = buildSteps(outline, breakEvery);
    const index = findStepIndex(steps, stepId);
    const step: Step = steps[index];
    const question = step.kind === 'question' ? quiz.questions[step.qIndex] : undefined;
    // Для начисления очков на перерыве/финале берём последний пройденный вопрос
    let scoringIndex = -1;
    for (let i = index; i >= 0; i--) {
      const s = steps[i];
      if (s.kind === 'question') {
        scoringIndex = s.qIndex;
        break;
      }
    }
    return {
      steps,
      index,
      step,
      question,
      scoringQuestion: scoringIndex >= 0 ? quiz.questions[scoringIndex] : undefined,
      scoringIndex,
      rounds: roundCount(quiz.questions.length, breakEvery),
      isFirst: index === 0,
      isLast: index === steps.length - 1,
    };
  }, [quiz, outline, stepId, breakEvery]);
}

export function GameSession({ quiz, room, accessKey, children }: { quiz: Quiz; room?: string; accessKey?: string; children: ReactNode }) {
  const [remote, setRemote] = useState<SessionInfo['remote']>(room ? { status: 'connecting', synced: false } : undefined);

  // Пульт отправляет команды через соединение, созданное в эффекте ниже
  const sendRef = useRef<(a: UnknownAction) => void>(() => {});
  const session = useMemo(
    () => createGameStore(quiz, room ? { mode: 'remote', forward: (a) => sendRef.current(a) } : { mode: 'local' }),
    [quiz, room],
  );

  useEffect(() => {
    if (room) {
      const client = connectRemote(quiz.id, room, accessKey, {
        onState: (state, hostNow) => {
          clock.offset = hostNow - Date.now();
          session.store.dispatch(session.actions.replaceState(state));
          setRemote((r) => (r?.synced && r.status === 'connected' ? r : { status: 'connected', synced: true }));
        },
        onStatus: (status, detail) => setRemote((r) => ({ status, detail, synced: r?.synced ?? false })),
      });
      sendRef.current = client.send;
      return () => client.close();
    }
    const stopLocal = setupLocalSync(session.store, quiz.id, session.actions.replaceState);
    const stopHost = runHostElection(session, quiz.id);
    return () => {
      stopLocal();
      stopHost();
    };
  }, [session, quiz.id, room, accessKey]);

  const info: SessionInfo = {
    quiz,
    outline: session.outline,
    actions: session.actions,
    mode: room ? 'remote' : 'local',
    room,
    accessKey,
    remote,
  };

  return (
    <Provider store={session.store}>
      <SessionContext.Provider value={info}>{children}</SessionContext.Provider>
    </Provider>
  );
}
