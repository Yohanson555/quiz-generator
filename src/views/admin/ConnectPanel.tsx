import { useSyncExternalStore } from 'react';
import { playUrl, QrImage } from '../../components/QrImage';
import { useAppDispatch, useGame, useSession } from '../../session';
import { generateRoomCode, hostStatusStore, roomStore, type HostStatus } from '../../sync/room';

const isLocalHost = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export function openScreenWindow() {
  const url = `${location.pathname}${location.search}#/screen`;
  const w = window.open(url, 'quiz-screen', 'popup,width=1280,height=760');
  if (!w) location.hash = '#/screen';
}

function useRoom(quizId: string) {
  const store = roomStore(quizId);
  return useSyncExternalStore(store.subscribe, store.get);
}

function useHostStatus(quizId: string): HostStatus | null {
  const store = hostStatusStore(quizId);
  const raw = useSyncExternalStore(store.subscribe, store.get);
  try {
    return raw ? (JSON.parse(raw) as HostStatus) : null;
  } catch {
    return null;
  }
}

const STATUS_TEXT: Record<HostStatus['state'], string> = {
  off: 'выключено',
  connecting: 'подключение к серверу сопряжения…',
  ready: 'готово к подключению',
  error: 'ошибка',
};

export function ConnectPanel() {
  const { quiz, mode, room: remoteRoom, remote, actions } = useSession();
  const dispatch = useAppDispatch();
  const joinOpen = useGame((s) => s.joinOpen);
  const joinScreen = useGame((s) => s.joinScreen);
  const room = useRoom(quiz.id);
  const status = useHostStatus(quiz.id);
  const rooms = roomStore(quiz.id);

  if (mode === 'remote') {
    return (
      <div className="connect">
        <p>
          Это устройство работает как <b>пульт</b>. Состояние игры хранится на компьютере ведущего.
        </p>
        <p>
          Код комнаты: <code className="room-code">{remoteRoom}</code>
        </p>
        <p>
          Статус:{' '}
          <b className={`status-${remote?.status}`}>
            {remote?.status === 'connected' ? 'подключено' : remote?.status === 'reconnecting' ? 'переподключение…' : remote?.status === 'error' ? 'нет связи' : 'подключение…'}
          </b>
          {remote?.detail && remote.status !== 'connected' && <span className="muted"> — {remote.detail}</span>}
        </p>
        <div className="connect-block">
          <h4>Телефоны капитанов</h4>
          <p>
            Код игры для капитанов: <code className="room-code">{remoteRoom}</code>
          </p>
          <label className="setting check">
            <input type="checkbox" checked={joinOpen} onChange={(e) => dispatch(actions.setJoinOpen(e.target.checked))} />
            <span>Регистрация новых команд открыта</span>
          </label>
          <button className={`btn ${joinScreen ? 'active' : ''}`} onClick={() => dispatch(actions.setJoinScreen(!joinScreen))}>
            {joinScreen ? 'Убрать QR с экрана' : 'Показать QR на экране'}
          </button>
        </div>
        <a className="btn" href="#/">
          Отключиться
        </a>
      </div>
    );
  }

  const base = `${location.origin}${location.pathname}`;
  const key = room ? rooms.adminKey() : null;
  const remoteUrl = room && key ? `${base}#/admin?room=${room}&key=${key}` : '';
  const screenUrl = room && key ? `${base}#/screen?room=${room}&key=${key}` : '';
  const state = status?.state ?? 'connecting';

  return (
    <div className="connect">
      <section>
        <h3>Экран для проектора на этом компьютере</h3>
        <p className="muted">
          Откроется отдельное окно — перетащите его на проектор / второй монитор и нажмите <b>F</b> (полный экран). Окна синхронизируются
          автоматически, без интернета.
        </p>
        <button className="btn primary" onClick={openScreenWindow}>
          Открыть экран в новом окне
        </button>
      </section>

      <section>
        <h3>Телефоны капитанов и пульт ведущего</h3>
        <p className="muted">
          Устройства соединяются через WebRTC. Для подключения используется настроенный сервер сопряжения; при наличии резервного сервера он
          подхватит новые подключения, если основной недоступен. Пока эта игра открыта в любом окне на этом компьютере, подключения работают.
        </p>
        {!room ? (
          <button className="btn primary" onClick={() => rooms.set(generateRoomCode())}>
            Включить подключение устройств
          </button>
        ) : (
          <>
            <div className="row">
              Статус: <b className={`status-${state}`}>{STATUS_TEXT[state]}</b>
              {status?.error && <span className="muted"> — {status.error}</span>}
            </div>
            {isLocalHost() && (
              <p className="warn">
                Приложение открыто по адресу localhost — другие устройства по такой ссылке его не найдут. Откройте игру по сетевому адресу (например,
                http://192.168.x.x:5173) или с хостинга.
              </p>
            )}

            <div className="connect-block">
              <h4>Телефоны капитанов</h4>
              <div className="pairing">
                <QrImage text={playUrl(room)} />
                <div className="pairing-info">
                  <div>
                    Код игры: <code className="room-code">{room}</code>
                  </div>
                  <div>Телефонов на связи: {status?.players ?? 0}</div>
                  <label className="setting check">
                    <input type="checkbox" checked={joinOpen} onChange={(e) => dispatch(actions.setJoinOpen(e.target.checked))} />
                    <span>Регистрация новых команд открыта</span>
                  </label>
                  <div className="row">
                    <button className={`btn ${joinScreen ? 'active' : ''}`} onClick={() => dispatch(actions.setJoinScreen(!joinScreen))}>
                      {joinScreen ? 'Убрать QR с экрана' : 'Показать QR на экране'}
                    </button>
                    <a href={playUrl(room)} target="_blank" rel="noreferrer">
                      ссылка
                    </a>
                  </div>
                </div>
              </div>
              <p className="muted small">
                Этот QR-код можно показывать всем: по нему открывается только страница капитана — регистрация команды и сдача ответов. Пока регистрация
                открыта, QR-код виден в углу заставки и перерывов. Уже зарегистрированные телефоны сдают ответы, даже если регистрацию закрыть.
              </p>
            </div>

            <div className="connect-block">
              <h4>Пульт ведущего на планшете или телефоне</h4>
              <div className="pairing">
                <QrImage text={remoteUrl} />
                <div className="pairing-info">
                  <div>
                    Код пульта: <code className="room-code">{room}-{key}</code>
                  </div>
                  <div>Подключено пультов и экранов: {status?.peers ?? 0}</div>
                  <div className="links">
                    <a href={remoteUrl} target="_blank" rel="noreferrer">
                      Ссылка на пульт
                    </a>
                    {' · '}
                    <a href={screenUrl} target="_blank" rel="noreferrer">
                      ссылка на экран (для Smart TV)
                    </a>
                  </div>
                </div>
              </div>
              <p className="muted small">
                Этот QR-код — <b>секретный</b>: по нему можно управлять игрой. Не показывайте его на общем экране. Если он «утёк» — нажмите «Сменить
                коды».
              </p>
            </div>

            <div className="row">
              <button
                className="btn"
                onClick={() =>
                  confirm('Сменить коды? Подключённые пульты и телефоны капитанов будут отключены; капитанам нужно будет отсканировать новый QR-код (команды и ответы сохранятся).') &&
                  rooms.set(generateRoomCode())
                }
              >
                Сменить коды
              </button>
              <button className="btn danger" onClick={() => rooms.set(null)}>
                Выключить
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
