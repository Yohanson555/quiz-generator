// Телефон капитана команды: регистрация команды и сдача ответов.
// Сессия переживает перезагрузку: токен устройства и неотправленный ответ хранятся в localStorage,
// а связь с ведущим восстанавливается автоматически.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Quiz } from '../quiz/types';
import { ANSWER_MAX, TEAM_NAME_MAX, timerExpired, timerRemaining } from '../store/gameSlice';
import { connectPlayer, type PlayerErrorCode, type PlayerView as View, type RemoteStatus } from '../sync/peer';
import { generateRoomCode, normalizeRoomCode } from '../sync/room';
import { formatTime, useWakeLock } from '../hooks';

const tokenKey = (quizId: string) => `quizgen:${quizId}:player-token`;
const outboxKey = (quizId: string) => `quizgen:${quizId}:player-outbox`;

/** Последний ответ, который капитан хочет сдать. pending — ведущий ещё не подтвердил приём. */
type Outbox = { questionId: string; text: string; pending: boolean };

function loadToken(quizId: string) {
  let t = localStorage.getItem(tokenKey(quizId));
  if (!t) {
    t = generateRoomCode(20);
    localStorage.setItem(tokenKey(quizId), t);
  }
  return t;
}

function loadOutbox(quizId: string): Outbox | null {
  try {
    const o = JSON.parse(localStorage.getItem(outboxKey(quizId)) ?? 'null') as Outbox | null;
    return o && typeof o.questionId === 'string' && typeof o.text === 'string' ? o : null;
  } catch {
    return null;
  }
}

const ERRORS: Record<PlayerErrorCode, string> = {
  closed: 'Приём ответов на этот вопрос закрыт.',
  'join-closed': 'Регистрация команд сейчас закрыта — попросите ведущего открыть её.',
  'name-taken': 'Команда с таким названием уже играет с другого телефона. Выберите другое название.',
  'name-empty': 'Введите название команды.',
  'no-team': 'Команда не найдена — зарегистрируйтесь заново.',
  'too-many': 'Достигнуто максимальное число команд.',
};

/** Часы ведущего: поправка обновляется с каждым пакетом */
function useHostNow(offset: number, fast: boolean) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    const id = setInterval(() => setNow(Date.now() + offset), fast ? 250 : 1000);
    return () => clearInterval(id);
  }, [offset, fast]);
  return now;
}

function RoomPrompt() {
  const [code, setCode] = useState('');
  const room = normalizeRoomCode(code);
  return (
    <form className="player-card" onSubmit={(e) => (e.preventDefault(), room.length >= 4 && (location.hash = `#/play?room=${room}`))}>
      <h2>Подключение команды</h2>
      <p className="muted">Отсканируйте QR-код с экрана или введите код игры.</p>
      <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="код игры" autoCapitalize="none" autoComplete="off" spellCheck={false} />
      <button className="btn primary big" disabled={room.length < 4}>
        Подключиться
      </button>
    </form>
  );
}

