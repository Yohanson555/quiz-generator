import { useState } from 'react';
import { SlideView } from '../components/SlideView';
import { useWakeLock } from '../hooks';
import { useGame, useSession, useStep } from '../session';
import { ConnectPanel, openScreenWindow } from './admin/ConnectPanel';
import { NavControls, PresenterCard, stepLabel, TimerControls } from './admin/Controls';
import { MatrixPanel, ScoringPanel, SettingsPanel, TeamsPanel } from './admin/Panels';
import { useGameHotkeys } from './useGameHotkeys';

const TABS = [
  { id: 'scoring', title: 'Ответы команд' },
  { id: 'teams', title: 'Команды' },
  { id: 'matrix', title: 'Таблица' },
  { id: 'settings', title: 'Настройки' },
  { id: 'connect', title: 'Подключение' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function ConnectionBadge() {
  const { mode, remote } = useSession();
  if (mode === 'local') return <span className="badge">Ведущее устройство</span>;
  const s = remote?.status;
  return (
    <span className={`badge ${s === 'connected' ? 'ok' : 'bad'}`}>
      Пульт · {s === 'connected' ? 'подключено' : s === 'reconnecting' ? 'переподключение…' : s === 'denied' ? 'нет доступа' : s === 'error' ? 'нет связи' : 'подключение…'}
    </span>
  );
}

export function AdminView() {
  const { quiz, mode, remote } = useSession();
  const { step, rounds } = useStep();
  const scoreboard = useGame((s) => s.scoreboard);
  const reveal = useGame((s) => s.reveal);
  const teams = useGame((s) => s.teams);
  const [tab, setTab] = useState<TabId>(() => (mode === 'local' && teams.length === 0 ? 'teams' : 'scoring'));

  useWakeLock(mode === 'remote');
  useGameHotkeys();

  const waiting = mode === 'remote' && !remote?.synced;

  return (
    <div className="admin">
      <header className="admin-header">
        <a href="#/" className="admin-title" title="На стартовую страницу">
          {quiz.title}
        </a>
        <ConnectionBadge />
        <div className="spacer" />
        {mode === 'local' && (
          <button className="btn" onClick={openScreenWindow}>
            Открыть экран ↗
          </button>
        )}
      </header>

      {waiting ? (
        <div className="admin-waiting">
          <div className="spinner" />
          <p>Подключение к ведущему устройству…</p>
          {remote?.detail && <p className="muted">{remote.detail}</p>}
          <a className="btn" href="#/">
            Отмена
          </a>
        </div>
      ) : (
        <main className="admin-main">
          <section className="admin-left">
            <div className="preview card">
              <div className="preview-label">
                На экране: <b>{scoreboard ? 'Таблица результатов' : stepLabel(step, rounds)}</b>
                {step.kind === 'question' && !scoreboard && <span className="muted"> · {reveal === 'answer' ? 'ответ' : 'вопрос'}</span>}
              </div>
              <SlideView className="preview-stage" />
            </div>
            <NavControls />
            <TimerControls />
          </section>
          <section className="admin-right">
            <PresenterCard />
            <div className="card tabs-card">
              <nav className="tabs" role="tablist">
                {TABS.map((t) => (
                  <button key={t.id} role="tab" aria-selected={tab === t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
                    {t.title}
                  </button>
                ))}
              </nav>
              <div className="tab-body">
                {tab === 'scoring' && <ScoringPanel />}
                {tab === 'teams' && <TeamsPanel />}
                {tab === 'matrix' && <MatrixPanel />}
                {tab === 'settings' && <SettingsPanel />}
                {tab === 'connect' && <ConnectPanel />}
              </div>
            </div>
            <p className="hotkeys muted small">
              Клавиши: → / ← — следующий / предыдущий · A — ответ · S — счёт · T — таймер · Esc — скрыть счёт
            </p>
          </section>
        </main>
      )}
    </div>
  );
}
