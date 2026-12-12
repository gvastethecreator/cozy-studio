import { useLayoutEffect, useRef, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowUpRight,
  IconCheck,
  IconChevronRight,
  IconCopy,
  IconHeartFilled,
  IconLayersIntersect,
  IconLock,
  IconRefresh,
  IconSparkles,
  IconX,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { MotionDiv } from '../lib/gsapMotion';
import { useT } from '../lib/i18n';
import { studioUpdateGuide } from '../lib/studioUpdateGuide';
import { CozyMascot } from './CozyMascot';
import posterArt from '../assets/workflow-cards/camera.webp';
import mosaicArt from '../assets/workflow-cards/layers.webp';
import libraryArt from '../assets/workflow-cards/default.webp';
import '../styles/studio-update-guide.css';

const tours = studioUpdateGuide.items.flatMap((item) => (item.tour ? [item.tour] : []));
type Tour = (typeof tours)[number];

function Highlights({ onTry }: { onTry: (tour: Tour) => void }) {
  const { t } = useT();
  return (
    <>
      <div className="news-hero">
        <div>
          <DialogTitle tabIndex={-1} className="news-title">
            {t('news.welcome')}
          </DialogTitle>
          <DialogDescription className="news-copy">{t('news.welcomeHint')}</DialogDescription>
        </div>
        <div className="news-art" aria-hidden="true">
          <img src={mosaicArt} alt="" />
          <img src={posterArt} alt="" />
          <CozyMascot size="clamp(88px, 14vw, 134px)" state="hello" />
        </div>
      </div>
      <ul className="news-features">
        {studioUpdateGuide.items.map(({ title, description, tour }) => {
          const Icon =
            tour === 'workflows'
              ? IconLayersIntersect
              : tour === 'duplicates'
                ? IconCopy
                : IconSparkles;
          const label = (
            <>
              <span className="news-icon">
                <Icon aria-hidden="true" size={21} />
              </span>
              <span>
                <strong>{t(title)}</strong>
                <span className="news-sub">{t(description)}</span>
              </span>
            </>
          );
          return (
            <li key={title}>
              {tour ? (
                <button className="news-row" type="button" onClick={() => onTry(tour)}>
                  {label}
                  <IconChevronRight aria-hidden="true" size={18} />
                </button>
              ) : (
                <div className="news-row">{label}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function WorkflowExample() {
  const { t } = useT();
  const [poster, setPoster] = useState(true);
  const [mosaic, setMosaic] = useState(false);
  const permissions = mosaic
    ? poster
      ? 'news.both'
      : 'news.withStorage'
    : poster
      ? 'news.noStorage'
      : 'news.noChoice';
  return (
    <>
      <div className="news-options">
        {[
          {
            art: posterArt,
            name: t('news.poster'),
            checked: poster,
            toggle: () => setPoster(!poster),
          },
          {
            art: mosaicArt,
            name: t('news.mosaic'),
            checked: mosaic,
            toggle: () => setMosaic(!mosaic),
          },
        ].map(({ art, name, checked, toggle }) => (
          <button
            key={name}
            type="button"
            className="news-tile"
            aria-pressed={checked}
            onClick={toggle}
          >
            <img src={art} alt="" />
            <span>
              {name}
              <span className="news-check">
                {checked && <IconCheck size={16} aria-hidden="true" />}
              </span>
            </span>
          </button>
        ))}
      </div>
      <p className="news-result" role="status">
        <IconLock size={17} aria-hidden="true" />
        <span key={permissions}>{t(permissions)}</span>
      </p>
    </>
  );
}

function DuplicateExample() {
  const { t } = useT();
  const [similar, setSimilar] = useState(false);
  const [marked, setMarked] = useState(false);
  return (
    <>
      <div className="news-tabs" role="group" aria-label={t('news.duplicates')}>
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={value === similar}
            onClick={() => {
              setSimilar(value);
              setMarked(false);
            }}
          >
            {t(value ? 'settings.duplicates.looksAlike' : 'settings.duplicates.sameFile')}
          </button>
        ))}
      </div>
      <div className="news-options">
        <div className="news-tile">
          <img src={libraryArt} alt="" />
          <span>
            <IconHeartFilled size={16} aria-hidden="true" />
            {t('settings.duplicates.favorite')}
          </span>
        </div>
        <button
          className="news-tile"
          type="button"
          aria-pressed={marked}
          onClick={() => setMarked(!marked)}
        >
          <img
            key={String(similar)}
            className={similar ? 'news-variant' : undefined}
            src={libraryArt}
            alt=""
          />
          <span>
            {t('news.mark')}
            <span className="news-check">
              {marked && <IconCheck size={16} aria-hidden="true" />}
            </span>
          </span>
        </button>
      </div>
      <p className="news-result" role="status">
        <IconCopy size={17} aria-hidden="true" />
        <span key={String(marked) + String(similar)}>
          {t(marked ? 'news.marked' : similar ? 'news.similar' : 'news.same')}
        </span>
      </p>
    </>
  );
}

/** Examples use only bundled artwork and local state. The explicit link opens the real settings. */
export default function StudioUpdateGuide({
  onClose,
  onConfigure,
}: {
  onClose: () => void;
  onConfigure: (tour: Tour) => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(true);
  const destination = useRef<Tour | null>(null);
  const [{ page, direction }, setPage] = useState({ page: 0, direction: 1 });
  const tour = tours[page - 1];
  const last = page === tours.length;
  const content = useRef<HTMLDivElement>(null);
  const [tried, setTried] = useState(false);
  useLayoutEffect(() => {
    content.current?.querySelector<HTMLElement>('.news-title')?.focus({ preventScroll: true });
  }, [page]);
  const go = (next: number) => {
    setPage({ page: next, direction: next > page ? 1 : -1 });
    setTried(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(next) => {
        if (!next) {
          if (destination.current) onConfigure(destination.current);
          else onClose();
        }
      }}
    >
      <DialogContent
        ref={content}
        className="studio-news w-full sm:max-w-[44rem] p-0 gap-0 overflow-hidden"
        initialFocus=".news-title"
        showCloseButton={false}
      >
        <div className="news-head">
          <CozyMascot compact size={30} state="waiting" />
          <strong>Cozy Studio</strong>
          <span className="news-version">v{studioUpdateGuide.version}</span>
          <span className="news-count" aria-live="polite">
            {tour ? t('onboarding.stepOf', { n: page, t: tours.length }) : t('news.reopen')}
          </span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t('news.close')}
            onClick={() => setOpen(false)}
          >
            <IconX aria-hidden="true" />
          </Button>
        </div>
        <MotionDiv
          key={page}
          className="news-body custom-scrollbar"
          initial={{ opacity: 0, x: 14 * direction }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.2 }}
        >
          {!tour ? (
            <Highlights onTry={(id) => go(tours.indexOf(id) + 1)} />
          ) : (
            <>
              <DialogTitle tabIndex={-1} className="news-title">
                {t(tour === 'workflows' ? 'news.workflow' : 'news.duplicates')}
              </DialogTitle>
              <DialogDescription className="news-copy">
                {t(tour === 'workflows' ? 'news.workflowHelp' : 'news.duplicatesHelp')}
              </DialogDescription>
              <div
                className="news-example"
                data-guide={!tried ? tour : undefined}
                onClickCapture={() => setTried(true)}
              >
                <div className="news-caption">{t('news.simulation')}</div>
                {tour === 'workflows' ? <WorkflowExample /> : <DuplicateExample />}
              </div>
              <Button
                className="news-link"
                type="button"
                variant="link"
                onClick={() => {
                  destination.current = tour;
                  setOpen(false);
                }}
              >
                {t(tour === 'workflows' ? 'news.configureFlows' : 'news.configureDuplicates')}
                <IconArrowUpRight aria-hidden="true" />
              </Button>
            </>
          )}
        </MotionDiv>
        <footer className="news-footer">
          {tour && (
            <Button type="button" variant="ghost" onClick={() => go(page - 1)}>
              <IconArrowLeft aria-hidden="true" />
              {t('onboarding.back')}
            </Button>
          )}
          <div className="news-actions">
            {!last && (
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('news.skip')}
              </Button>
            )}
            {last && tour && (
              <Button type="button" variant="ghost" onClick={() => go(1)}>
                <IconRefresh aria-hidden="true" />
                {t('news.repeat')}
              </Button>
            )}
            <Button type="button" onClick={() => (last ? setOpen(false) : go(page + 1))}>
              {t(last ? 'news.done' : tour ? 'news.next' : 'news.start')}
              {!last && <IconArrowRight aria-hidden="true" />}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
