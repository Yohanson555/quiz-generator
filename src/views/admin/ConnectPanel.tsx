import { useEffect, useState, useSyncExternalStore } from 'react';
import QRCode from 'qrcode';
import { useSession } from '../../session';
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

function QrImage({ text }: { text: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 260, color: { dark: '#102938', light: '#ffffff' } }).then(setSrc, () => setSrc(undefined));
  }, [text]);
  return src ? <img className="qr" src={src} alt="QR-код для подключения" /> : <div className="qr placeholder" />;
}

const STATUS_TEXT: Record<HostStatus['state'], string> = {
  off: 'выключено',
  connecting: 'подключение к серверу сопряжения…',
  ready: 'готово к подключению',
  error: 'ошибка',
};

export function ConnectPanel() {
  const { quiz, mode, room: remoteRoom, remote } = useSession();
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
        <a className="btn" href="#/">
          Отключиться
        </a>
      </div>
    );
  }

  const base = `${location.origin}${location.pathname}`;
  const remoteUrl = room ? `${base}#/admin?room=${room}` : '';
  const screenUrl = room ? `${base}#/screen?room=${room}` : '';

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
        <h3>Пульт на планшете или телефоне</h3>
        <p className="muted">
          Устройства соединяются напрямую (WebRTC). Для «знакомства» нужен интернет — используется бесплатный публичный сервер PeerJS; своя база или
          сервер не нужны. Пока эта игра открыта в любом окне на этом компьютере, пульт работает.
        </p>
        {!room ? (
          <button className="btn primary" onClick={() => rooms.set(generateRoomCode())}>
            Включить подключение пульта
          </button>
        ) : (
          <>
            <div className="pairing">
              <QrImage text={remoteUrl} />
              <div className="pairing-info">
                <div>
                  Код: <code className="room-code">{room}</code>
                </div>
                <div>
                  Статус: <b className={`status-${status?.state ?? 'connecting'}`}>{STATUS_TEXT[status?.state ?? 'connecting']}</b>
                  {status?.error && <span className="muted"> — {status.error}</span>}
                </div>
                <div>Подключено устройств: {status?.peers ?? 0}</div>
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
            {isLocalHost() && (
              <p className="warn">
                Приложение открыто по адресу localhost — планшет по такой ссылке его не найдёт. Откройте игру по сетевому адресу (например,
                http://192.168.x.x:5173) или с хостинга.
              </p>
            )}
            <div className="row">
              <button className="btn" onClick={() => confirm('Сменить код? Подключённые пульты будут отключены.') && rooms.set(generateRoomCode())}>
                Сменить код
              </button>
              <button className="btn danger" onClick={() => rooms.set(null)}>
                Выключить
              </button>
            </div>
            <p className="muted small">
              Не показывайте QR-код на общем экране: любой, кто его отсканирует, сможет управлять игрой. Если код «утёк» — нажмите «Сменить код».
            </p>
          </>
        )}
      </section>
    </div>
  );
}
