import { useEffect, useRef, useState } from 'react';
import { clock } from '../sync/clock';
import { timerExpired, timerRemaining, type TimerState } from '../store/gameSlice';
import { useGame } from '../session';

/** Интервал обновляет экран; время читается заново при каждой перерисовке. */
export function useNow(intervalMs = 250) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const id = setInterval(() => refresh((tick) => tick + 1), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return clock.now();
}

export interface TimerView {
  timer: TimerState;
  remainingMs: number;
  seconds: number;
  expired: boolean;
  progress: number; // 0..1 — прошедшая доля
}

export function useTimerView(): TimerView {
  const timer = useGame((s) => s.timer);
  const now = useNow(timer.status === 'running' ? 200 : 1000);
  const remainingMs = timerRemaining(timer, now);
  return {
    timer,
    remainingMs,
    seconds: Math.ceil(remainingMs / 1000),
    expired: timerExpired(timer, now),
    progress: timer.durationMs > 0 ? 1 - remainingMs / timer.durationMs : 0,
  };
}

export const formatTime = (seconds: number) => {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Не давать устройству засыпать во время игры. */
export function useWakeLock(enabled = true) {
  useEffect(() => {
    if (!enabled || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        if (document.visibilityState === 'visible' && !cancelled) lock = await navigator.wakeLock.request('screen');
      } catch {
        /* не критично */
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => {});
    };
  }, [enabled]);
}

/** Горячие клавиши (не срабатывают при вводе текста). */
export function useHotkeys(map: Record<string, () => void>) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const codeKey = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : undefined; // раскладка не важна
      const fn = ref.current[key] ?? (codeKey ? ref.current[codeKey] : undefined);
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Короткий звуковой сигнал (Web Audio, без файлов). */
export function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const tone = (freq: number, start: number, dur: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + start);
      o.stop(ctx.currentTime + start + dur + 0.05);
    };
    tone(880, 0, 0.25);
    tone(660, 0.3, 0.25);
    tone(440, 0.6, 0.6);
    setTimeout(() => void ctx.close(), 1600);
  } catch {
    /* звук не обязателен */
  }
}
