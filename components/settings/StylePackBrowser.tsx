import { useT } from '../../lib/i18n';
import { Button } from '@/components/ui/button';
import { IconArrowLeft as ArrowLeft, IconPhotoFilled as MediaImage } from '@tabler/icons-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { previewImageUrl } from '../../services/studio-api/extensions';
import type { StylePackPreviewResponse } from '../../packages/shared/src/extensions';
import { getPackIcon } from '../recipes/stylePackIcons';

/** A pack the browser can show, installed or published by a remote source. */
export interface BrowsablePack {
  key: string;
  packId: string;
  /** Generic Studio icon key declared by the extension manifest or release index. */
  icon?: string;
  /** Pack version; a new release gets a fresh preview. */
  version: string;
  title: string;
  subtitle: string;
  loadPreview: () => Promise<StylePackPreviewResponse>;
}

// Previews are small and change only with a new pack version, so one fetch per version per session.
const previewCache = new Map<string, Promise<StylePackPreviewResponse>>();

const previewCacheKey = (pack: BrowsablePack) => `${pack.key}@${pack.version}`;

function loadCachedPreview(pack: BrowsablePack) {
  const key = previewCacheKey(pack);
  let pending = previewCache.get(key);
  if (!pending) {
    pending = pack.loadPreview();
    previewCache.set(key, pending);
    pending.catch(() => previewCache.delete(key));
  }
  return pending;
}

type PreviewState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; value: StylePackPreviewResponse }
  | { status: 'error'; message: string };

/** Loads a pack preview once the element scrolls into view, or right away when `eager`. */
function usePackPreview(pack: BrowsablePack, eager = false) {
  const ref = useRef<HTMLElement | null>(null);
  const [state, setState] = useState<PreviewState>({ status: 'idle' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      setState({ status: 'loading' });
      loadCachedPreview(pack)
        .then((value) => !cancelled && setState({ status: 'ready', value }))
        .catch(
          (reason: unknown) =>
            !cancelled &&
            setState({
              status: 'error',
              message: reason instanceof Error ? reason.message : String(reason),
            }),
        );
    };
    if (eager || !ref.current || typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      load();
    });
    observer.observe(ref.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [eager, pack, attempt]);

  const retry = () => {
    previewCache.delete(previewCacheKey(pack));
    setAttempt((value) => value + 1);
  };

  return { ref, state, retry };
}

