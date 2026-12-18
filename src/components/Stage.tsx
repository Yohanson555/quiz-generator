import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export const CANVAS_W = 1280;
export const CANVAS_H = 720;

/** Канва 1280×720, вписанная в родителя с сохранением пропорций 16:9. */
export function Stage({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current!;
    const update = () => setScale(Math.min(el.clientWidth / CANVAS_W, el.clientHeight / CANVAS_H));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} className={`stage ${className}`}>
      <div className="stage-canvas" style={{ transform: `translate(-50%, -50%) scale(${scale})`, opacity: scale ? 1 : 0 }}>
        {children}
      </div>
    </div>
  );
}
