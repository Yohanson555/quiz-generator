import type { CSSProperties } from 'react';
import { fmt } from '../../quiz/loadQuiz';
import type { Quiz, QuizImage, QuizQuestion } from '../../quiz/types';
import { AutoFit } from '../AutoFit';
import { formatTime, type TimerView } from '../../hooks';

const pad2 = (n: number) => String(n).padStart(2, '0');

function Img({ image, style, className = '' }: { image: QuizImage; style?: CSSProperties; className?: string }) {
  return (
    <img
      className={`slide-img ${className}`}
      src={image.src}
      alt={image.alt ?? ''}
      draggable={false}
      style={{ objectFit: image.fit ?? 'cover', ...style }}
    />
  );
}

function Logo({ quiz, x = 68, y = 64 }: { quiz: Quiz; x?: number; y?: number }) {
  return (
    <div className="logo" style={{ left: x, top: y }}>
      {quiz.theme.logo.src ? <img src={quiz.theme.logo.src} alt="" /> : quiz.theme.logo.text}
    </div>
  );
}

/** Левая колонка «обложечных» слайдов: картинка справа, если она есть. */
function CoverImage({ image, x }: { image?: QuizImage | null; x: number }) {
  if (!image) return null;
  return <Img image={image} style={{ left: x, top: 0, width: 1280 - x, height: 720 }} />;
}

export function WelcomeSlide({ quiz }: { quiz: Quiz }) {
  const { intro } = quiz;
  if (!intro) return null;
  const w = intro.image ? 560 : 1140;
  return (
    <div className="slide slide-dark">
      <CoverImage image={intro.image} x={640} />
      <Logo quiz={quiz} />
      {intro.eyebrow && <div className="eyebrow" style={{ left: 135, top: 77, width: w - 70 }}>{intro.eyebrow}</div>}
      <AutoFit className="cover-body" max={69} min={30} style={{ left: 65, top: 150, width: w, height: 510 }} deps={[intro]}>
        <div className="cover-title">{intro.title}</div>
        {intro.greeting && <div className="cover-greeting">{intro.greeting}</div>}
        {intro.subtitle && <div className="cover-subtitle">{intro.subtitle}</div>}
        {intro.description && <div className="cover-description muted">{intro.description}</div>}
      </AutoFit>
    </div>
  );
}

export function BreakSlide({ quiz, round, rounds }: { quiz: Quiz; round: number; rounds: number }) {
  const b = quiz.break;
  const vars = { round, rounds };
  const w = b.image ? 580 : 1140;
  return (
    <div className="slide slide-dark">
      <CoverImage image={b.image} x={655} />
      <Logo quiz={quiz} />
      {b.eyebrow && <div className="eyebrow" style={{ left: 134, top: 77, width: w - 70 }}>{fmt(b.eyebrow, vars)}</div>}
      <AutoFit className="cover-body" max={81} min={30} style={{ left: 62, top: 180, width: w, height: 420 }} deps={[b, round]}>
        <div className="cover-title break-title">{fmt(b.title, vars)}</div>
        {b.subtitle && <div className="cover-greeting break-subtitle">{fmt(b.subtitle, vars)}</div>}
      </AutoFit>
    </div>
  );
}

export function ClosingSlide({ quiz }: { quiz: Quiz }) {
  const o = quiz.outro;
  if (!o) return null;
  const w = o.image ? 590 : 1140;
  return (
    <div className="slide slide-dark">
      <CoverImage image={o.image} x={677} />
      <Logo quiz={quiz} x={66} y={50} />
      <AutoFit className="cover-body" max={57} min={24} style={{ left: 62, top: 120, width: w, height: 560 }} deps={[o]}>
        <div className="cover-title">{o.title}</div>
        {o.greeting && <div className="closing-greeting">{o.greeting}</div>}
        {o.description && <div className="closing-description">{o.description}</div>}
        {o.farewell && <div className="closing-farewell">{o.farewell}</div>}
      </AutoFit>
    </div>
  );
}

