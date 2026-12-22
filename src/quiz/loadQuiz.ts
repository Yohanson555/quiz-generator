import type { Quiz, QuizFile, QuizImage, QuizLabels, QuizSettings, ThemeColors } from './types';

export const DEFAULT_SETTINGS: QuizSettings = {
  timerSeconds: 60,
  breakEvery: 10,
  autoStartTimer: true,
  sound: true,
};

const DEFAULT_COLORS: ThemeColors = {
  navy: '#102938',
  cream: '#F9F0E2',
  gold: '#EDC275',
  light: '#F6F1E8',
  muted: '#A9C3C9',
  teal: '#0E6961',
  answerText: '#29454C',
  answerAccent: '#C58F38',
  imageDivider: '#D6A75F',
  questionRule: '#385463',
  danger: '#E5484D',
};

const DEFAULT_LABELS: QuizLabels = {
  question: 'Вопрос',
  answer: 'Ответ',
  round: 'Раунд {round} из {rounds}',
  timeUp: 'Время вышло!',
  timeUpHint: '',
  scoreboardTitle: 'Таблица результатов',
  scoreboardAfter: 'После вопроса {n}',
  scoreboardTeam: 'Команда',
  scoreboardTotal: 'Верных ответов',
  scoreboardRound: 'Раунд {round}',
  scoreboardEmpty: 'Команды пока не добавлены',
};

/** Адрес quiz.json относительно страницы — работает и в корне сайта, и в подпапке. */
export const QUIZ_URL = new URL('quiz/quiz.json', document.baseURI).href;

export async function loadQuiz(url = QUIZ_URL): Promise<Quiz> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Не удалось загрузить ${url}: HTTP ${res.status}`);
  const raw = (await res.json()) as QuizFile;
  if (raw.schemaVersion !== 2) throw new Error(`Неподдерживаемая версия формата: ${raw.schemaVersion}`);
  return normalizeQuiz(raw, url);
}

export function normalizeQuiz(raw: QuizFile, baseUrl: string): Quiz {
  const asset = (p?: string) => (p ? new URL(p, baseUrl).href : undefined);
  const img = (i?: QuizImage | null): QuizImage | null => (i ? { ...i, src: asset(i.src)! } : null);

  return {
    id: raw.id,
    title: raw.title,
    locale: raw.locale ?? 'ru-RU',
    settings: { ...DEFAULT_SETTINGS, ...raw.settings },
    theme: {
      fontFamily: raw.theme?.fontFamily ?? 'Inter',
      fonts: { regular: asset(raw.theme?.fonts?.regular), bold: asset(raw.theme?.fonts?.bold) },
      colors: { ...DEFAULT_COLORS, ...raw.theme?.colors },
      logo: { text: raw.theme?.logo?.text ?? '?', src: asset(raw.theme?.logo?.src) },
    },
    labels: { ...DEFAULT_LABELS, ...raw.labels },
    intro: raw.intro ? { ...raw.intro, image: img(raw.intro.image) } : null,
    break: {
      eyebrow: raw.break?.eyebrow ?? 'Завершён раунд {round}',
      title: raw.break?.title ?? 'Перерыв',
      subtitle: raw.break?.subtitle,
      image: img(raw.break?.image),
    },
    outro: raw.outro ? { ...raw.outro, image: img(raw.outro.image) } : null,
    questions: raw.questions.map((q) => ({
      ...q,
      question: { ...q.question, image: img(q.question.image) },
      answer: { ...q.answer, image: img(q.answer.image) },
    })),
    questionIndex: new Map(raw.questions.map((q, i) => [q.id, i])),
  };
}

/** Подстановка {round}, {rounds}, {n} в подписи. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** Шрифты и цвета темы → CSS-переменные и @font-face. */
export function applyTheme(quiz: Quiz) {
  const { theme } = quiz;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(theme.colors)) {
    root.style.setProperty(`--c-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}`, v);
  }
  const faces = [
    theme.fonts.regular && `@font-face{font-family:"QuizFont";src:url("${theme.fonts.regular}");font-weight:400;font-display:swap}`,
    theme.fonts.bold && `@font-face{font-family:"QuizFont";src:url("${theme.fonts.bold}");font-weight:700;font-display:swap}`,
  ].filter(Boolean);
  const style = document.createElement('style');
  style.textContent = faces.join('\n');
  document.head.appendChild(style);
  root.style.setProperty('--quiz-font', `"QuizFont", "${theme.fontFamily}", Inter, "Segoe UI", Arial, sans-serif`);
  document.title = quiz.title;
}

/** Предзагрузка картинок, чтобы слайды не «мигали» во время игры. */
export function preloadImages(quiz: Quiz) {
  const urls = new Set<string>();
  const add = (i?: QuizImage | null) => i && urls.add(i.src);
  add(quiz.intro?.image);
  add(quiz.break.image);
  add(quiz.outro?.image);
  quiz.questions.forEach((q) => {
    add(q.question.image);
    add(q.answer.image);
  });
  urls.forEach((u) => {
    const im = new Image();
    im.decoding = 'async';
    im.src = u;
  });
}