export function PlayerView({ quiz, room }: { quiz: Quiz; room?: string }) {
  const token = useMemo(() => loadToken(quiz.id), [quiz.id]);
  const [view, setView] = useState<View | null>(null);
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<{ s: RemoteStatus; detail?: string }>({ s: 'connecting' });
  const [error, setError] = useState<string | null>(null);
  const [outbox, setOutboxState] = useState<Outbox | null>(() => loadOutbox(quiz.id));
  const [joining, setJoining] = useState(false);
  const clientRef = useRef<ReturnType<typeof connectPlayer> | null>(null);
  const outboxRef = useRef(outbox);
  const lastSendRef = useRef(0);

  useWakeLock(!!room);

  const setOutbox = (o: Outbox | null) => {
    outboxRef.current = o;
    setOutboxState(o);
    if (o) localStorage.setItem(outboxKey(quiz.id), JSON.stringify(o));
    else localStorage.removeItem(outboxKey(quiz.id));
  };

  useEffect(() => {
    if (!room) return;
    const client = connectPlayer(quiz.id, room, token, {
      onView: (v, hostNow) => {
        setOffset(hostNow - Date.now());
        setView(v);
        if (v.team) setJoining(false);
        // Сверяем неподтверждённый ответ с тем, что принял ведущий
        const o = outboxRef.current;
        if (o?.pending) {
          if (v.answer?.questionId === o.questionId && v.answer.text === o.text.trim()) setOutbox({ ...o, pending: false });
          else {
            const open = v.team && v.step.kind === 'question' && v.step.questionId === o.questionId && v.reveal === 'question' && !timerExpired(v.timer, hostNow);
            // Ответ мог потеряться при обрыве связи — отправляем ещё раз
            if (open && Date.now() - lastSendRef.current > 2000) {
              lastSendRef.current = Date.now();
              client.answer(o.questionId, o.text);
            } else if (!open) setOutbox({ ...o, pending: false });
          }
        }
      },
      onError: (code) => {
        setJoining(false);
        if (code === 'closed' && outboxRef.current?.pending) setOutbox({ ...outboxRef.current, pending: false });
        setError(ERRORS[code]);
      },
      onStatus: (s, detail) => setStatus({ s, detail }),
    });
    clientRef.current = client;
    return () => client.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz.id, room, token]);

  const running = view?.timer.status === 'running';
  const now = useHostNow(offset, !!running);

  if (!room)
    return (
      <div className="player">
        <PlayerHeader quiz={quiz} />
        <RoomPrompt />
      </div>
    );

  const connected = status.s === 'connected';
  const statusLine = !connected && (
    <div className={`player-status ${status.s === 'denied' || status.s === 'error' ? 'bad' : ''}`}>
      {status.s === 'reconnecting' ? 'Связь потеряна, переподключаемся…' : status.s === 'error' ? 'Нет связи с ведущим' : 'Подключение…'}
      {status.detail && status.s !== 'connecting' && <span className="muted"> {status.detail}</span>}
    </div>
  );

  if (!view)
    return (
      <div className="player">
        <PlayerHeader quiz={quiz} />
        <div className="player-card center">
          <div className="spinner" />
          <p>Подключаемся к игре…</p>
          {status.detail && <p className="muted small">{status.detail}</p>}
        </div>
      </div>
    );

  if (!view.team)
    return (
      <div className="player">
        <PlayerHeader quiz={quiz} />
        {statusLine}
        <JoinForm
          joinOpen={view.joinOpen}
          busy={joining}
          error={error}
          onJoin={(name) => {
            setError(null);
            setJoining(true);
            clientRef.current?.join(name);
          }}
        />
      </div>
    );

  const step = view.step;
  const question = step.kind === 'question' ? quiz.questions.find((q) => q.id === step.questionId) : undefined;
  const expired = timerExpired(view.timer, now);
  const open = step.kind === 'question' && view.reveal === 'question' && !expired;
  const mine = outbox && outbox.questionId === step.questionId ? outbox : null;

  return (
    <div className="player">
      <PlayerHeader quiz={quiz} team={view.team.name} score={view.score} online={connected} />
      {statusLine}

      {step.kind === 'welcome' && (
        <div className="player-card center">
          <div className="player-big">✓</div>
          <h2>Команда «{view.team.name}» зарегистрирована</h2>
          <p className="muted">Ждём начала игры. Вопросы — на большом экране, ответы сдавайте здесь.</p>
        </div>
      )}

      {step.kind === 'break' && (
        <div className="player-card center">
          <h2>Перерыв</h2>
          <p>
            Верных ответов: <b>{view.score}</b>
          </p>
        </div>
      )}

      {step.kind === 'closing' && (
        <div className="player-card center">
          <h2>Игра окончена</h2>
          <p>
            Верных ответов: <b>{view.score}</b>
          </p>
          <p className="muted">Спасибо за игру!</p>
        </div>
      )}

      {step.kind === 'question' && (
        <div className="player-card">
          <div className="player-q-head">
            <span className="player-q-num">Вопрос {step.number}</span>
            {view.rounds > 1 && <span className="muted">Раунд {step.round} из {view.rounds}</span>}
            {view.reveal === 'question' && (view.timer.status !== 'idle' || expired) && (
              <span className={`player-timer ${expired ? 'over' : ''} ${view.timer.status === 'paused' ? 'paused' : ''}`}>
                {formatTime(Math.ceil(timerRemaining(view.timer, now) / 1000))}
              </span>
            )}
          </div>

          {open ? (
            <AnswerForm
              key={step.questionId}
              initial={mine?.text ?? view.answer?.text ?? ''}
              accepted={view.answer?.text ?? null}
              pending={!!mine?.pending}
              disabled={!connected}
              onSubmit={(text) => {
                setError(null);
                setOutbox({ questionId: step.questionId!, text, pending: true });
                lastSendRef.current = Date.now();
                clientRef.current?.answer(step.questionId!, text);
              }}
            />
          ) : (
            <div className="player-closed">
              <div className="player-closed-title">{view.reveal === 'answer' ? 'Правильный ответ' : 'Время вышло'}</div>
              {view.reveal === 'answer' && question && <div className="player-correct-answer">{question.answer.text}</div>}
              <div className="player-mine">
                {view.answer ? (
                  <>
                    Ваш ответ: <b>{view.answer.text}</b>
                    {view.correct && <span className="player-ok"> ✓ засчитан</span>}
                  </>
                ) : (
                  <span className="muted">Ответ не сдан</span>
                )}
              </div>
            </div>
          )}
          {error && <p className="player-error">{error}</p>}
        </div>
      )}

      <button
        className="player-leave"
        onClick={() => {
          if (!confirm('Выйти из команды на этом телефоне? Команда и её очки останутся у ведущего, но этот телефон больше не сможет сдавать за неё ответы.')) return;
          localStorage.removeItem(tokenKey(quiz.id));
          localStorage.removeItem(outboxKey(quiz.id));
          location.reload();
        }}
      >
        Выйти из команды
      </button>
    </div>
  );
}

