import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import '../../styles/gift.css';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { bringGift, setGift } from '../../hooks/useGift';
import { formatBytes, useT } from '../../lib/i18n';
import { reloadInstalledStylePacks } from '../../lib/installedStylePacks';
import { MOTION_EASE, prefersReducedMotion } from '../../lib/motionPreference';
import gsap from '../../lib/motionRuntime';
import { showStylePack } from '../../lib/requestedStylePack';
import { storeErrorCode, storeErrorText, storeFailureText } from '../../lib/storeCopy';
import type { StoreErrorCode, StoreGift } from '../../packages/shared/src/store';
import { openGift, storePictureUrl } from '../../services/studio-api/store';
import { GiftPack, tearGiftPack } from './GiftPack';

const TEAR_SECONDS = 0.75;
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

const loaded = (src: string) =>
  new Promise<void>((resolve) => {
    const image = new Image();
    image.onload = image.onerror = () => resolve();
    image.src = src;
  });

/** The gift over Studio: it arrives, the person tears it, and its styles come out. */
export function GiftOpening({
  gift,
  reason,
  onClose,
}: {
  gift: StoreGift;
  reason: string;
  onClose: () => void;
}) {
  const { t } = useT();
  const [stage, setStage] = useState<'bringing' | 'sealed' | 'opening' | 'opened'>('bringing');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pack = useRef<HTMLDivElement>(null);
  const cards = useRef<HTMLUListElement>(null);
  const tear = useRef({ value: 0 });
  const contents = gift.pack;
  const pictures = contents?.pictures.map(storePictureUrl) ?? [];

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
        // The picture is on the pack before the pack asks to be opened.
        if (next.pack.pictures[0]) await loaded(storePictureUrl(next.pack.pictures[0]));
        if (!stop.signal.aborted) setStage('sealed');
      })
      .catch((error: unknown) => {
        if (!stop.signal.aborted) fail(storeErrorCode(error), storeFailureText(error));
      });
    return () => stop.abort();
  }, [attempt, fail]);

  const showTear = () => pack.current && tearGiftPack(pack.current, tear.current.value);
  const tearTo = (value: number, seconds: number) =>
    new Promise<void>((resolve) => {
      gsap.killTweensOf(tear.current);
      if (prefersReducedMotion()) return resolve();
      gsap.to(tear.current, {
        value,
        duration: seconds,
        ease: 'power1.inOut',
        onUpdate: showTear,
        onComplete: resolve,
      });
    });

  const open = async () => {
    if (stage !== 'sealed') return;
    setStage('opening');
    setProblem(null);
    try {
      const [{ gift: opened }] = await Promise.all([
        openGift(),
        tearTo(1, TEAR_SECONDS * (1 - tear.current.value)),
        ...pictures.map(loaded),
      ]);
      await reloadInstalledStylePacks().catch(() => undefined);
      if (!prefersReducedMotion() && pack.current) {
        pack.current.dataset.open = '';
        await gsap.to(pack.current, {
          y: 90,
          scale: 0.94,
          autoAlpha: 0,
          duration: 0.28,
          ease: 'power2.in',
        });
      }
      setGift(opened);
      setStage('opened');
    } catch (error) {
      fail(storeErrorCode(error), storeFailureText(error));
      setStage('sealed');
      void tearTo(0, 0.35);
    }
  };

  useLayoutEffect(() => {
    const list = cards.current;
    if (stage !== 'opened' || !list || prefersReducedMotion()) return;
    const { left, top, width, height } = list.getBoundingClientRect();
    const tween = gsap.from([...list.children], {
      x: (_, card: HTMLElement) => left + width / 2 - middle(card).x,
      y: (_, card: HTMLElement) => top + height / 2 + 60 - middle(card).y,
      rotation: (index: number) => (index % 2 ? 9 : -9),
      scale: 0.45,
      opacity: 0,
      duration: 0.7,
      ease: MOTION_EASE,
      stagger: 0.045,
    });
    return () => void tween.revert();
  }, [stage]);

  /** The person tears the strip with the pointer, from the left to the right. */
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'sealed' || prefersReducedMotion()) return;
    const target = event.currentTarget;
    const { left, width } = target.getBoundingClientRect();
    if (event.type === 'pointerdown') {
      if (event.clientX - left > width * 0.4) return;
      target.setPointerCapture(event.pointerId);
      target.dataset.tearing = '';
      return;
    }
    if (target.dataset.tearing === undefined) return;
    if (event.type === 'pointermove') {
      const at = (event.clientX - left) / width;
      tear.current.value = Math.min(1, Math.max(tear.current.value, at));
      showTear();
      if (tear.current.value < 1) return;
    }
    delete target.dataset.tearing;
    if (tear.current.value >= TORN_ENOUGH) void open();
    else void tearTo(0, 0.3);
  };

  /** The pack turns a little toward the pointer. */
  const lean = (event: React.PointerEvent) => {
    if (!pack.current || prefersReducedMotion()) return;
    const x = event.clientX / window.innerWidth - 0.5;
    const y = event.clientY / window.innerHeight - 0.5;
    pack.current.style.setProperty('--lean-x', `${(x * 22).toFixed(1)}deg`);
    pack.current.style.setProperty('--lean-y', `${(y * -12).toFixed(1)}deg`);
  };

  const opened = stage === 'opened' && contents;
  const close = () => {
    // A gift that ended or that is already installed leaves the status bar too.
    if (opened || problem?.code === 'missing') setGift(null);
    onClose();
  };
  const final = problem !== null && FINAL.includes(problem.code);
  const count = contents?.styles ?? 0;
  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent
        className="gift-stage"
        showCloseButton={false}
        data-stage={stage}
        onPointerMove={lean}
      >
        <div className="gift-heading">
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
        {opened ? (
          <ul
            ref={cards}
            className="gift-cards"
            style={
              {
                '--columns': pictures.length > 4 ? Math.ceil(pictures.length / 2) : pictures.length,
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
        ) : (
          <div className="gift-place">
            <GiftPack
              ref={pack}
              title={contents?.title ?? null}
              picture={stage === 'bringing' ? null : (pictures[0] ?? null)}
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
        <div className="gift-actions">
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

function middle(element: HTMLElement) {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
}
