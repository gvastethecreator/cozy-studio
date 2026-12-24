import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../../styles/gift.css';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { bringGift, setGift } from '../../hooks/useGift';
import { formatBytes, useT } from '../../lib/i18n';
import { reloadInstalledStylePacks } from '../../lib/installedStylePacks';
import { prefersReducedMotion, REDUCED_MOTION_EASE } from '../../lib/motionPreference';
import gsap from '../../lib/motionRuntime';
import { showStylePack } from '../../lib/requestedStylePack';
import { storeErrorCode, storeErrorText, storeFailureText } from '../../lib/storeCopy';
import type { StoreErrorCode, StoreGift } from '../../packages/shared/src/store';
import { openGift, storePictureUrl } from '../../services/studio-api/store';
import { CozyMascot, type CozyMascotState } from '../CozyMascot';
import {
  arriveGift,
  BEAT,
  developGift,
  dropShred,
  fanGift,
  leapCozy,
  pullGift,
} from './giftMotion';
import { GiftPack, SHREDS, tearGiftPack } from './GiftPack';

const TEAR_SECONDS = 4 * BEAT;
/** From here the tear finishes by itself. */
const TORN_ENOUGH = 0.6;
/** What another try cannot change. */
const FINAL: readonly (StoreErrorCode | null)[] = [
  'occupied',
  'missing',
  'untrusted',
  'invalid',
  'incompatible',
];

interface Problem {
  code: StoreErrorCode | null;
  text: string;
}

/** Resolves when the picture can be painted at once, or with false when it cannot be shown. */
const loaded = (src: string) => {
  const image = new Image();
  image.src = src;
  return image.decode().then(
    () => true,
    () => false,
  );
};

