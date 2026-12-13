import { useLayoutEffect, useState, type RefObject } from 'react';

export interface Size {
  width: number;
  height: number;
}

/** The content size of `ref`'s element in CSS pixels, updated when it changes (0 x 0 until measured). */
export function useElementSize(ref: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = (width: number, height: number): void => {
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    const measure = (): void => {
      const r = el.getBoundingClientRect();
      update(Math.floor(r.width), Math.floor(r.height));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) update(Math.floor(rect.width), Math.floor(rect.height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}
