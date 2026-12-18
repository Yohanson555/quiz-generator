import { useEffect, useState } from 'react';
import { applyTheme, loadQuiz, preloadImages } from './quiz/loadQuiz';
import type { Quiz } from './quiz/types';
import { GameSession } from './session';
import { normalizeRoomCode } from './sync/room';
import { PlayerView } from './views/PlayerView';
import { AdminView } from './views/AdminView';
import { Launcher } from './views/Launcher';
import { ScreenView } from './views/ScreenView';

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  const params = new URLSearchParams(query);
  const room = params.get('room');
  const key = params.get('key');
  return { path, room: room ? normalizeRoomCode(room) : undefined, key: key ? normalizeRoomCode(key) : undefined };
}

function useRoute() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function App() {
  const [quiz, setQuiz] = useState<Quiz>();
  const [error, setError] = useState<string>();
  const route = useRoute();

  useEffect(() => {
    loadQuiz()
      .then((q) => {
        applyTheme(q);
        preloadImages(q);
        setQuiz(q);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error)
    return (
      <div className="fatal">
        <h1>Не удалось загрузить квиз</h1>
        <p>{error}</p>
        <p className="muted">Откройте приложение через веб-сервер (не как файл): npm run dev или npm run preview.</p>
      </div>
    );
  if (!quiz) return <div className="loading"><div className="spinner" /></div>;

  if (route.path === 'play') return <PlayerView key={route.room ?? ''} quiz={quiz} room={route.room} />;
  if (route.path === 'screen' || route.path === 'admin') {
    return (
      // key: при смене комнаты/режима создаём новую сессию
      <GameSession key={`${route.path}:${route.room ?? ''}:${route.key ?? ''}`} quiz={quiz} room={route.room} accessKey={route.key}>
        {route.path === 'screen' ? <ScreenView /> : <AdminView />}
      </GameSession>
    );
  }
  return <Launcher quiz={quiz} />;
}
