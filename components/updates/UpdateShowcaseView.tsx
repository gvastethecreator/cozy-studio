import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconDice5,
  IconHierarchy2,
  IconPhotoSearch,
  IconPlayerStopFilled,
  IconRefresh,
  IconSparkles,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { MotionDiv } from '../../lib/gsapMotion';
import { useT } from '../../lib/i18n';
import { SHOWCASE_FONT, useMotionReduced, useShowcaseTheme } from '../../lib/updateShowcaseTheme';
import {
  showcaseImageUrl,
  showcaseText,
  type UpdateShowcase,
} from '../../packages/shared/src/updateShowcase';
import Tooltip from '../StudioTooltip';
import '../../styles/update-showcase.css';

const SCENE_ICONS = {
  dice: IconDice5,
  nodes: IconHierarchy2,
  look: IconPhotoSearch,
} as const;

const KIND_LABELS = {
  new: 'showcase.kind.new',
  improved: 'showcase.kind.improved',
  fixed: 'showcase.kind.fixed',
} as const;

/**
 * The animated scenes of one release with the change list beside them. The notes dialog before an
 * update and the guide after it show this same view. Each scene is shown only as an image from
 * `showcaseImageUrl`; its title, sentence and alternative text are real text here.
 */
export function UpdateShowcaseView({
  showcase,
  index,
  onIndexChange,
  changesFallback,
}: {
  showcase: UpdateShowcase;
  index: number;
  onIndexChange: (index: number) => void;
  /** Shown in the side column when the showcase has no translated change list. */
  changesFallback?: ReactNode;
}) {
  const { t, language } = useT();
  const theme = useShowcaseTheme();
  const reduced = useMotionReduced();
  const scenes = showcase.scenes;
  const scene = scenes[Math.min(index, scenes.length - 1)]!;
  const sceneIndex = scenes.indexOf(scene);
  const [direction, setDirection] = useState(1);
  const [run, setRun] = useState(1);
  const [playing, setPlaying] = useState(false);
  const playingNow = useRef(false);
  const started = useRef('');
  const [still, setStill] = useState(true);

  // One animation per open scene. A new scene or a replay starts it; a theme change after it ended
  // shows the final pose in the new colors instead of playing again.
  useEffect(() => {
    const key = `${scene.id}:${run}`;
    if (started.current !== key) {
      started.current = key;
      playingNow.current = !reduced;
    }
    if (reduced) playingNow.current = false;
    setStill(!playingNow.current);
    setPlaying(playingNow.current);
    if (!playingNow.current) return;
    const timer = window.setTimeout(() => {
      playingNow.current = false;
      setPlaying(false);
    }, scene.seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [scene, run, reduced, theme, language]);

  const src = useMemo(() => {
    if (!theme) return null;
    try {
      return showcaseImageUrl(scene.svg, {
        theme,
        font: SHOWCASE_FONT,
        language,
        still,
        run,
      });
    } catch {
      return null;
    }
  }, [scene, theme, language, still, run]);

  const go = (next: number) => {
    const count = scenes.length;
    setDirection(next > sceneIndex ? 1 : -1);
    onIndexChange((next + count) % count);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || scenes.length < 2) return;
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    if (event.key === 'ArrowRight') go(sceneIndex + (rtl ? -1 : 1));
    else if (event.key === 'ArrowLeft') go(sceneIndex - (rtl ? -1 : 1));
    else return;
    event.preventDefault();
  };
  const toggle = () => {
    if (playing) {
      playingNow.current = false;
      setPlaying(false);
      setStill(true);
    } else setRun((value) => value + 1);
  };

  const title = showcaseText(scene.title, language);
  const position = t('showcase.position', {
    n: sceneIndex + 1,
    total: scenes.length,
    title,
  });
  const groups = showcase.changes ? showcaseText(showcase.changes, language) : null;
  const toolLabel = t(playing ? 'showcase.stop' : 'showcase.replay');
  // A pointer swipe on the stage changes scene on touch screens.
  const swipe = useRef<number | null>(null);

  return (
    <div className="us">
      <div className="us-in" onKeyDown={onKeyDown}>
        <section className="us-show" aria-label={t('showcase.scenes')}>
          <div
            className="us-stage"
            onPointerDown={(event) => {
              swipe.current = event.pointerType === 'touch' ? event.clientX : null;
            }}
            onPointerUp={(event) => {
              const start = swipe.current;
              swipe.current = null;
              if (start !== null && Math.abs(event.clientX - start) > 40 && scenes.length > 1) {
                go(sceneIndex + (event.clientX < start ? 1 : -1));
              }
            }}
          >
            <MotionDiv
              key={scene.id}
              className="us-art"
              initial={{ opacity: 0, x: 14 * direction }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22 }}
            >
              {src ? (
                <img
                  src={src}
                  alt={showcaseText(scene.alt, language)}
                  draggable={false}
                  decoding="async"
                />
              ) : null}
            </MotionDiv>
            {!reduced && src ? (
              <Tooltip content={toolLabel} position="left">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="us-tool"
                  aria-label={toolLabel}
                  onClick={toggle}
                >
                  {playing ? (
                    <IconPlayerStopFilled aria-hidden="true" />
                  ) : (
                    <IconRefresh aria-hidden="true" />
                  )}
                </Button>
              </Tooltip>
            ) : null}
          </div>
          <div className="us-cap">
            <MotionDiv
              key={scene.id}
              className="us-txt"
              initial={{ opacity: 0, x: 14 * direction }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.22 }}
            >
              <h2>{title}</h2>
              <p>{showcaseText(scene.text, language)}</p>
            </MotionDiv>
            {scenes.length > 1 ? (
              <div className="us-nav">
                <Tooltip content={t('showcase.previous')} position="top">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('showcase.previous')}
                    onClick={() => go(sceneIndex - 1)}
                  >
                    <IconArrowLeft aria-hidden="true" />
                  </Button>
                </Tooltip>
                <span className="us-count" aria-hidden="true">
                  {sceneIndex + 1} / {scenes.length}
                </span>
                <span className="us-dots">
                  {scenes.map((entry, i) => (
                    <button
                      key={entry.id}
                      type="button"
                      aria-label={showcaseText(entry.title, language)}
                      aria-current={i === sceneIndex}
                      onClick={() => go(i)}
                    >
                      <i />
                    </button>
                  ))}
                </span>
                <Tooltip content={t('showcase.next')} position="top">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('showcase.next')}
                    onClick={() => go(sceneIndex + 1)}
                  >
                    <IconArrowRight aria-hidden="true" />
                  </Button>
                </Tooltip>
              </div>
            ) : null}
          </div>
        </section>
        <aside className="us-side custom-scrollbar" tabIndex={0} aria-label={t('showcase.changes')}>
          {scenes.length > 1 ? (
            <nav className="us-top" aria-label={t('showcase.scenes')}>
              {scenes.map((entry, i) => {
                const Icon = SCENE_ICONS[entry.icon as keyof typeof SCENE_ICONS] ?? IconSparkles;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className="us-row"
                    aria-current={i === sceneIndex}
                    onClick={() => go(i)}
                  >
                    <Icon aria-hidden="true" />
                    <span>{showcaseText(entry.title, language)}</span>
                  </button>
                );
              })}
            </nav>
          ) : null}
          <div className="us-log">
            {groups
              ? groups.map((group) => (
                  <section key={group.kind}>
                    <h3>{t(KIND_LABELS[group.kind])}</h3>
                    <ul>
                      {group.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ))
              : changesFallback}
          </div>
        </aside>
        <p className="us-sr" role="status" aria-live="polite" aria-atomic="true">
          {position}
        </p>
      </div>
    </div>
  );
}
