// Состояние игры: навигация, таймер, оверлей счёта, команды, отметки верных ответов, настройки.
// Все действия — сериализуемые объекты, поэтому их можно пересылать между вкладками и устройствами.
import { createSlice, nanoid, type PayloadAction } from '@reduxjs/toolkit';
import type { QuizSettings } from '../quiz/types';
import { buildSteps, findStepIndex, type Outline, type Step } from '../quiz/sequence';

export type Reveal = 'question' | 'answer';

export interface TimerState {
  status: 'idle' | 'running' | 'paused';
  /** Полная длительность текущего отсчёта, мс */
  durationMs: number;
  /** Момент окончания (epoch ms, по часам ведущего устройства) — только для running */
  endsAt: number | null;
  /** Остаток — для idle/paused */
  remainingMs: number;
}

export interface Team {
  id: string;
  name: string;
}

export interface GameState {
  /** Номер ревизии: растёт при каждом изменении, нужен для синхронизации вкладок */
  rev: number;
  stepId: string;
  reveal: Reveal;
  scoreboard: boolean;
  timer: TimerState;
  settings: QuizSettings;
  teams: Team[];
  /** marks[questionId][teamId] = true — команда ответила верно */
  marks: Record<string, Record<string, true>>;
}

/** Время действия проставляет middleware (см. store.ts) — редьюсеры остаются чистыми. */
type Meta = { now?: number };
const nowOf = (action: unknown) => (action as { meta?: Meta }).meta?.now ?? Date.now();

const idleTimer = (durationMs: number): TimerState => ({ status: 'idle', durationMs, endsAt: null, remainingMs: durationMs });

export function timerRemaining(t: TimerState, now: number): number {
  if (t.status === 'running' && t.endsAt != null) return Math.max(0, t.endsAt - now);
  return t.remainingMs;
}
export const timerExpired = (t: TimerState, now: number) => t.status === 'running' && timerRemaining(t, now) <= 0;

export function initialGameState(settings: QuizSettings): GameState {
  return {
    rev: 0,
    stepId: 'welcome',
    reveal: 'question',
    scoreboard: false,
    timer: idleTimer(settings.timerSeconds * 1000),
    settings,
    teams: [],
    marks: {},
  };
}

