import { useMemo } from 'react';
import { useGame, useRoomCode, useSession, useStep } from '../session';
import { useTimerView } from '../hooks';
import { computeScores } from '../scoring';
import { Stage } from './Stage';
import { AnswerSlide, BreakSlide, ClosingSlide, QuestionSlide, TimeUpOverlay, WelcomeSlide } from './slides/Slides';
import { ScoreboardSlide } from './slides/ScoreboardSlide';
import { JoinBadge, JoinSlide } from './slides/JoinSlides';

/** То, что видят игроки: текущий слайд с учётом таймера, ответа и таблицы счёта. */
export function SlideView({ className }: { className?: string }) {
  const { quiz } = useSession();
  const { step, question, rounds, scoringIndex } = useStep();
  const reveal = useGame((s) => s.reveal);
  const scoreboard = useGame((s) => s.scoreboard);
  const teams = useGame((s) => s.teams);
  const marks = useGame((s) => s.marks);
  const settings = useGame((s) => s.settings);
  const joinOpen = useGame((s) => s.joinOpen);
  const joinScreen = useGame((s) => s.joinScreen);
  const room = useRoomCode();
  const timer = useTimerView();
  const scores = useMemo(() => computeScores(quiz, { teams, marks, settings }), [quiz, teams, marks, settings]);

  let content;
  const badge = joinOpen && room ? <JoinBadge room={room} /> : null;
  if (joinScreen && room) {
    content = <JoinSlide quiz={quiz} room={room} />;
  } else if (scoreboard) {
    content = <ScoreboardSlide quiz={quiz} scores={scores} afterQuestion={scoringIndex + 1} rounds={rounds} />;
  } else if (step.kind === 'welcome') {
    content = (
      <>
        <WelcomeSlide quiz={quiz} />
        {badge}
      </>
    );
  } else if (step.kind === 'break') {
    content = (
      <>
        <BreakSlide quiz={quiz} round={step.round} rounds={rounds} />
        {badge}
      </>
    );
  } else if (step.kind === 'closing') {
    content = <ClosingSlide quiz={quiz} />;
  } else if (question && reveal === 'answer') {
    content = <AnswerSlide quiz={quiz} question={question} number={step.qIndex + 1} />;
  } else if (question) {
    content = (
      <>
        <QuestionSlide quiz={quiz} question={question} number={step.qIndex + 1} round={step.round} rounds={rounds} timer={timer} />
        {timer.expired && <TimeUpOverlay quiz={quiz} />}
      </>
    );
  }

  const key = joinScreen && room ? 'join' : scoreboard ? 'scoreboard' : `${step.id}:${reveal}`;
  return (
    <Stage className={className}>
      <div key={key} className="slide-anim">
        {content}
      </div>
    </Stage>
  );
}
