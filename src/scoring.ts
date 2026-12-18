import type { GameState, Team } from './store/gameSlice';
import type { Quiz } from './quiz/types';

export interface TeamScore {
  team: Team;
  total: number;
  byRound: number[];
  place: number;
}

/** Подсчёт верных ответов по командам (и по раундам), с местами: 1, 1, 3… */
export function computeScores(quiz: Quiz, game: Pick<GameState, 'teams' | 'marks' | 'settings'>): TeamScore[] {
  const { breakEvery } = game.settings;
  const rounds = breakEvery > 0 ? Math.max(1, Math.ceil(quiz.questions.length / breakEvery)) : 1;
  const rows = game.teams.map((team) => {
    const byRound = new Array(rounds).fill(0);
    let total = 0;
    quiz.questions.forEach((q, i) => {
      if (game.marks[q.id]?.[team.id]) {
        total++;
        byRound[breakEvery > 0 ? Math.floor(i / breakEvery) : 0]++;
      }
    });
    return { team, total, byRound, place: 0 };
  });
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  sorted.forEach((r, i) => {
    r.place = i > 0 && sorted[i - 1].total === r.total ? sorted[i - 1].place : i + 1;
  });
  return sorted;
}