/** The gift over Studio: it arrives, the person tears it, and its styles come out. */
export function GiftOpening({
  gift,
  reason,
  from,
  onClose,
}: {
  gift: StoreGift;
  reason: string;
  /** Where the small pack stands: the large one comes from there. */
  from: DOMRect | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const [stage, setStage] = useState<'bringing' | 'sealed' | 'opening' | 'opened'>('bringing');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tearing, setTearing] = useState(false);
  /** The print of the pack, once it can be painted. */
  const [print, setPrint] = useState<string | null>(null);
  /** The empty pack still sinks behind the styles that came out. */
  const [sinking, setSinking] = useState(false);
  const mascot = useRef<HTMLDivElement>(null);
  const beside = useRef<DOMRect | null>(null);
  const pack = useRef<HTMLDivElement>(null);
  const cards = useRef<HTMLUListElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const rest = useRef<DOMRect | null>(null);
  const tear = useRef({ value: 0, reach: 0, shreds: 0 });
  const lean = useRef<((x: number, y: number) => void) | null>(null);
  const developed = useRef(false);
  const arrival = useRef<gsap.core.Animation | null>(null);
  /** The pack was here before the gift opened, so there is no download to show. */
  const kept = useRef(gift.pack !== null);
  /** What moves by itself now. Any click finishes it. */
  const moving = useRef(new Set<gsap.core.Animation>());
  const contents = gift.pack;
  const pictures = contents?.pictures.map(storePictureUrl) ?? [];

  const play = useCallback(
    (animation: gsap.core.Animation) =>
      new Promise<void>((resolve) => {
        moving.current.add(animation);
        animation.eventCallback('onComplete', () => {
          moving.current.delete(animation);
          resolve();
        });
      }),
    [],
  );
  const skip = () => {
    for (const animation of [...moving.current]) animation.progress(1);
  };

  useLayoutEffect(() => {
    const flight = pack.current;
    const body = flight?.querySelector('.gift-pack');
    if (!flight || !body || prefersReducedMotion()) return;
    const running = moving.current;
    // A slow frame delays the motion. It never makes it jump.
    gsap.ticker.lagSmoothing(120, 33);
    const context = gsap.context(() => {
      gsap.set(body, { rotationY: -5, rotationX: 2, rotation: -0.6 });
      const ease = { duration: 0.5, ease: 'power3.out' };
      const [turnY, turnX, shine] = [
        gsap.quickTo(body, 'rotationY', ease),
        gsap.quickTo(body, 'rotationX', ease),
        gsap.quickTo(flight.querySelector('.gift-pack-sheen'), 'xPercent', ease),
      ];
      lean.current = (x, y) => {
        turnY(x * 24 - 5);
        turnX(y * -14 + 2);
        shine(x * -90);
      };
      if (!from) return;
      arrival.current = arriveGift(flight, from);
      void play(arrival.current);
    });
    return () => {
      lean.current = null;
      for (const animation of running) animation.revert();
      running.clear();
      gsap.ticker.lagSmoothing(500, 33);
      context.revert();
    };
  }, [from, play]);

  // The print shows itself once, when it is ready and the pack has landed.
  useLayoutEffect(() => {
    if (stage !== 'sealed' || developed.current || !pack.current) return;
    developed.current = true;
    const landing = arrival.current ? arrival.current.duration() - arrival.current.time() : 0;
    const develop = developGift(pack.current);
    develop.delay(Math.max(0.04, landing - 1.4 * BEAT));
    void play(develop);
  }, [play, stage]);

  const fail = useCallback(
    (code: StoreErrorCode | null, text: string) => {
      const known: Partial<Record<StoreErrorCode, string>> = {
        missing: t('gift.ended'),
        offline: t('gift.offline'),
      };
      setProblem({ code, text: (code && known[code]) || text });
    },
    [t],
  );

  useEffect(() => {
    const stop = new AbortController();
    setProblem(null);
    setStage('bringing');
    bringGift(stop.signal)
      .then(async (next) => {
        if (stop.signal.aborted) return;
        if (!next?.pack) {
          const code = next?.error ?? 'missing';
          fail(code, storeErrorText(code));
          return;
        }
        // The picture can be painted before the pack asks to be opened.
        const picture = next.pack.pictures[0] ? storePictureUrl(next.pack.pictures[0]) : null;
        const shown = picture !== null && (await loaded(picture));
        if (stop.signal.aborted) return;
        setPrint(shown ? picture : null);
        setStage('sealed');
      })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) fail(storeErrorCode(error), storeFailureText(error));
      });
    return () => stop.abort();
  }, [attempt, fail]);

  const showTear = () => {
    const flight = pack.current;
    if (!flight) return;
    const { value, shreds } = tear.current;
    tearGiftPack(flight, value);
    pullGift(flight, value);
    const passed = SHREDS.filter((at) => at < value).length;
    if (passed <= shreds) return;
    tear.current.shreds = passed;
    flight.querySelectorAll<HTMLElement>('.gift-pack-shred').forEach((shred, index) => {
      if (index >= shreds && index < passed) void play(dropShred(shred, index));
    });
  };
  const tearTo = async (value: number, seconds: number, ease: string, delay = 0) => {
    gsap.killTweensOf(tear.current);
    if (prefersReducedMotion()) return;
    tear.current.reach = value;
    await play(
      gsap.to(tear.current, { value, duration: seconds, delay, ease, onUpdate: showTear }),
    );
    if (value === 0) tear.current.shreds = 0;
  };

  const open = async () => {
    if (stage !== 'sealed') return;
    setStage('opening');
    setProblem(null);
    const moves = !prefersReducedMotion() && pack.current !== null;
    const sealed = tear.current.value === 0;
    // Before a tear that no hand began, the pack gathers itself.
    if (moves && sealed)
      void play(
        gsap.to(pack.current, {
          keyframes: { scale: [1, 0.972, 1], easeEach: 'sine.inOut' },
          duration: 2 * BEAT,
        }),
      );
    try {
      const [{ gift: opened }] = await Promise.all([
        openGift(),
        tearTo(
          1,
          TEAR_SECONDS * (1 - tear.current.value),
          sealed ? 'power2.inOut' : 'power2.out',
          sealed ? 0.8 * BEAT : 0,
        ),
        ...pictures.map(loaded),
      ]);
      await reloadInstalledStylePacks().catch(() => undefined);
      if (moves) {
        rest.current = place.current?.getBoundingClientRect() ?? null;
        setSinking(true);
      }
      setGift(opened);
      beside.current = mascot.current?.getBoundingClientRect() ?? null;
      setStage('opened');
    } catch (error) {
      fail(storeErrorCode(error), storeFailureText(error));
      setStage('sealed');
      void tearTo(0, 2 * BEAT, 'power2.out');
    }
  };

  useLayoutEffect(() => {
    const list = cards.current;
    if (stage !== 'opened' || !list) return;
    if (prefersReducedMotion() || !pack.current) {
      gsap.from(list, { opacity: 0, duration: 0.2, ease: REDUCED_MOTION_EASE });
      return;
    }
    void play(fanGift(pack.current, list)).then(() => setSinking(false));
    if (mascot.current && beside.current) void play(leapCozy(mascot.current, beside.current));
  }, [play, stage]);

  /** The person tears the strip with the pointer, from the left to the right. */
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'sealed' || prefersReducedMotion()) return;
    const target = event.currentTarget;
    const { left, width } = target.getBoundingClientRect();
    if (event.type === 'pointerdown') {
      if (event.clientX - left > width * 0.4) return;
      target.setPointerCapture(event.pointerId);
      target.dataset.tearing = '';
      setTearing(true);
      return;
    }
    if (target.dataset.tearing === undefined) return;
    if (event.type === 'pointermove') {
      const at = (event.clientX - left) / width;
      if (at <= tear.current.reach) return;
      tear.current.reach = Math.min(1, at);
      // The foil gives way a moment after the hand.
      gsap.to(tear.current, {
        value: tear.current.reach,
        duration: 0.8 * BEAT,
        ease: 'power2.out',
        overwrite: true,
        onUpdate: showTear,
      });
      if (tear.current.reach < 1) return;
    }
    delete target.dataset.tearing;
    setTearing(false);
    if (tear.current.reach >= TORN_ENOUGH) void open();
    else void tearTo(0, 2 * BEAT, 'power2.out');
  };

  const opened = stage === 'opened' && contents;
  const close = () => {
    // A gift that ended or that is already installed leaves the status bar too.
    if (opened || problem?.code === 'missing') setGift(null);
    onClose();
  };
  const final = problem !== null && FINAL.includes(problem.code);
  const count = contents?.styles ?? 0;
  const mood: CozyMascotState = problem
    ? 'offline'
    : opened
      ? 'success'
      : stage === 'opening' || tearing
        ? 'bracing'
        : stage === 'sealed'
          ? 'watching'
          : 'waiting';
  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent
        className="gift-stage"
        showCloseButton={false}
        data-stage={stage}
        onPointerDownCapture={skip}
        onKeyDownCapture={skip}
        // The pack turns toward the pointer, and its shine goes the other way.
        onPointerMove={({ clientX, clientY }) =>
          lean.current?.(clientX / window.innerWidth - 0.5, clientY / window.innerHeight - 0.5)
        }
      >
        <div
          className="gift-heading"
          key={opened ? 'heading-opened' : contents ? 'heading-here' : 'heading-coming'}
        >
          <DialogTitle className="gift-title">
            {opened ? t('gift.opened', { count }) : (contents?.title ?? reason)}
          </DialogTitle>
          <DialogDescription className={opened ? 'sr-only' : undefined}>
            {opened
              ? contents.title
              : contents
                ? t('gift.detail', { count, reason })
                : t(problem ? 'store.gift.waiting' : 'gift.arriving')}
          </DialogDescription>
        </div>
        <div className="gift-scene">
          <div ref={mascot} className="gift-mascot">
            <CozyMascot
              size="100%"
              state={mood}
              // The cup fills with the download.
              progress={
                stage === 'bringing' && !problem && !kept.current
                  ? contents
                    ? 100
                    : (gift.received / gift.bytes) * 100
                  : undefined
              }
            />
          </div>
          {opened ? (
            <ul
              ref={cards}
              className="gift-cards"
              style={
                {
                  '--columns':
                    pictures.length > 4 ? Math.ceil(pictures.length / 2) : pictures.length,
                  '--rows': pictures.length > 4 ? 2 : 1,
                  '--small-rows': Math.ceil(pictures.length / 3),
                } as React.CSSProperties
              }
            >
              {pictures.map((src) => (
                <li key={src}>
                  <img src={src} alt="" draggable={false} />
                </li>
              ))}
            </ul>
          ) : null}
          {opened && !sinking ? null : (
            <div
              ref={place}
              className="gift-place"
              data-sinking={opened ? '' : undefined}
              style={
                opened && rest.current
                  ? { left: rest.current.left, top: rest.current.top }
                  : undefined
              }
            >
              <GiftPack
                ref={pack}
                title={contents?.title ?? null}
                picture={print}
                note={contents ? t('gift.count', { count }) : null}
              />
              {stage === 'sealed' ? (
                <div
                  className="gift-tear"
                  onPointerDown={drag}
                  onPointerMove={drag}
                  onPointerUp={drag}
                  onPointerCancel={drag}
                />
              ) : null}
            </div>
          )}
        </div>
        <div className="gift-actions" key={opened ? 'actions-opened' : 'actions-sealed'}>
          {opened ? (
            <>
              <Button
                size="lg"
                onClick={() => {
                  close();
                  showStylePack(contents.styleId);
                }}
              >
                {t('gift.see')}
              </Button>
              <Button size="lg" variant="ghost" onClick={close}>
                {t('gift.close')}
              </Button>
            </>
          ) : (
            <>
              {final ? null : problem && stage === 'bringing' ? (
                <Button size="lg" onClick={() => setAttempt((value) => value + 1)}>
                  {t('gift.again')}
                </Button>
              ) : (
                <Button
                  size="lg"
                  aria-disabled={stage === 'bringing' || undefined}
                  status={stage === 'opening' ? 'pending' : 'idle'}
                  onClick={() => void open()}
                >
                  {t('gift.open')}
                </Button>
              )}
              <Button size="lg" variant="ghost" onClick={close}>
                {t(final ? 'gift.close' : 'gift.later')}
              </Button>
            </>
          )}
        </div>
        {opened ? null : problem ? (
          <p role="alert" className="gift-note" data-tone="problem">
            {problem.text}
          </p>
        ) : stage === 'bringing' ? (
          <div className="gift-note">
            <progress max={gift.bytes} value={gift.received} aria-label={t('gift.arriving')} />
            {t('gift.progress', {
              received: formatBytes(gift.received),
              total: formatBytes(gift.bytes),
            })}
          </div>
        ) : (
          <p className="gift-note" data-hint="">
            {t('gift.tear')}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
