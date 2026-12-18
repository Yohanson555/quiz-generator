import { fmt } from '../../quiz/loadQuiz';
import type { Quiz } from '../../quiz/types';
import type { TeamScore } from '../../scoring';

export function ScoreboardSlide({
  quiz,
  scores,
  afterQuestion,
  rounds,
}: {
  quiz: Quiz;
  scores: TeamScore[];
  afterQuestion: number;
  rounds: number;
}) {
  const { labels } = quiz;
  const n = scores.length;
  const rowH = Math.max(24, Math.min(66, 500 / Math.max(n + 1, 1)));
  const font = rowH * 0.48;
  const showRounds = rounds > 1 && rounds <= 6;
  const leader = scores[0]?.total ?? 0;

  return (
    <div className="slide slide-dark scoreboard">
      <div className="q-title" style={{ left: 65, top: 47 }}>
        {labels.scoreboardTitle}
      </div>
      {afterQuestion > 0 && (
        <div className="q-meta" style={{ right: 65, top: 52 }}>
          <span className="q-round">{fmt(labels.scoreboardAfter, { n: afterQuestion })}</span>
        </div>
      )}
      <div className="q-rule" style={{ left: 65, top: 112, width: 1150 }} />
      {n === 0 ? (
        <div className="sb-empty">{labels.scoreboardEmpty}</div>
      ) : (
        <div className="sb-table" style={{ ['--fs' as string]: `${font}px`, ['--row-h' as string]: `${rowH}px` }}>
          <div className="sb-row sb-head">
            <span className="sb-place">#</span>
            <span className="sb-name">{labels.scoreboardTeam}</span>
            {showRounds && Array.from({ length: rounds }, (_, i) => <span key={i} className="sb-round">{fmt(labels.scoreboardRound, { round: i + 1, rounds })}</span>)}
            <span className="sb-total">{labels.scoreboardTotal}</span>
          </div>
          {scores.map((s) => (
            <div key={s.team.id} className={`sb-row ${s.place === 1 && leader > 0 ? 'sb-leader' : ''}`}>
              <span className="sb-place">{s.place}</span>
              <span className="sb-name">{s.team.name}</span>
              {showRounds && s.byRound.map((v, i) => <span key={i} className="sb-round">{v}</span>)}
              <span className="sb-total">{s.total}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
