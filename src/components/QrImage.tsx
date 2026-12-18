import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function QrImage({ text, size = 260, className = 'qr', alt = 'QR-код для подключения' }: { text: string; size?: number; className?: string; alt?: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: size, color: { dark: '#102938', light: '#ffffff' } }).then(setSrc, () => setSrc(undefined));
  }, [text, size]);
  return src ? <img className={className} src={src} alt={alt} draggable={false} /> : <div className={`${className} placeholder`} />;
}

/** Ссылка, по которой телефон капитана подключается к игре */
export const playUrl = (room: string) => `${location.origin}${location.pathname}#/play?room=${room}`;
