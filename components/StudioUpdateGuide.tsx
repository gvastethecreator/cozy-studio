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
  IconPhotoSearch,
  IconRefresh,
  IconSearch,
  IconSparkles,
  IconX,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { MotionDiv } from '../lib/gsapMotion';
import { useT } from '../lib/i18n';
import { studioUpdateGuide } from '../lib/studioUpdateGuide';
import { bundledUpdateShowcase } from '../lib/updateShowcaseBundle';
import type { UpdateShowcase } from '../packages/shared/src/updateShowcase';
import { UpdateShowcaseView } from './updates/UpdateShowcaseView';
import { CozyMascot } from './CozyMascot';
import posterArt from '../assets/workflow-cards/camera.webp';
import mosaicArt from '../assets/workflow-cards/layers.webp';
import libraryArt from '../assets/workflow-cards/default.webp';
import landscapeArt from '../assets/workflow-cards/character-scenes.webp';
import sketchArt from '../assets/workflow-cards/character.webp';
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
                : tour === 'similarity'
                  ? IconPhotoSearch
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

const samples = [
  { art: landscapeArt, name: 'news.landscape' },
  { art: posterArt, name: 'news.photoStudio' },
  { art: libraryArt, name: 'news.artDesk' },
] as const;
const searches = [
  { label: 'news.landscape', order: [0, 2, 1], hint: 'news.landscapeHint' },
  { label: 'news.photoStudio', order: [1, 2, 0], hint: 'news.photoStudioHint' },
  { label: 'news.exampleImage', order: [2, 0, 1], hint: 'news.exampleImageHint' },
] as const;

function SimilarityExample() {
  const { t } = useT();
  const [selected, setSelected] = useState(0);
  const search = searches[selected];
  return (
    <>
      <div className="news-tabs news-searches" role="group" aria-label={t('news.similarity')}>
        {searches.map(({ label }, index) => (
          <button
            key={label}
            type="button"
            aria-pressed={selected === index}
            onClick={() => setSelected(index)}
          >
            {label === 'news.exampleImage' ? (
              <img src={sketchArt} alt="" />
            ) : (
              <IconSearch size={15} aria-hidden="true" />
            )}
            {t(label)}
          </button>
        ))}
      </div>
      <ol className="news-matches">
        {search.order.map((index, rank) => {
          const sample = samples[index];
          return (
            <li key={sample.name} style={{ translate: `${rank * 100}%` }}>
              <img src={sample.art} alt={t(sample.name)} />
              <span aria-hidden="true">{rank + 1}</span>
            </li>
          );
        })}
      </ol>
      <p className="news-result" role="status">
        <IconPhotoSearch size={17} aria-hidden="true" />
        <span key={search.hint}>{t(search.hint)}</span>
      </p>
    </>
  );
}

const demos = {
  workflows: {
    title: 'news.workflow',
    help: 'news.workflowHelp',
    link: 'news.configureFlows',
    Example: WorkflowExample,
  },
  duplicates: {
    title: 'news.duplicates',
    help: 'news.duplicatesHelp',
    link: 'news.configureDuplicates',
    Example: DuplicateExample,
  },
  similarity: {
    title: 'news.similarity',
    help: 'news.similarityHelp',
    link: 'news.configureSimilarity',
    Example: SimilarityExample,
  },
} as const;

/** Examples use only bundled artwork and local state. Only an explicit link leaves the demo. */
export default function StudioUpdateGuide({
  onClose,
  onConfigure,
  showcase: showcaseInput,
}: {
  onClose: () => void;
  onConfigure: (tour: Tour) => void;
  /** The scenes to show. This build's own scenes when omitted. */
  showcase?: UpdateShowcase | null;
}) {
  const { t } = useT();
  const showcase = showcaseInput === undefined ? bundledUpdateShowcase() : showcaseInput;
  const [sceneIndex, setSceneIndex] = useState(0);
  const sceneTour = showcase?.scenes[sceneIndex]?.tour;
  const tryTour = tours.find((id) => id === sceneTour);
  const [open, setOpen] = useState(true);
  const destination = useRef<Tour | null>(null);
  const [{ page, direction }, setPage] = useState({ page: 0, direction: 1 });
  const tour = tours[page - 1];
  const demo = tour ? demos[tour] : undefined;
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
        className={`studio-news w-full sm:max-w-[44rem] p-0 gap-0 overflow-hidden${showcase ? ' studio-news-wide' : ''}`}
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
            data-icon-action=""
            onClick={() => setOpen(false)}
          >
            <IconX aria-hidden="true" />
          </Button>
        </div>
        {showcase && !tour ? (
          <>
            <DialogTitle tabIndex={-1} className="news-title sr-only">
              {t('news.reopen')}
            </DialogTitle>
            <UpdateShowcaseView
              showcase={showcase}
              index={sceneIndex}
              onIndexChange={setSceneIndex}
            />
          </>
        ) : (
          <MotionDiv
            key={page}
            className="news-body custom-scrollbar"
            initial={{ opacity: 0, x: 14 * direction }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.2 }}
          >
            {!tour || !demo ? (
              <Highlights onTry={(id) => go(tours.indexOf(id) + 1)} />
            ) : (
              <>
                <DialogTitle tabIndex={-1} className="news-title">
                  {t(demo.title)}
                </DialogTitle>
                <DialogDescription className="news-copy">{t(demo.help)}</DialogDescription>
                <div
                  className="news-example"
                  data-guide={!tried ? tour : undefined}
                  onClickCapture={() => setTried(true)}
                >
                  <div className="news-caption">{t('news.simulation')}</div>
                  <demo.Example />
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
                  {t(demo.link)}
                  <IconArrowUpRight aria-hidden="true" />
                </Button>
              </>
            )}
          </MotionDiv>
        )}
        <footer className="news-footer">
          {tour && (
            <Button type="button" variant="ghost" onClick={() => go(page - 1)}>
              <IconArrowLeft aria-hidden="true" />
              {t('onboarding.back')}
            </Button>
          )}
          <div className="news-actions">
            {showcase && !tour && tryTour && (
              <Button type="button" variant="ghost" onClick={() => go(tours.indexOf(tryTour) + 1)}>
                {t('news.tryIt')}
              </Button>
            )}
            {!last && !(showcase && !tour) && (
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
            <Button
              type="button"
              onClick={() => (last || (showcase && !tour) ? setOpen(false) : go(page + 1))}
            >
              {t(last || (showcase && !tour) ? 'news.done' : tour ? 'news.next' : 'news.start')}
              {!last && !(showcase && !tour) && <IconArrowRight aria-hidden="true" />}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
