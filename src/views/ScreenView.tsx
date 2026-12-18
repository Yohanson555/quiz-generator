import { useEffect, useRef, useState } from 'react';
import { SlideView } from '../components/SlideView';
import { beep, useTimerView, useWakeLock } from '../hooks';
import { useAppDispatch, useGame, useSession } from '../session';
import { useGameHotkeys } from './useGameHotkeys';

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

/** Экран для игроков (проектор / ТВ). */
export function ScreenView() {
  const { mode, remote, actions } = useSession();
  const sound = useGame((s) => s.settings.sound);
  const { expired } = useTimerView();
  const [hint, setHint] = useState(true);
  const [idle, setIdle] = useState(false);
  const wasExpired = useRef(expired);

  useWakeLock();
  const dispatch = useAppDispatch();
  useGameHotkeys({ f: toggleFullscreen, ' ': () => dispatch(actions.next()) });

  // Звуковой сигнал в момент окончания времени
  useEffect(() => {
    if (expired && !wasExpired.current && sound) beep();
    wasExpired.current = expired;
  }, [expired, sound]);

  useEffect(() => {
    const t = setTimeout(() => setHint(false), 6000);
    return () => clearTimeout(t);
  }, []);

  // Прячем курсор, если мышь не двигается
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const move = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 2500);
    };
    move();
    window.addEventListener('mousemove', move);
    return () => {
      clearTimeout(t);
      window.removeEventListener('mousemove', move);
    };
  }, []);

  const offline = mode === 'remote' && remote?.status !== 'connected';

  return (
    <div className={`screen-view ${idle ? 'cursor-hidden' : ''}`} onDoubleClick={toggleFullscreen}>
      <SlideView className="screen-stage" />
      {hint && (
        <div className="screen-hint">
          <b>F</b> — полный экран · <b>→</b> далее · <b>←</b> назад · <b>A</b> — ответ · <b>S</b> — счёт · <b>T</b> — таймер
        </div>
      )}
      {offline && (
        <div className="screen-offline">{remote?.synced ? 'Нет связи с ведущим устройством — переподключение…' : 'Подключение к игре…'}</div>
      )}
    </div>
  );
}
