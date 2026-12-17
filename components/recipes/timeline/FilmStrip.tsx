// The frames of the sequence in order, with the place of the new one between them.
import React, { useEffect, useRef } from 'react';
import { useT } from '../../../lib/i18n';
import { prefersReducedMotion } from '../../../lib/motionPreference';
import type { TimelineItem } from '../useFrameSequence';

export function FilmStrip({
  items,
  activeSrc,
  originSrc,
  nextIndex,
  nextLabel,
  onSelect,
  children,
}: {
  items: TimelineItem[];
  activeSrc: string;
  originSrc: string | null;
  /** Null while Studio does not know the place of the frame in use. */
  nextIndex: number | null;
  /** How far the new frame is from the frame in use. */
  nextLabel: string;
  onSelect: (item: TimelineItem) => void;
  /** The state of the sequence, over the frames. */
  children: React.ReactNode;
}) {
  const { t } = useT();
  const scroll = useRef<HTMLDivElement>(null);
  const activeId = items.find((item) => item.src === activeSrc)?.id;

  // The frame in use stays in view, together with the place of the new one when both fit.
  useEffect(() => {
    const view = scroll.current;
    const frame = view?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!view || !frame) return;
    const place = view.querySelector<HTMLElement>('.film-new') ?? frame;
    let from = Math.min(frame.offsetLeft, place.offsetLeft);
    let to = Math.max(frame.offsetLeft, place.offsetLeft) + frame.offsetWidth;
    if (to - from > view.clientWidth) {
      from = frame.offsetLeft;
      to = from + frame.offsetWidth;
    }
    view.scrollTo({
      left: (from + to - view.clientWidth) / 2,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [activeId, items.length, nextIndex]);

  const before = nextIndex === null ? -1 : items.findIndex((item) => item.index > nextIndex);
  const at = nextIndex === null ? -1 : before === -1 ? items.length : before;
  const place = (
    <span key="new" className="film-new">
      <span aria-hidden="true">+</span>
      {nextLabel}
    </span>
  );

  return (
    <div className="film">
      <div className="film-head">{children}</div>
      <div ref={scroll} className="film-scroll custom-scrollbar">
        <div className="film-frames" role="group" aria-label={t('recipe.timeline.filmStrip')}>
          {items.map((item, index) => (
            <React.Fragment key={item.id}>
              {index === at ? place : null}
              <button
                type="button"
                aria-pressed={item.src === activeSrc}
                data-origin={item.src === originSrc || undefined}
                className="film-frame"
                onClick={() => onSelect(item)}
              >
                <img src={item.thumbnail} loading="lazy" alt="" draggable={false} />
                <span>
                  {item.isOrigin
                    ? t('recipe.timeline.startTag')
                    : t('recipe.timeline.frameTag', { index: item.index })}
                </span>
              </button>
            </React.Fragment>
          ))}
          {at === items.length ? place : null}
        </div>
      </div>
    </div>
  );
}
