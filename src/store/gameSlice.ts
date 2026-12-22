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
  /** Токен телефона капитана, если команда играет с телефона */
  device?: string;
}

export interface TeamAnswer {
  text: string;
  /** Время приёма по часам ведущего устройства */
  at: number;
}

/** Максимальная длина ответа и названия команды, присланных с телефона */
export const ANSWER_MAX = 200;
export const TEAM_NAME_MAX = 40;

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
  /** answers[questionId][teamId] — ответы, присланные с телефонов капитанов */
  answers: Record<string, Record<string, TeamAnswer>>;
  /** Какие телефоны сейчас на связи (обновляет ведущее устройство) */
  presence: Record<string, true>;
  /** Открыта ли регистрация новых команд с телефонов */
  joinOpen: boolean;
  /** Показан ли на экране QR-код для подключения капитанов */
  joinScreen: boolean;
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

export function initialGameState(settings: QuizSettings, outline: Outline): GameState {
  const first = buildSteps(outline, settings.breakEvery)[0];
  const seconds = first.kind === 'question' ? (outline.timerOverrides[first.questionId] ?? settings.timerSeconds) : settings.timerSeconds;
  return {
    rev: 0,
    stepId: first.id,
    reveal: 'question',
    scoreboard: false,
    timer: idleTimer(seconds * 1000),
    settings,
    teams: [],
    marks: {},
    answers: {},
    presence: {},
    joinOpen: false,
    joinScreen: false,
  };
}

/** Принимаются ли сейчас ответы на вопрос: вопрос на экране, ответ не показан, время не вышло. */
export function answerWindow(s: Pick<GameState, 'reveal' | 'timer'>, step: Step, now: number): string | null {
  if (step.kind !== 'question' || s.reveal !== 'question' || timerExpired(s.timer, now)) return null;
  return step.questionId;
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
    s.joinScreen = false;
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
    initialState: initialGameState({ timerSeconds: 60, breakEvery: 10, autoStartTimer: true, sound: true }, outline),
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
        if (s.scoreboard) s.joinScreen = false;
      },
      setJoinScreen(s, a: PayloadAction<boolean>) {
        s.joinScreen = a.payload;
        if (a.payload) s.scoreboard = false;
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
          const { device } = a.payload;
          if (device) for (const t of s.teams) if (t.device === device) delete t.device;
          s.teams.push(a.payload);
        },
        prepare: (name: string, device?: string) => ({
          payload: { id: nanoid(8), name: name.trim(), ...(device ? { device } : {}) } as Team,
        }),
      },
      /** Привязать телефон капитана к существующей команде */
      bindDevice(s, a: PayloadAction<{ teamId: string; device: string }>) {
        const team = s.teams.find((t) => t.id === a.payload.teamId);
        if (!team) return;
        for (const t of s.teams) if (t.device === a.payload.device) delete t.device;
        team.device = a.payload.device;
      },
      /** Отвязать телефон: команда остаётся, ответы с телефона больше не принимаются */
      unbindDevice(s, a: PayloadAction<string>) {
        const team = s.teams.find((t) => t.id === a.payload);
        if (team) delete team.device;
        delete s.presence[a.payload];
      },
      setJoinOpen(s, a: PayloadAction<boolean>) {
        s.joinOpen = a.payload;
      },
      setPresence(s, a: PayloadAction<Record<string, true>>) {
        s.presence = a.payload;
      },
      /** Ответ с телефона капитана. Повторный ответ заменяет предыдущий; пустой — удаляет. */
      submitAnswer(s, a: PayloadAction<{ teamId: string; questionId: string; text: string }>) {
        const { teamId, questionId } = a.payload;
        const now = nowOf(a);
        if (!s.teams.some((t) => t.id === teamId && t.device)) return;
        if (answerWindow(s, current(s), now) !== questionId) return;
        const text = a.payload.text.trim().slice(0, ANSWER_MAX);
        const q = (s.answers[questionId] ??= {});
        if (text) q[teamId] = { text, at: now };
        else {
          delete q[teamId];
          if (Object.keys(q).length === 0) delete s.answers[questionId];
        }
      },
      renameTeam(s, a: PayloadAction<{ id: string; name: string }>) {
        const t = s.teams.find((x) => x.id === a.payload.id);
        if (t) t.name = a.payload.name;
      },
      removeTeam(s, a: PayloadAction<string>) {
        s.teams = s.teams.filter((t) => t.id !== a.payload);
        for (const q of Object.values(s.marks)) delete q[a.payload];
        for (const q of Object.values(s.answers)) delete q[a.payload];
        delete s.presence[a.payload];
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
      resetGame(s, a: PayloadAction) {
        s.marks = {};
        s.answers = {};
        enterStep(s, 0, nowOf(a), false);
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

/** Типы «команд», которые пульт ведущего может отправлять ведущему устройству.
 *  Телефоны капитанов команды не шлют — у них свой протокол (см. sync/peer.ts). */
export const REMOTE_ALLOWED = new Set([
  'next', 'prev', 'goTo', 'showAnswer', 'showQuestion', 'setScoreboard', 'toggleScoreboard',
  'timerStart', 'timerPause', 'timerResume', 'timerToggle', 'timerReset', 'timerAdd',
  'updateSettings', 'addTeam', 'renameTeam', 'removeTeam', 'moveTeam', 'setMark', 'resetScores', 'resetGame',
  'unbindDevice', 'setJoinOpen', 'setJoinScreen',
].map((t) => `game/${t}`));
