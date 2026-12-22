// Типы формата quiz.json (schemaVersion 2). Схема: schema/quiz.schema.json

export type ImageFit = 'cover' | 'contain';

export interface QuizImage {
  src: string;
  alt?: string;
  fit?: ImageFit;
  credit?: string;
}

export interface QuizQuestion {
  id: string;
  timerSeconds?: number;
  question: { text: string; prompt?: string; image?: QuizImage | null };
  answer: {
    text: string;
    explanation?: string;
    image?: QuizImage | null;
    acceptedAlternatives?: string[];
    acceptanceRule?: string;
  };
  presenterNotes?: string;
}

export interface QuizSettings {
  timerSeconds: number;
  breakEvery: number;
  autoStartTimer: boolean;
  sound: boolean;
}

export interface ThemeColors {
  navy: string;
  cream: string;
  gold: string;
  light: string;
  muted: string;
  teal: string;
  answerText: string;
  answerAccent: string;
  imageDivider: string;
  questionRule: string;
  danger: string;
}

export interface QuizLabels {
  question: string;
  answer: string;
  round: string;
  timeUp: string;
  timeUpHint: string;
  scoreboardTitle: string;
  scoreboardAfter: string;
  scoreboardTeam: string;
  scoreboardTotal: string;
  scoreboardRound: string;
  scoreboardEmpty: string;
}

export interface QuizIntro {
  eyebrow?: string;
  title: string;
  greeting?: string;
  subtitle?: string;
  description?: string;
  image?: QuizImage | null;
}

export interface QuizBreak {
  eyebrow: string;
  title: string;
  subtitle?: string;
  image?: QuizImage | null;
}

export interface QuizOutro {
  title: string;
  greeting?: string;
  description?: string;
  farewell?: string;
  image?: QuizImage | null;
}

/** Файл quiz.json как он лежит на диске (необязательные поля могут отсутствовать). */
export interface QuizFile {
  schemaVersion: 2;
  id: string;
  title: string;
  locale?: string;
  settings?: Partial<QuizSettings>;
  theme?: {
    fontFamily?: string;
    fonts?: { regular?: string; bold?: string };
    colors?: Partial<ThemeColors>;
    logo?: { text?: string; src?: string };
  };
  labels?: Partial<QuizLabels>;
  intro: QuizIntro | null;
  break?: Partial<QuizBreak>;
  outro: QuizOutro | null;
  questions: QuizQuestion[];
}

/** Нормализованный квиз: значения по умолчанию подставлены, пути превращены в URL. */
export interface Quiz {
  id: string;
  title: string;
  locale: string;
  settings: QuizSettings;
  theme: {
    fontFamily: string;
    fonts: { regular?: string; bold?: string };
    colors: ThemeColors;
    logo: { text: string; src?: string };
  };
  labels: QuizLabels;
  intro: QuizIntro | null;
  break: QuizBreak;
  outro: QuizOutro | null;
  questions: QuizQuestion[];
  questionIndex: Map<string, number>;
}
