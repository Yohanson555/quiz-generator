import type { Quiz } from '../../quiz/types';
import { playUrl, QrImage } from '../QrImage';

/** Небольшой QR-код в углу заставки и перерыва — пока открыта регистрация команд. */
export function JoinBadge({ room }: { room: string }) {
  return (
    <div className="join-badge" style={{ right: 40, bottom: 40 }}>
      <QrImage text={playUrl(room)} size={360} className="join-badge-qr" />
      <div className="join-badge-text">
        <b>Капитаны,</b>
        <br />
        подключайтесь
        <br />
        <span>код: {room}</span>
      </div>
    </div>
  );
}

/** Полноэкранный слайд с инструкцией для капитанов. */
export function JoinSlide({ quiz, room }: { quiz: Quiz; room: string }) {
  const url = playUrl(room);
  return (
    <div className="slide slide-dark">
      <div className="logo" style={{ left: 68, top: 64 }}>
        {quiz.theme.logo.src ? <img src={quiz.theme.logo.src} alt="" /> : quiz.theme.logo.text}
      </div>
      <div className="join-title" style={{ left: 68, top: 160, width: 640 }}>
        Капитаны команд, подключайтесь!
      </div>
      <ol className="join-steps" style={{ left: 68, top: 340, width: 640 }}>
        <li>Отсканируйте QR-код телефоном</li>
        <li>Введите название команды</li>
        <li>Сдавайте ответы с телефона</li>
      </ol>
      <div className="join-code" style={{ left: 68, top: 590, width: 640 }}>
        или откройте ссылку и введите код <b>{room}</b>
        <div className="join-url">{url.replace(/^https?:\/\//, '').replace(/#.*$/, '')}</div>
      </div>
      <div className="join-qr-wrap" style={{ left: 760, top: 150, width: 440, height: 440 }}>
        <QrImage text={url} size={640} className="join-qr" />
      </div>
    </div>
  );
}
