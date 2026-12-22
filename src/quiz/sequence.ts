// Построение последовательности экранов из списка вопросов и настройки «перерыв каждые N вопросов».

export type Step =
  | { kind: 'welcome'; id: 'welcome' }
  | { kind: 'question'; id: string; questionId: string; qIndex: number; round: number }
  | { kind: 'break'; id: string; round: number; afterIndex: number }
  | { kind: 'closing'; id: 'closing' };

export interface Outline {
  questionIds: string[];
  hasIntro: boolean;
  hasOutro: boolean;
  /** Индивидуальное время для вопросов, если задано в quiz.json. */
  timerOverrides: Record<string, number>;
}

export const stepIdForQuestion = (questionId: string) => `q:${questionId}`;
/** Перерыв идентифицируется вопросом, после которого он идёт, — это переживает смену N. */
const breakId = (afterIndex: number) => `break:${afterIndex}`;

export function roundCount(total: number, breakEvery: number) {
  return breakEvery > 0 ? Math.max(1, Math.ceil(total / breakEvery)) : 1;
}

const cache = new WeakMap<Outline, Map<number, Step[]>>();

export function buildSteps(outline: Outline, breakEvery: number): Step[] {
  let byN = cache.get(outline);
  if (!byN) cache.set(outline, (byN = new Map()));
  const hit = byN.get(breakEvery);
  if (hit) return hit;

  const steps: Step[] = outline.hasIntro ? [{ kind: 'welcome', id: 'welcome' }] : [];
  const total = outline.questionIds.length;
  outline.questionIds.forEach((questionId, qIndex) => {
    const round = breakEvery > 0 ? Math.floor(qIndex / breakEvery) + 1 : 1;
    steps.push({ kind: 'question', id: stepIdForQuestion(questionId), questionId, qIndex, round });
    const isRoundEnd = breakEvery > 0 && (qIndex + 1) % breakEvery === 0 && qIndex + 1 < total;
    if (isRoundEnd) steps.push({ kind: 'break', id: breakId(qIndex), round, afterIndex: qIndex });
  });
  if (outline.hasOutro) steps.push({ kind: 'closing', id: 'closing' });
  byN.set(breakEvery, steps);
  return steps;
}

/** Индекс текущего шага; если шаг исчез (изменили N), подбираем ближайший. */
export function findStepIndex(steps: Step[], stepId: string): number {
  const i = steps.findIndex((s) => s.id === stepId);
  if (i !== -1) return i;
  if (stepId === 'closing') return steps.length - 1;
  const m = /^break:(\d+)$/.exec(stepId);
  if (m) {
    // Перерыва после этого вопроса больше нет — встаём на следующий вопрос (или финал)
    const after = Number(m[1]);
    const next = steps.findIndex((s) => s.kind === 'question' && s.qIndex > after);
    return next !== -1 ? next : steps.length - 1;
  }
  return 0;
}