function PlayerHeader({ quiz, team, score, online }: { quiz: Quiz; team?: string; score?: number; online?: boolean }) {
  return (
    <header className="player-header">
      <div className="launcher-logo small">{quiz.theme.logo.text}</div>
      <div className="player-header-text">
        <b>{team ?? quiz.title}</b>
        {team && <span className="muted small">{quiz.title}</span>}
      </div>
      {score != null && (
        <div className="player-score" title="Верных ответов">
          {score}
        </div>
      )}
      {online != null && <span className={`dot ${online ? 'on' : ''}`} title={online ? 'На связи' : 'Нет связи'} />}
    </header>
  );
}

function JoinForm({ joinOpen, busy, error, onJoin }: { joinOpen: boolean; busy: boolean; error: string | null; onJoin: (name: string) => void }) {
  const [name, setName] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && !busy) onJoin(name.trim());
  };
  return (
    <form className="player-card" onSubmit={submit}>
      <h2>Регистрация команды</h2>
      {!joinOpen && <p className="warn">Регистрация пока закрыта. Можно ввести название — отправите, когда ведущий её откроет.</p>}
      <label className="player-label" htmlFor="team-name">
        Название команды
      </label>
      <input id="team-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={TEAM_NAME_MAX} autoComplete="off" placeholder="Например, «Совы»" />
      <button className="btn primary big" disabled={!name.trim() || busy || !joinOpen}>
        {busy ? 'Регистрируем…' : 'Зарегистрироваться'}
      </button>
      {error && <p className="player-error">{error}</p>}
      <p className="muted small">Регистрироваться должен один человек от команды — капитан.</p>
    </form>
  );
}

function AnswerForm({
  initial,
  accepted,
  pending,
  disabled,
  onSubmit,
}: {
  initial: string;
  accepted: string | null;
  pending: boolean;
  disabled: boolean;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  const trimmed = text.trim();
  const same = accepted != null && trimmed === accepted;
  return (
    <form
      className="player-answer"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed && !same) onSubmit(trimmed);
      }}
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={ANSWER_MAX}
        rows={3}
        placeholder="Ваш ответ"
        enterKeyHint="send"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            (e.currentTarget.form as HTMLFormElement).requestSubmit();
          }
        }}
      />
      <button className="btn primary big" disabled={!trimmed || same || pending || disabled}>
        {pending ? 'Отправляем…' : accepted ? 'Изменить ответ' : 'Сдать ответ'}
      </button>
      <div className="player-accepted">
        {accepted ? (
          <>
            <span className="player-ok">✓ Принят:</span> {accepted}
          </>
        ) : (
          <span className="muted">Можно менять ответ, пока не вышло время — засчитывается последний.</span>
        )}
      </div>
    </form>
  );
}