function PackCover({
  pack,
  onOpen,
  compact,
}: {
  pack: BrowsablePack;
  onOpen: () => void;
  compact: boolean;
}) {
  const { t } = useT();
  const { ref, state } = usePackPreview(pack);
  const cover =
    state.status === 'ready' && state.value.preview.cover
      ? previewImageUrl(state.value.imageBase, state.value.preview.cover)
      : null;
  return (
    <Button
      variant="ghost"
      ref={(element) => {
        ref.current = element;
      }}
      type="button"
      onClick={onOpen}
      aria-label={t('settings.packs.open', { name: pack.title })}
      data-pack-cover={compact ? 'compact' : 'grid'}
      className={`studio-list-row group grid w-full min-w-0 h-auto overflow-hidden text-left ${compact ? 'grid-cols-[56px_minmax(0,1fr)] items-center gap-(--space-2) p-(--space-2)' : 'grid-cols-1 content-start p-0'}`}
    >
      <span
        className={`relative block overflow-hidden bg-[color:var(--wb-well)] ${compact ? 'size-14 rounded-[var(--wb-radius)]' : 'aspect-[4/3]'}`}
      >
        {cover ? (
          <img
            src={cover}
            alt=""
            loading="lazy"
            className="size-full object-cover transition-transform duration-200 motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <span className="grid size-full place-items-center text-[color:var(--wb-muted)]">
            <MediaImage width={22} height={22} />
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-start gap-(--space-2) px-(--space-3) py-(--space-2)">
        <span className="mt-0.5 shrink-0 text-[color:var(--wb-muted)]">
          {getPackIcon(
            pack.packId,
            16,
            pack.icon ?? (state.status === 'ready' ? state.value.preview.icon : undefined),
          )}
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className="whitespace-normal [overflow-wrap:anywhere] text-sm font-semibold">
            {pack.title}
          </span>
          <span className="whitespace-normal [overflow-wrap:anywhere] text-xs studio-muted">
            {pack.subtitle}
          </span>
        </span>
      </span>
    </Button>
  );
}

export function PackCoverGrid({
  packs,
  onOpen,
  compact = false,
}: {
  packs: readonly BrowsablePack[];
  compact?: boolean;
  onOpen: (pack: BrowsablePack) => void;
}) {
  return (
    <div
      className={
        compact
          ? 'grid gap-(--space-2)'
          : 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-(--space-2)'
      }
    >
      {packs.map((pack) => (
        <PackCover key={pack.key} pack={pack} compact={compact} onOpen={() => onOpen(pack)} />
      ))}
    </div>
  );
}

/** One pack's description, categories and sample cards, with install or remove actions. */
export function PackDetail({
  pack,
  actions,
  onBack,
}: {
  pack: BrowsablePack;
  actions?: ReactNode;
  onBack: () => void;
}) {
  const { t } = useT();
  const { state, retry } = usePackPreview(pack, true);
  const preview = state.status === 'ready' ? state.value.preview : null;
  return (
    <section
      className="grid gap-(--space-3) [overflow-wrap:anywhere]"
      aria-label={t('settings.packs.preview', { name: pack.title })}
    >
      <div className="flex flex-wrap items-center justify-between gap-(--space-3)">
        <Button
          variant="secondary"
          type="button"
          onClick={onBack}
          className=" flex items-center gap-(--space-2) px-(--space-3)"
        >
          <ArrowLeft width={14} height={14} />
          {t('settings.packs.back')}
        </Button>
        {actions ? <div className="flex flex-wrap gap-(--space-2)">{actions}</div> : null}
      </div>
      <div>
        <h3 className="flex items-center gap-(--space-2) text-base font-semibold">
          <span className="shrink-0 text-[color:var(--wb-muted)]">
            {getPackIcon(pack.packId, 18, pack.icon ?? preview?.icon)}
          </span>
          <span>{pack.title}</span>
        </h3>
        <p className="text-xs studio-muted">{pack.subtitle}</p>
        {preview?.description ? (
          <p className="mt-(--space-2) text-sm">{preview.description}</p>
        ) : null}
        {preview?.tags?.length ? (
          <ul className="mt-(--space-2) flex flex-wrap gap-1" aria-label={t('viewer.details.tags')}>
            {preview.tags.map((tag) => (
              <li key={tag} className="studio-list-row px-1.5 py-0.5 text-[11px] studio-muted">
                {tag}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {state.status === 'loading' || state.status === 'idle' ? (
        <p className="text-xs studio-muted">{t('styleCatalog.loadingPreview')}</p>
      ) : null}
      {state.status === 'error' ? (
        <div className="flex flex-wrap items-center gap-(--space-2)">
          <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
            {state.message}
          </p>
          <Button
            variant="secondary"
            type="button"
            onClick={retry}
            aria-label={t('settings.packs.retry', { name: pack.title })}
            className=" px-(--space-3)"
          >
            {t('viewer.retry')}
          </Button>
        </div>
      ) : null}
      {preview ? (
        <>
          <ul className="flex flex-wrap gap-1.5" aria-label={t('settings.packs.categories')}>
            {preview.categories.map((category) => (
              <li key={category.name} className="studio-list-row px-(--space-2) py-1 text-xs">
                {category.name.replace(/^\d+\.\s*/, '')}{' '}
                <span className="studio-muted">{category.presetCount}</span>
              </li>
            ))}
          </ul>
          <ul
            className="grid grid-cols-3 gap-(--space-2) sm:grid-cols-4"
            aria-label={t('settings.packs.sample')}
          >
            {preview.samples.map((sample) => (
              <li key={sample.presetId} className="grid gap-1">
                <img
                  src={previewImageUrl(
                    state.status === 'ready' ? state.value.imageBase : '',
                    sample.image,
                  )}
                  alt={sample.name}
                  loading="lazy"
                  className="aspect-[3/4] w-full rounded-[var(--wb-radius)] object-cover"
                />
                <span className="text-[11px] leading-tight studio-muted">{sample.name}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
