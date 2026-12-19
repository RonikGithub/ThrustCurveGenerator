import { useCallback, useState } from 'react';

export interface Size {
  width: number;
  height: number;
}

/** Callback ref + observed content size of the element. */
export function useElementSize<T extends HTMLElement>(): [(el: T | null) => void, Size] {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const ref = useCallback((el: T | null) => {
    if (!el) return;
    setSize({ width: el.clientWidth, height: el.clientHeight });
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const width = Math.floor(e.contentRect.width);
        const height = Math.floor(e.contentRect.height);
        setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** Callback ref + observed content width of the element. */
export function useElementWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [ref, size] = useElementSize<T>();
  return [ref, size.width];
}
