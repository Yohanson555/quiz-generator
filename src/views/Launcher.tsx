import { useState } from 'react';
import type { Quiz } from '../quiz/types';
import { parseAccessCode } from '../sync/room';

export function Launcher({ quiz }: { quiz: Quiz }) {
  const [code, setCode] = useState('');
  const { room, key } = parseAccessCode(code);
  const okRoom = room.length >= 4;
  const okAdmin = okRoom && !!key;

  return (
    <div className="launcher">
      <div className="launcher-head">
        <div className="launcher-logo">{quiz.theme.logo.text}</div>
        <div>
          <h1>{quiz.title}</h1>
          <p>{quiz.questions.length} вопросов</p>
        </div>
      </div>

      <div className="launcher-cards">
        <a className="launcher-card" href="#/screen">
          <span className="launcher-icon">🖥️</span>
          <b>Экран для игроков</b>
          <span>Откройте на проекторе или ТВ. Нажмите F для полного экрана.</span>
        </a>
        <a className="launcher-card" href="#/admin">
          <span className="launcher-icon">🎛️</span>
          <b>Панель ведущего</b>
          <span>Управление игрой, таймер, команды и счёт. Отсюда же можно открыть экран для проектора.</span>
        </a>
      </div>

      <form className="launcher-join" onSubmit={(e) => e.preventDefault()}>
        <h2>Подключиться с другого устройства</h2>
        <p>
          Капитану команды — код игры с экрана (или отсканируйте QR-код). Ведущему — код пульта вида <code>код-ключ</code> из панели ведущего,
          раздел «Подключение».
        </p>
        <div className="row">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="код, например k7m2qx"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
          <a className={`btn primary ${okRoom && !key ? '' : 'disabled'}`} href={`#/play?room=${room}`}>
            Я капитан команды
          </a>
          <a className={`btn ${okAdmin ? '' : 'disabled'}`} href={`#/admin?room=${room}&key=${key}`}>
            Пульт ведущего
          </a>
          <a className={`btn ${okAdmin ? '' : 'disabled'}`} href={`#/screen?room=${room}&key=${key}`}>
            Экран
          </a>
        </div>
      </form>
    </div>
  );
}
