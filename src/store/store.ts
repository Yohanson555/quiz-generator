import { configureStore, type Middleware, type UnknownAction } from '@reduxjs/toolkit';
import type { Quiz } from '../quiz/types';
import { buildSteps, findStepIndex, type Outline } from '../quiz/sequence';
import { createGameSlice, initialGameState, type GameSlice, type GameState } from './gameSlice';

export type StoreMode = 'local' | 'remote';

export const outlineOf = (quiz: Quiz): Outline => ({
  questionIds: quiz.questions.map((q) => q.id),
  hasIntro: quiz.intro !== null,
  hasOutro: quiz.outro !== null,
  timerOverrides: Object.fromEntries(quiz.questions.filter((q) => q.timerSeconds).map((q) => [q.id, q.timerSeconds!])),
});

const storageKey = (quizId: string) => `quizgen:${quizId}:game`;

function loadPersisted(quiz: Quiz, outline: Outline): GameState | undefined {
  try {
    const raw = localStorage.getItem(storageKey(quiz.id));
    if (!raw) return undefined;
    const s = JSON.parse(raw) as GameState;
    if (typeof s.rev !== 'number' || !s.timer || !s.settings || !Array.isArray(s.teams)) return undefined;
    s.settings = { ...quiz.settings, ...s.settings };
    const steps = buildSteps(outline, s.settings.breakEvery);
    s.stepId = steps[findStepIndex(steps, s.stepId)].id;
    // Поля, появившиеся в новых версиях; присутствие телефонов после перезагрузки неизвестно
    return { ...initialGameState(s.settings, outline), ...s, presence: {} };
  } catch {
    return undefined;
  }
}

const isGameAction = (a: unknown): a is UnknownAction & { meta?: Record<string, unknown> } =>
  typeof (a as UnknownAction)?.type === 'string' && (a as UnknownAction).type.startsWith('game/');

/** Проставляет время в meta.now — редьюсеры не обращаются к Date.now() напрямую. */
const stampTime: Middleware = () => (next) => (action) =>
  isGameAction(action) && action.meta?.now == null ? next({ ...action, meta: { ...action.meta, now: Date.now() } }) : next(action);

export function createGameStore(
  quiz: Quiz,
  options: { mode: StoreMode; forward?: (action: UnknownAction) => void },
) {
  const outline = outlineOf(quiz);
  const slice: GameSlice = createGameSlice(outline);
  const replaceType = slice.actions.replaceState.type;

  // Ревизия увеличивается при каждом реальном изменении состояния (кроме синхронизации)
  const reducer = (state: GameState | undefined, action: UnknownAction): GameState => {
    const next = slice.reducer(state, action);
    if (state && next !== state && action.type !== replaceType) return { ...next, rev: state.rev + 1 };
    return next;
  };

  // На пульте команды не применяются локально, а отправляются ведущему устройству
  const forwardToHost: Middleware = () => (next) => (action) => {
    if (options.mode === 'remote' && isGameAction(action) && action.type !== replaceType) {
      options.forward?.({ type: action.type, payload: (action as { payload?: unknown }).payload });
      return action;
    }
    return next(action);
  };

  const preloaded =
    options.mode === 'local'
      ? (loadPersisted(quiz, outline) ?? initialGameState(quiz.settings, outline))
      : initialGameState(quiz.settings, outline);

  const store = configureStore({
    reducer: { game: reducer },
    preloadedState: { game: preloaded },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }).concat(forwardToHost, stampTime),
  });

  if (options.mode === 'local') {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastSaved = -1;
    const save = () => {
      const s = store.getState().game;
      if (s.rev === lastSaved) return;
      lastSaved = s.rev;
      localStorage.setItem(storageKey(quiz.id), JSON.stringify(s));
    };
    store.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(save, 150);
    });
    window.addEventListener('pagehide', save);
  }

  return { store, actions: slice.actions, outline };
}

export type GameStore = ReturnType<typeof createGameStore>['store'];
export type RootState = ReturnType<GameStore['getState']>;
export type AppDispatch = GameStore['dispatch'];
