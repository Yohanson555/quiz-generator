import { formatTime, useTimerView } from '../../hooks';
import { useAppDispatch, useGame, useRoomCode, useSession, useStep } from '../../session';
import type { Step } from '../../quiz/sequence';

const pad2 = (n: number) => String(n).padStart(2, '0');

export function stepLabel(step: Step, rounds: number) {
  switch (step.kind) {
    case 'welcome':
      return 'Приветствие';
    case 'closing':
      return 'Финал';
    case 'break':
      return `Перерыв (после раунда ${step.round})`;
    case 'question':
      return `Вопрос ${pad2(step.qIndex + 1)}${rounds > 1 ? ` · раунд ${step.round}` : ''}`;
  }
}

function nextLabel(step: Step | undefined) {
  if (!step) return 'Дальше';
  if (step.kind === 'question') return `Следующий вопрос (${step.qIndex + 1})`;
  if (step.kind === 'break') return 'Перерыв';
  if (step.kind === 'closing') return 'Финальный слайд';
  return 'Дальше';
}

function prevLabel(step: Step | undefined) {
  if (!step) return 'Назад';
  if (step.kind === 'question') return `Предыдущий вопрос (${step.qIndex + 1})`;
  if (step.kind === 'break') return 'К перерыву';
  if (step.kind === 'welcome') return 'К приветствию';
  return 'Назад';
}

/** Навигация, ответ, счёт. */
export function NavControls() {
  const { actions } = useSession();
  const dispatch = useAppDispatch();
  const { steps, index, step, rounds, isFirst, isLast } = useStep();
  const reveal = useGame((s) => s.reveal);
  const scoreboard = useGame((s) => s.scoreboard);
  const joinScreen = useGame((s) => s.joinScreen);
  const room = useRoomCode();
  const isQuestion = step.kind === 'question';

  return (
    <div className="card controls">
      <div className="nav-row">
        <button className="btn big" disabled={isFirst} onClick={() => dispatch(actions.prev())} title="← / PageUp">
          ◀ {prevLabel(steps[index - 1])}
        </button>
        {isQuestion && reveal === 'question' && (
          <button className="btn big accent nav-toggle" onClick={() => dispatch(actions.showAnswer())} title="A">
            Показать ответ
          </button>
        )}
        {isQuestion && reveal === 'answer' && (
          <button className="btn big nav-toggle" onClick={() => dispatch(actions.showQuestion())} title="A">
            Вернуться к вопросу
          </button>
        )}
        <button className="btn big primary" disabled={isLast} onClick={() => dispatch(actions.next())} title="→ / PageDown">
          {step.kind === 'welcome' ? 'Начать: вопрос 1' : nextLabel(steps[index + 1])} ▶
        </button>
      </div>
      <div className="nav-row secondary">
        <button className={`btn ${scoreboard ? 'active' : ''}`} onClick={() => dispatch(actions.toggleScoreboard())} title="S">
          {scoreboard ? 'Скрыть счёт' : 'Показать счёт'}
        </button>
        {room && (
          <button className={`btn ${joinScreen ? 'active' : ''}`} onClick={() => dispatch(actions.setJoinScreen(!joinScreen))} title="QR-код для капитанов">
            {joinScreen ? 'Убрать QR' : 'QR для капитанов'}
          </button>
        )}
        <label className="jump">
          <span>Перейти:</span>
          <select value={step.id} onChange={(e) => dispatch(actions.goTo(e.target.value))}>
            {steps.map((s) => (
              <option key={s.id} value={s.id}>
                {stepLabel(s, rounds)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

export function TimerControls() {
  const { actions } = useSession();
  const dispatch = useAppDispatch();
  const { step } = useStep();
  const reveal = useGame((s) => s.reveal);
  const { timer, seconds, expired, progress } = useTimerView();
  const active = step.kind === 'question' && reveal === 'question';

  const status = expired
    ? 'Время вышло — на экране «Время вышло»'
    : timer.status === 'running'
      ? 'Идёт отсчёт'
      : timer.status === 'paused'
        ? 'Пауза'
        : active
          ? 'Таймер не запущен'
          : 'Таймер доступен на слайде вопроса';

  return (
    <div className={`card timer-card ${expired ? 'expired' : ''} ${timer.status === 'running' && seconds <= 10 && !expired ? 'urgent' : ''}`}>
      <div className="timer-display">
        <div className="timer-digits">{formatTime(seconds)}</div>
        <div className="timer-status">{status}</div>
        <div className="timer-bar">
          <div style={{ width: `${timer.status === 'idle' ? 0 : Math.min(100, progress * 100)}%` }} />
        </div>
      </div>
      <div className="timer-buttons">
        <button className="btn primary" disabled={!active} onClick={() => dispatch(actions.timerToggle())} title="T">
          {timer.status === 'running' && !expired ? '⏸ Пауза' : timer.status === 'paused' ? '▶ Продолжить' : expired ? '↻ Заново' : '▶ Старт'}
        </button>
        <button className="btn" disabled={!active} onClick={() => dispatch(actions.timerReset())}>
          Сброс
        </button>
        <button className="btn" disabled={!active} onClick={() => dispatch(actions.timerAdd(-10))}>
          −10 с
        </button>
        <button className="btn" disabled={!active} onClick={() => dispatch(actions.timerAdd(10))}>
          +10 с
        </button>
      </div>
    </div>
  );
}

/** Карточка ведущего: правильный ответ и заметки — игрокам не показываются. */
export function PresenterCard() {
  const { quiz } = useSession();
  const { step, question, steps, index } = useStep();

  if (!question) {
    const upcoming = steps.slice(index + 1).find((s) => s.kind === 'question');
    const q = upcoming?.kind === 'question' ? quiz.questions[upcoming.qIndex] : undefined;
    return (
      <div className="card presenter">
        <div className="presenter-kind">{step.kind === 'welcome' ? 'Приветствие' : step.kind === 'break' ? 'Перерыв' : 'Финал'}</div>
        {q && upcoming?.kind === 'question' ? (
          <>
            <div className="presenter-label">Далее — вопрос {upcoming.qIndex + 1}</div>
            <div className="presenter-text">{q.question.text}</div>
          </>
        ) : (
          <div className="presenter-text muted">Игра завершена. Покажите итоговый счёт кнопкой «Показать счёт».</div>
        )}
      </div>
    );
  }

  const { answer } = question;
  return (
    <div className="card presenter">
      <div className="presenter-label">Ответ</div>
      <div className="presenter-answer">{answer.text}</div>
      {answer.acceptedAlternatives?.length ? (
        <div className="presenter-row">
          <b>Засчитывать также:</b> {answer.acceptedAlternatives.join('; ')}
        </div>
      ) : null}
      {answer.acceptanceRule && (
        <div className="presenter-row">
          <b>Правило зачёта:</b> {answer.acceptanceRule}
        </div>
      )}
      {answer.explanation && <div className="presenter-row muted">{answer.explanation}</div>}
      {question.presenterNotes && (
        <details className="presenter-notes">
          <summary>Заметки ведущего</summary>
          <div>{question.presenterNotes}</div>
        </details>
      )}
    </div>
  );
}
