import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { layout, prepare } from '@chenglou/pretext';

interface UsePretextFitTextOptions {
  text: string;
  minFontSize: number;
  maxFontSize: number;
  maxLines?: number;
  /** Defaults to the weight and family that the element renders with. */
  fontWeight?: number;
  fontFamily?: string;
  lineHeightRatio?: number;
}

export function usePretextFitText({
  text,
  minFontSize,
  maxFontSize,
  maxLines = 2,
  fontWeight,
  fontFamily,
  lineHeightRatio = 1.08,
}: UsePretextFitTextOptions) {
  const ref = useRef<HTMLElement | null>(null);
  const [fontSize, setFontSize] = useState(maxFontSize);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;

    const update = () => {
      const width = node.clientWidth;
      if (width <= 0 || !text.trim()) return;
      const computed = getComputedStyle(node);
      const weight = fontWeight ?? computed.fontWeight;
      const family = fontFamily ?? computed.fontFamily;

      let low = minFontSize;
      let high = maxFontSize;
      let best = minFontSize;

      for (let i = 0; i < 8; i += 1) {
        const candidate = (low + high) / 2;
        const lineHeight = candidate * lineHeightRatio;
        const prepared = prepare(text, `${weight} ${candidate}px ${family}`, {
          letterSpacing: 0,
        });
        const result = layout(prepared, width, lineHeight);

        if (result.lineCount <= maxLines) {
          best = candidate;
          low = candidate;
        } else {
          high = candidate;
        }
      }

      setFontSize(Math.round(best * 10) / 10);
    };

    update();
    // The width of a text changes when its face finishes loading.
    let active = true;
    void document.fonts?.ready.then(() => {
      if (active) update();
    });
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [fontFamily, fontWeight, lineHeightRatio, maxFontSize, maxLines, minFontSize, text]);

  const style = useMemo<React.CSSProperties>(
    () => ({
      fontSize,
      lineHeight: `${Math.round(fontSize * lineHeightRatio * 10) / 10}px`,
      letterSpacing: 0,
    }),
    [fontSize, lineHeightRatio],
  );

  return { ref, style };
}