export function QuestionSlide({
  quiz,
  question,
  number,
  round,
  rounds,
  timer,
}: {
  quiz: Quiz;
  question: QuizQuestion;
  number: number;
  round: number;
  rounds: number;
  timer: TimerView;
}) {
  const image = question.question.image;
  const width = image ? 615 : 1136;
  const showTimer = timer.timer.status !== 'idle' || timer.timer.remainingMs !== timer.timer.durationMs;
  const urgent = timer.timer.status === 'running' && timer.seconds <= 10;
  return (
    <div className="slide slide-dark">
      <div className="q-title" style={{ left: 65, top: 47 }}>
        {quiz.labels.question} {pad2(number)}
      </div>
      <div className="q-meta" style={{ right: 65, top: 40 }}>
        {rounds > 1 && <span className="q-round">{fmt(quiz.labels.round, { round, rounds })}</span>}
        <span className={`q-timer ${showTimer ? '' : 'q-timer--idle'} ${urgent ? 'q-timer--urgent' : ''} ${timer.timer.status === 'paused' ? 'q-timer--paused' : ''}`}>
          {formatTime(timer.seconds)}
        </span>
      </div>
      <div className="q-rule" style={{ left: 65, top: 112, width: 1150 }}>
        <div
          className={`q-rule-fill ${urgent ? 'urgent' : ''}`}
          style={{ transform: `scaleX(${timer.timer.status === 'idle' ? 0 : Math.min(1, timer.progress)})` }}
        />
      </div>
      <AutoFit className="q-body" max={image ? 41 : 49} min={18} style={{ left: 68, top: 140, width, height: 540 }} deps={[question]}>
        <div className="q-text">{question.question.text}</div>
        {question.question.prompt && <div className="q-prompt">{question.question.prompt}</div>}
      </AutoFit>
      {image && <Img image={{ fit: 'contain', ...image }} style={{ left: 720, top: 139, width: 495, height: 520 }} />}
    </div>
  );
}

export function AnswerSlide({ quiz, question, number }: { quiz: Quiz; question: QuizQuestion; number: number }) {
  const { answer } = question;
  const image = answer.image;
  const width = image ? 547 : 1140;
  return (
    <div className="slide slide-light">
      {image && (
        <>
          <Img image={image} style={{ left: 640, top: 0, width: 640, height: 720 }} />
          <div className="a-divider" style={{ left: 631, top: 0, width: 9, height: 720 }} />
        </>
      )}
      <div className="a-number" style={{ left: 66, top: 50 }}>
        {quiz.labels.answer} {pad2(number)}
      </div>
      <AutoFit className="a-body" max={61} min={18} style={{ left: 66, top: 130, width, height: 550 }} deps={[question]}>
        <div className="a-title">{answer.text}</div>
        <div className="a-accent" />
        {answer.explanation && <div className="a-explanation">{answer.explanation}</div>}
      </AutoFit>
    </div>
  );
}

export function TimeUpOverlay({ quiz }: { quiz: Quiz }) {
  return (
    <div className="timeup">
      <div className="timeup-card">
        <div className="timeup-icon" aria-hidden>
          <svg viewBox="0 0 24 24" width="120" height="120">
            <path
              fill="currentColor"
              d="M6 2h12v2h-1v3.6a5 5 0 0 1-1.9 3.9L13.6 12l1.5 .5a5 5 0 0 1 1.9 3.9V20h1v2H6v-2h1v-3.6a5 5 0 0 1 1.9-3.9l1.5-.5-1.5-.5A5 5 0 0 1 7 7.6V4H6V2Zm3 2v3.6a3 3 0 0 0 1.1 2.3L12 11.4l1.9-1.5A3 3 0 0 0 15 7.6V4H9Zm3 8.6-1.9 1.5A3 3 0 0 0 9 16.4V20h6v-3.6a3 3 0 0 0-1.1-2.3L12 12.6Z"
            />
          </svg>
        </div>
        <div className="timeup-title">{quiz.labels.timeUp}</div>
        {quiz.labels.timeUpHint && <div className="timeup-hint">{quiz.labels.timeUpHint}</div>}
      </div>
    </div>
  );
}
