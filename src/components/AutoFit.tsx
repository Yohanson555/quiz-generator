import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

/**
 * Блок, который подбирает размер шрифта так, чтобы содержимое поместилось по высоте.
 * Внутри используйте em-единицы — они масштабируются вместе с базовым размером.
 */
export function AutoFit({
  max,
  min = 14,
  children,
  className = '',
  style,
  deps = [],
}: {
  max: number;
  min?: number;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  deps?: unknown[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const fit = () => {
      const b = box.current;
      const i = inner.current;
      if (!b || !i) return;
      let lo = min;
      let hi = max;
      i.style.fontSize = `${hi}px`;
      if (i.scrollHeight <= b.clientHeight && i.scrollWidth <= b.clientWidth) return;
      while (hi - lo > 0.5) {
        const mid = (lo + hi) / 2;
        i.style.fontSize = `${mid}px`;
        if (i.scrollHeight <= b.clientHeight && i.scrollWidth <= b.clientWidth) lo = mid;
        else hi = mid;
      }
      i.style.fontSize = `${lo}px`;
    };
    fit();
    void document.fonts?.ready.then(fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [max, min, ...deps]);

  return (
    <div ref={box} className={`autofit ${className}`} style={style}>
      <div ref={inner} className="autofit-inner">
        {children}
      </div>
    </div>
  );
}