export function createGameSlice(outline: Outline) {
  const steps = (s: GameState) => buildSteps(outline, s.settings.breakEvery);
  const current = (s: GameState): Step => {
    const all = steps(s);
    return all[findStepIndex(all, s.stepId)];
  };
  const durationFor = (s: GameState, step: Step) =>
    (step.kind === 'question' ? (outline.timerOverrides[step.questionId] ?? s.settings.timerSeconds) : s.settings.timerSeconds) * 1000;

  const enterStep = (s: GameState, index: number, now: number, autostart: boolean) => {
    const all = steps(s);
    const step = all[Math.max(0, Math.min(all.length - 1, index))];
    s.stepId = step.id;
    s.reveal = 'question';
    s.scoreboard = false;
    s.timer = idleTimer(durationFor(s, step));
    if (autostart && step.kind === 'question' && s.settings.autoStartTimer) {
      s.timer = { ...s.timer, status: 'running', endsAt: now + s.timer.durationMs };
    }
  };

  const startTimer = (t: TimerState, now: number) => {
    t.status = 'running';
    t.endsAt = now + t.durationMs;
    t.remainingMs = t.durationMs;
  };

  return createSlice({
    name: 'game',
    initialState: initialGameState({ timerSeconds: 60, breakEvery: 10, autoStartTimer: true, sound: true }),
    reducers: {
      // ── Навигация ──────────────────────────────────────────────
      next(s, a: PayloadAction) {
        const all = steps(s);
        const i = findStepIndex(all, s.stepId);
        if (i < all.length - 1) enterStep(s, i + 1, nowOf(a), true);
      },
      prev(s, a: PayloadAction) {
        const i = findStepIndex(steps(s), s.stepId);
        if (i > 0) enterStep(s, i - 1, nowOf(a), false);
      },
      goTo(s, a: PayloadAction<string>) {
        const all = steps(s);
        const i = all.findIndex((x) => x.id === a.payload);
        if (i !== -1) enterStep(s, i, nowOf(a), false);
      },
      showAnswer(s) {
        if (current(s).kind !== 'question') return;
        s.reveal = 'answer';
        s.scoreboard = false;
        s.timer = idleTimer(s.timer.durationMs);
      },
      showQuestion(s) {
        if (current(s).kind !== 'question') return;
        s.reveal = 'question';
        s.scoreboard = false;
        s.timer = idleTimer(s.timer.durationMs);
      },
      setScoreboard(s, a: PayloadAction<boolean>) {
        s.scoreboard = a.payload;
      },
      toggleScoreboard(s) {
        s.scoreboard = !s.scoreboard;
      },

      // ── Таймер ─────────────────────────────────────────────────
      timerStart(s, a: PayloadAction) {
        startTimer(s.timer, nowOf(a));
      },
      timerPause(s, a: PayloadAction) {
        const now = nowOf(a);
        if (s.timer.status !== 'running' || timerExpired(s.timer, now)) return;
        s.timer = { ...s.timer, status: 'paused', remainingMs: timerRemaining(s.timer, now), endsAt: null };
      },
      timerResume(s, a: PayloadAction) {
        if (s.timer.status !== 'paused') return;
        s.timer = { ...s.timer, status: 'running', endsAt: nowOf(a) + s.timer.remainingMs };
      },
      /** Старт / пауза / продолжить — одной кнопкой */
      timerToggle(s, a: PayloadAction) {
        const now = nowOf(a);
        const t = s.timer;
        if (t.status === 'idle') startTimer(t, now);
        else if (t.status === 'paused') s.timer = { ...t, status: 'running', endsAt: now + t.remainingMs };
        else if (timerExpired(t, now)) startTimer(t, now);
        else s.timer = { ...t, status: 'paused', remainingMs: timerRemaining(t, now), endsAt: null };
      },
      timerReset(s) {
        s.timer = idleTimer(durationFor(s, current(s)));
      },
      timerAdd(s, a: PayloadAction<number>) {
        const now = nowOf(a);
        const delta = a.payload * 1000;
        const t = s.timer;
        if (t.status === 'running' && t.endsAt != null) {
          t.endsAt = Math.max(t.endsAt, now) + delta;
          if (t.endsAt <= now) t.endsAt = now;
          t.durationMs = Math.max(t.durationMs, t.endsAt - now);
        } else {
          t.remainingMs = Math.max(1000, t.remainingMs + delta);
          if (t.status === 'idle') t.durationMs = t.remainingMs;
        }
      },

      // ── Настройки ──────────────────────────────────────────────
      updateSettings(s, a: PayloadAction<Partial<QuizSettings>>) {
        const prevBreak = s.settings.breakEvery;
        s.settings = { ...s.settings, ...a.payload };
        if (s.settings.breakEvery !== prevBreak) {
          const all = steps(s);
          s.stepId = all[findStepIndex(all, s.stepId)].id;
        }
        if (a.payload.timerSeconds != null && s.timer.status === 'idle') {
          s.timer = idleTimer(durationFor(s, current(s)));
        }
      },

      // ── Команды и счёт ─────────────────────────────────────────
      addTeam: {
        reducer(s, a: PayloadAction<Team>) {
          s.teams.push(a.payload);
        },
        prepare: (name: string) => ({ payload: { id: nanoid(8), name: name.trim() } }),
      },
      renameTeam(s, a: PayloadAction<{ id: string; name: string }>) {
        const t = s.teams.find((x) => x.id === a.payload.id);
        if (t) t.name = a.payload.name;
      },
      removeTeam(s, a: PayloadAction<string>) {
        s.teams = s.teams.filter((t) => t.id !== a.payload);
        for (const q of Object.values(s.marks)) delete q[a.payload];
      },
      moveTeam(s, a: PayloadAction<{ id: string; delta: number }>) {
        const i = s.teams.findIndex((t) => t.id === a.payload.id);
        const j = i + a.payload.delta;
        if (i < 0 || j < 0 || j >= s.teams.length) return;
        const [t] = s.teams.splice(i, 1);
        s.teams.splice(j, 0, t);
      },
      setMark(s, a: PayloadAction<{ questionId: string; teamId: string; correct: boolean }>) {
        const { questionId, teamId, correct } = a.payload;
        const q = (s.marks[questionId] ??= {});
        if (correct) q[teamId] = true;
        else delete q[teamId];
        if (Object.keys(q).length === 0) delete s.marks[questionId];
      },
      resetScores(s) {
        s.marks = {};
      },
      /** Новая игра: команды и настройки сохраняются, счёт и позиция сбрасываются */
      resetGame(s) {
        s.marks = {};
        s.stepId = 'welcome';
        s.reveal = 'question';
        s.scoreboard = false;
        s.timer = idleTimer(s.settings.timerSeconds * 1000);
      },

      /** Синхронизация: заменить состояние целиком (пришло из другой вкладки/устройства) */
      replaceState(_s, a: PayloadAction<GameState>) {
        return a.payload;
      },
    },
  });
}

export type GameSlice = ReturnType<typeof createGameSlice>;
export type GameActions = GameSlice['actions'];

/** Типы «команд», которые пульт может отправлять ведущему устройству. */
export const REMOTE_ALLOWED = new Set([
  'next', 'prev', 'goTo', 'showAnswer', 'showQuestion', 'setScoreboard', 'toggleScoreboard',
  'timerStart', 'timerPause', 'timerResume', 'timerToggle', 'timerReset', 'timerAdd',
  'updateSettings', 'addTeam', 'renameTeam', 'removeTeam', 'moveTeam', 'setMark', 'resetScores', 'resetGame',
].map((t) => `game/${t}`));
