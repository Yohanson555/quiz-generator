import { useMemo, useState, type FormEvent } from 'react';
import { useAppDispatch, useGame, useSession, useStep } from '../../session';
import { computeScores } from '../../scoring';

function AddTeamForm({ compact = false }: { compact?: boolean }) {
  const { actions } = useSession();
  const dispatch = useAppDispatch();
  const [name, setName] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    dispatch(actions.addTeam(n));
    setName('');
  };
  return (
    <form className="add-team" onSubmit={submit}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Название команды" maxLength={60} />
      <button className="btn primary" disabled={!name.trim()}>
        {compact ? '+' : 'Добавить'}
      </button>
    </form>
  );
}

/** Быстрая отметка верных ответов на текущий (или последний пройденный) вопрос. */
export function ScoringPanel() {
  const { actions } = useSession();
  const dispatch = useAppDispatch();
  const { scoringQuestion, scoringIndex } = useStep();
  const teams = useGame((s) => s.teams);
  const marks = useGame((s) => s.marks);

  if (!scoringQuestion) return <p className="muted">Отметки появятся, когда начнутся вопросы.</p>;
  const qMarks = marks[scoringQuestion.id] ?? {};
  const count = teams.filter((t) => qMarks[t.id]).length;

  return (
    <div className="scoring">
      <div className="panel-head">
        <span>
          Вопрос {scoringIndex + 1}: <b>{scoringQuestion.answer.text}</b>
        </span>
        <span className="muted">
          верно: {count} из {teams.length}
        </span>
      </div>
      {teams.length === 0 && (
        <>
          <p className="muted">Добавьте команды, чтобы вести счёт.</p>
          <AddTeamForm />
        </>
      )}
      <div className="mark-grid">
        {teams.map((t) => {
          const on = !!qMarks[t.id];
          return (
            <button
              key={t.id}
              className={`mark ${on ? 'on' : ''}`}
              aria-pressed={on}
              onClick={() => dispatch(actions.setMark({ questionId: scoringQuestion.id, teamId: t.id, correct: !on }))}
            >
              <span className="mark-check">{on ? '✓' : ''}</span>
              <span className="mark-name">{t.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TeamRow({ id, name, total, first, last }: { id: string; name: string; total: number; first: boolean; last: boolean }) {
  const { actions } = useSession();
  const dispatch = useAppDispatch();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft != null && draft.trim() && draft.trim() !== name) dispatch(actions.renameTeam({ id, name: draft.trim() }));
    setDraft(null);
  };
  return (
    <li className="team-row">
      <input
        value={draft ?? name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        maxLength={60}
        aria-label="Название команды"
      />
      <span className="team-total" title="Верных ответов">
        {total}
      </span>
      <button className="btn icon" disabled={first} onClick={() => dispatch(actions.moveTeam({ id, delta: -1 }))} title="Выше">
        ↑
      </button>
      <button className="btn icon" disabled={last} onClick={() => dispatch(actions.moveTeam({ id, delta: 1 }))} title="Ниже">
        ↓
      </button>
      <button
        className="btn icon danger"
        title="Удалить"
        onClick={() => confirm(`Удалить команду «${name}» вместе с её очками?`) && dispatch(actions.removeTeam(id))}
      >
        ✕
      </button>
    </li>
  );
}

export function TeamsPanel() {
  const { quiz } = useSession();
  const teams = useGame((s) => s.teams);
  const marks = useGame((s) => s.marks);
  const settings = useGame((s) => s.settings);
  const totals = useMemo(() => {
    const m = new Map<string, number>();
    computeScores(quiz, { teams, marks, settings }).forEach((s) => m.set(s.team.id, s.total));
    return m;
  }, [quiz, teams, marks, settings]);

  return (
    <div>
      <AddTeamForm />
      {teams.length === 0 ? (
        <p className="muted">Команд пока нет.</p>
      ) : (
        <ul className="team-list">
          {teams.map((t, i) => (
            <TeamRow key={t.id} id={t.id} name={t.name} total={totals.get(t.id) ?? 0} first={i === 0} last={i === teams.length - 1} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Полная таблица: команды × вопросы — для исправлений задним числом. */
export function MatrixPanel() {
  const { quiz, actions } = useSession();
  const dispatch = useAppDispatch();
  const teams = useGame((s) => s.teams);
  const marks = useGame((s) => s.marks);
  const settings = useGame((s) => s.settings);
  const { scoringIndex } = useStep();
  const scores = useMemo(() => computeScores(quiz, { teams, marks, settings }), [quiz, teams, marks, settings]);
  const totals = new Map(scores.map((s) => [s.team.id, s]));
  const breakEvery = settings.breakEvery;

  if (teams.length === 0) return <p className="muted">Сначала добавьте команды.</p>;

  return (
    <div className="matrix-wrap">
      <table className="matrix">
        <thead>
          <tr>
            <th className="sticky">Команда</th>
            {quiz.questions.map((q, i) => (
              <th
                key={q.id}
                className={`${i === scoringIndex ? 'current' : ''} ${breakEvery > 0 && i > 0 && i % breakEvery === 0 ? 'round-start' : ''}`}
                title={q.answer.text}
              >
                {i + 1}
              </th>
            ))}
            <th>Σ</th>
            <th>Место</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => (
            <tr key={t.id}>
              <th className="sticky">{t.name}</th>
              {quiz.questions.map((q, i) => {
                const on = !!marks[q.id]?.[t.id];
                return (
                  <td
                    key={q.id}
                    className={`${on ? 'on' : ''} ${i === scoringIndex ? 'current' : ''} ${breakEvery > 0 && i > 0 && i % breakEvery === 0 ? 'round-start' : ''}`}
                  >
                    <button
                      aria-label={`${t.name}, вопрос ${i + 1}`}
                      aria-pressed={on}
                      onClick={() => dispatch(actions.setMark({ questionId: q.id, teamId: t.id, correct: !on }))}
                    >
                      {on ? '✓' : ''}
                    </button>
                  </td>
                );
              })}
              <td className="total">{totals.get(t.id)?.total ?? 0}</td>
              <td className="total">{totals.get(t.id)?.place ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SettingsPanel() {
  const { quiz, actions } = useSession();
  const dispatch = useAppDispatch();
  const settings = useGame((s) => s.settings);
  const [timerDraft, setTimerDraft] = useState<string | null>(null);
  const [breakDraft, setBreakDraft] = useState<string | null>(null);

  const commitTimer = () => {
    const v = Math.round(Number(timerDraft));
    if (timerDraft != null && Number.isFinite(v) && v >= 5 && v <= 3600) dispatch(actions.updateSettings({ timerSeconds: v }));
    setTimerDraft(null);
  };
  const commitBreak = () => {
    const v = Math.round(Number(breakDraft));
    if (breakDraft != null && Number.isFinite(v) && v >= 0) dispatch(actions.updateSettings({ breakEvery: v }));
    setBreakDraft(null);
  };
  const overridden = quiz.questions.filter((q) => q.timerSeconds).length;

  return (
    <div className="settings">
      <label className="setting">
        <span>Время на ответ, секунд</span>
        <div className="row">
          <input
            type="number"
            min={5}
            max={3600}
            value={timerDraft ?? settings.timerSeconds}
            onChange={(e) => setTimerDraft(e.target.value)}
            onBlur={commitTimer}
            onKeyDown={(e) => e.key === 'Enter' && commitTimer()}
          />
          {[30, 60, 90, 120].map((v) => (
            <button key={v} className={`btn ${settings.timerSeconds === v ? 'active' : ''}`} onClick={() => dispatch(actions.updateSettings({ timerSeconds: v }))}>
              {v}
            </button>
          ))}
        </div>
        {overridden > 0 && <small className="muted">У {overridden} вопрос(ов) время задано в самом квизе.</small>}
      </label>

      <label className="setting">
        <span>Перерыв после каждых N вопросов (0 — без перерывов)</span>
        <div className="row">
          <input
            type="number"
            min={0}
            max={quiz.questions.length}
            value={breakDraft ?? settings.breakEvery}
            onChange={(e) => setBreakDraft(e.target.value)}
            onBlur={commitBreak}
            onKeyDown={(e) => e.key === 'Enter' && commitBreak()}
          />
        </div>
        <small className="muted">Также определяет деление на раунды на слайдах и в таблице счёта.</small>
      </label>

      <label className="setting check">
        <input type="checkbox" checked={settings.autoStartTimer} onChange={(e) => dispatch(actions.updateSettings({ autoStartTimer: e.target.checked }))} />
        <span>Запускать таймер автоматически при переходе к следующему вопросу</span>
      </label>

      <label className="setting check">
        <input type="checkbox" checked={settings.sound} onChange={(e) => dispatch(actions.updateSettings({ sound: e.target.checked }))} />
        <span>Звуковой сигнал на экране, когда время вышло</span>
      </label>

      <div className="setting danger-zone">
        <span>Сброс</span>
        <div className="row">
          <button className="btn" onClick={() => confirm('Обнулить все отметки верных ответов?') && dispatch(actions.resetScores())}>
            Обнулить счёт
          </button>
          <button
            className="btn danger"
            onClick={() => confirm('Начать игру заново? Команды и настройки сохранятся, счёт будет обнулён.') && dispatch(actions.resetGame())}
          >
            Новая игра
          </button>
        </div>
      </div>
    </div>
  );
}
