import type { WizardMessageKey } from '../../i18n';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  IconCheck as Check,
  IconCopy as Copy,
  IconExternalLink as ExternalLink,
  IconPencilFilled as PencilLine,
  IconPlus as Plus,
  IconTagFilled as Tag,
} from '@tabler/icons-react';
import { requestStudioOpen } from '../../../../hooks/useStudioOpenRequest';
import { formatNumber, formatPercent, useT } from '../../../../lib/i18n';
import {
  getInstalledStylePacksVersion,
  subscribeInstalledStylePacks,
} from '../../../../lib/installedStylePacks';
import {
  getCatalogImageDetail,
  organizeCatalogImages,
} from '../../../../services/studio-api/catalog';
import type { PixelMapsResult } from '../../lib/measure/maps';
import { histogramBands } from '../../lib/measure/pixels';
import { cozyGeneration } from '../../services/cozyGeneration';
import { useAnalysisStore } from '../../store/analysisStore';
import { useCompareStore } from '../../store/compareStore';
import { toImageHashtag } from '../../../shared/src/catalogTags';
import { useReportFocus } from '../../store/reportFocus';
import type { Session } from '../../types';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { SaveAsStyleButton } from '../SaveAsStyleButton';
import { Button } from '../ui/Button';
import { findClosestInstalledStyles, type ClosestStyleMatch } from './closestStyles';
import { CameraCard } from './charts/CameraCard';
import {
  comparePalettes,
  DELTA_LEVEL_CLASS,
  deltaLevel,
  FULL_BAR_DELTA_E,
} from './charts/comparePalettes';
import { LightDiagram } from './charts/LightDiagram';
import { LightHistogram } from './charts/LightHistogram';
import { MeasuredBadge } from './charts/MeasuredBadge';
import { PaletteChart } from './charts/PaletteChart';

/** 640×480 reads 4:3; a size without a short ratio reads as width to one, such as 1.34:1. */
function ratioFromSize(width?: number, height?: number): string {
  if (!width || !height) return '—';
  let a = Math.round(width);
  let b = Math.round(height);
  while (b) [a, b] = [b, a % b];
  const w = Math.round(width) / a;
  const h = Math.round(height) / a;
  return w <= 32 && h <= 32
    ? `${w}:${h}`
    : `${formatNumber(width / height, { maximumFractionDigits: 2 })}:1`;
}

export type BreakdownCardId =
  | 'palette'
  | 'composition'
  | 'light'
  | 'medium'
  | 'closest-styles'
  | 'reconstructed'
  | 'tags'
  | 'notan'
  | 'edges'
  | 'facts'
  | 'depth'
  | 'perspective'
  | 'balance'
  | 'camera'
  | 'style-dna'
  | 'recreate'
  | 'characters'
  | 'quality'
  | 'evolution';

interface BreakdownBoardProps {
  session: Session;
  maps: PixelMapsResult | null;
  activeBitmapMode: 'none' | 'notan3' | 'notan5' | 'edges' | 'palette';
  onSelectBitmapMode: (
    mode: 'none' | 'notan3' | 'notan5' | 'edges' | 'palette',
    hex?: string,
  ) => void;
  activeOverlayLayers: Record<string, boolean>;
  onToggleOverlayLayer: (layer: string) => void;
  onJumpToTab: (tab: 'prompts' | 'pieces' | 'compare') => void;
}

const JUMP_CHIPS: Array<{ id: BreakdownCardId; label: WizardMessageKey }> = [
  { id: 'palette', label: 'promptWizard.sheet.palette' },
  { id: 'composition', label: 'promptWizard.sheet.composition' },
  { id: 'light', label: 'promptWizard.sheet.light' },
  { id: 'medium', label: 'promptWizard.report.jump.medium' },
  { id: 'closest-styles', label: 'promptWizard.report.jump.styles' },
  { id: 'reconstructed', label: 'promptWizard.report.jump.reconstructed' },
  { id: 'tags', label: 'promptWizard.report.jump.tags' },
  { id: 'notan', label: 'promptWizard.report.jump.notan' },
  { id: 'edges', label: 'promptWizard.report.jump.edges' },
  { id: 'facts', label: 'promptWizard.report.jump.facts' },
  { id: 'depth', label: 'promptWizard.report.jump.depth' },
  { id: 'perspective', label: 'promptWizard.report.jump.perspective' },
  { id: 'balance', label: 'promptWizard.report.jump.balance' },
  { id: 'camera', label: 'promptWizard.sheet.camera' },
  { id: 'style-dna', label: 'promptWizard.report.jump.dna' },
  { id: 'recreate', label: 'promptWizard.report.jump.recreate' },
  { id: 'characters', label: 'promptWizard.report.jump.characters' },
  { id: 'quality', label: 'promptWizard.report.jump.quality' },
  { id: 'evolution', label: 'promptWizard.report.jump.evolution' },
];

function AgentSkeleton({ label }: { label: string }) {
  const { t } = useT();
  return (
    <div
      className="space-y-2 py-1"
      aria-label={t('promptWizard.report.analyzingSection', { section: label })}
    >
      <div className="h-3 w-2/3 animate-pulse rounded bg-app-inset" />
      <div className="h-3 w-full animate-pulse rounded bg-app-inset" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-app-inset" />
    </div>
  );
}

function CropThumbnail({ src, box }: { src: string; box: number[] }) {
  const [cropUrl, setCropUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!src || box.length < 4) return;
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      const [ymin, xmin, ymax, xmax] = box;
      const sx = Math.max(0, (xmin / 1000) * img.naturalWidth);
      const sy = Math.max(0, (ymin / 1000) * img.naturalHeight);
      const sw = Math.max(8, ((xmax - xmin) / 1000) * img.naturalWidth);
      const sh = Math.max(8, ((ymax - ymin) / 1000) * img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 128, 128);
      setCropUrl(canvas.toDataURL('image/webp', 0.85));
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src, box]);

  if (!cropUrl) return <div className="h-16 w-16 shrink-0 animate-pulse rounded-md bg-app-inset" />;
  return (
    <img
      src={cropUrl}
      alt=""
      className="h-16 w-16 shrink-0 rounded-md object-cover border border-app-line"
    />
  );
}

export function BreakdownBoard({
  session,
  maps,
  activeBitmapMode,
  onSelectBitmapMode,
  activeOverlayLayers,
  onToggleOverlayLayer,
  onJumpToTab,
}: BreakdownBoardProps) {
  const { t } = useT();
  const isAnalyzingSession = useAnalysisStore(
    (state) => state.isAnalyzing && state.analysisSessionId === session.id,
  );
  const focusElement = useReportFocus((state) => state.focusElement);
  const clearFocus = useReportFocus((state) => state.clearFocus);

  const [hoveredFocusCard, setHoveredFocusCard] = useState<BreakdownCardId | null>(null);
  const [closestStyles, setClosestStyles] = useState<ClosestStyleMatch[]>([]);
  const [stylesLoading, setStylesLoading] = useState(false);
  /** The hashtags the person keeps in the confirm step; null while it is closed. */
  const [tagSelection, setTagSelection] = useState<ReadonlySet<string> | null>(null);
  const [tagApplyBusy, setTagApplyBusy] = useState(false);
  const [tagApplyStatus, setTagApplyStatus] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [promptModeChoice, setPromptModeChoice] = useState(false);
  const [styleMixStatus, setStyleMixStatus] = useState<string | null>(null);
  const packsVersion = useSyncExternalStore(
    subscribeInstalledStylePacks,
    getInstalledStylePacksVersion,
    getInstalledStylePacksVersion,
  );

  const va = session.visualAnalysis;
  const measured = session.measured;
  const sc = session.sceneComposition;
  const media = session.media;

  // Ranks again only for another session, a new analysis, a measured palette or a change
  // of installed packs, not on every session patch.
  const analyzedAt = session.analysisProvenance?.analyzedAt;
  const hasMeasuredPalette = Boolean(measured?.palette.length);
  useEffect(() => {
    let active = true;
    if (!session.isAnalyzed || !va) {
      setClosestStyles([]);
      setStylesLoading(false);
      return;
    }
    setStylesLoading(true);
    void findClosestInstalledStyles(session, 6)
      .then((matches) => {
        if (active) setClosestStyles(matches);
      })
      .finally(() => {
        if (active) setStylesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.id, session.isAnalyzed, analyzedAt, hasMeasuredPalette, packsVersion]);

  const waitingAgent = isAnalyzingSession && !va;
  const primaryResult = session.results[0];
  const reconstructedText =
    primaryResult?.contentT2I || primaryResult?.content || va?.recreatePack?.short_prompt || '';

  // Flatten all Cozy receipts on this session for #19 Evolution
  const evolutionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of session.results) {
      for (const link of r.cozyGenerations ?? []) {
        for (const id of link.catalogImageIds ?? []) ids.add(id);
      }
    }
    for (const el of session.elements ?? []) {
      for (const link of el.generations ?? []) {
        for (const id of link.catalogImageIds ?? []) ids.add(id);
      }
    }
    return [...ids];
  }, [session.results, session.elements]);

  const [evolutionThumbs, setEvolutionThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    if (evolutionIds.length === 0) return;
    let active = true;
    void Promise.allSettled(
      evolutionIds.slice(0, 12).map(async (id) => {
        const img = await cozyGeneration.image(id);
        return [id, img.thumbnailUrl || img.publicUrl] as const;
      }),
    ).then((results) => {
      if (!active) return;
      const map: Record<string, string> = {};
      for (const res of results) {
        if (res.status === 'fulfilled') map[res.value[0]] = res.value[1];
      }
      setEvolutionThumbs(map);
    });
    return () => {
      active = false;
    };
  }, [evolutionIds]);

  // Each generated image's palette ΔE against the reference, measured in the browser.
  const measureById = useCompareStore((state) => state.measureById);
  const measuredImages = useCompareStore((state) => state.images);
  const shownEvolutionIds = useMemo(() => evolutionIds.slice(0, 8), [evolutionIds]);
  useEffect(() => {
    if (!hasMeasuredPalette || shownEvolutionIds.length === 0) return;
    let active = true;
    void (async () => {
      // One at a time: each read decodes a full image.
      for (const id of shownEvolutionIds) {
        if (!active) return;
        await measureById(id);
      }
    })();
    return () => {
      active = false;
    };
  }, [hasMeasuredPalette, shownEvolutionIds, measureById]);
  const evolutionDeltas = useMemo(() => {
    const deltas: Record<string, number> = {};
    if (!measured?.palette.length) return deltas;
    for (const id of shownEvolutionIds) {
      const palette = measuredImages[id]?.measured?.palette;
      if (palette?.length) deltas[id] = comparePalettes(measured.palette, palette).overall;
    }
    return deltas;
  }, [measured?.palette, measuredImages, shownEvolutionIds]);

  const bands = useMemo(
    () => (measured?.histogram?.length ? histogramBands(measured.histogram) : null),
    [measured?.histogram],
  );

  const depthGroups = useMemo(() => {
    const nodes = va?.sceneGraph?.nodes ?? [];
    return {
      foreground: nodes.filter(
        (n) => n.role === 'foreground' || n.role === 'subject' || n.role === 'prop',
      ),
      midground: nodes.filter((n) => n.role === 'midground'),
      background: nodes.filter((n) => n.role === 'background' || n.role === 'atmospheric'),
    };
  }, [va?.sceneGraph?.nodes]);

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    for (const tag of session.detectedTags ?? []) if (tag.trim()) tags.add(tag.trim());
    for (const node of va?.sceneGraph?.nodes ?? [])
      if (node.label.trim()) tags.add(node.label.trim());
    return [...tags].slice(0, 24);
  }, [session.detectedTags, va?.sceneGraph?.nodes]);
  // Library tags are hashtags; a label such as "red umbrella" becomes "red-umbrella".
  const libraryTags = useMemo(
    () => [...new Set(allTags.map(toImageHashtag).filter((tag): tag is string => Boolean(tag)))],
    [allTags],
  );

  const applyTagsToCatalog = async () => {
    const tags = libraryTags.filter((tag) => tagSelection?.has(tag));
    if (!media?.catalogImageId || tags.length === 0) return;
    setTagApplyBusy(true);
    setTagApplyStatus(null);
    try {
      const detail = await getCatalogImageDetail(media.catalogImageId);
      const workspaceId = detail.workspaceId || 'default';
      await organizeCatalogImages({
        source: 'ui',
        workspaceId,
        imageIds: [media.catalogImageId],
        addTags: tags,
      });
      setTagApplyStatus(t('promptWizard.report.tags.applied', { count: tags.length }));
      setTagSelection(null);
    } catch (error) {
      setTagApplyStatus(
        error instanceof Error && error.message
          ? error.message
          : t('promptWizard.report.tags.failed'),
      );
    } finally {
      setTagApplyBusy(false);
    }
  };

  /** Adds one installed preset as a style slot in Create; the prompt and references stay. */
  const addStyleToCreate = (packId: string, presetId: string) => {
    setStyleMixStatus(
      requestStudioOpen({ kind: 'style', packId, presetId })
        ? null
        : t('promptWizard.generate.error.createUnavailable'),
    );
  };

  const sendToCreate = async (mode: 'replace' | 'append') => {
    setPromptModeChoice(false);
    const urls =
      media?.mimeType.startsWith('image/') && !media.catalogImageId
        ? [await cozyGeneration.importReference(media)]
        : [];
    const referenceIds = media?.catalogImageId ? [media.catalogImageId] : [];
    requestStudioOpen({
      kind: 'create',
      prompt: reconstructedText,
      referenceIds,
      referenceUrls: urls,
      mode,
    });
  };

  const scrollToCard = (id: BreakdownCardId) => {
    document
      .getElementById(`pw-card-${id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setHoveredFocusCard(id);
    window.setTimeout(() => setHoveredFocusCard((cur) => (cur === id ? null : cur)), 1400);
  };

  const cardClass = (id: BreakdownCardId) =>
    `studio-surface wizard-card p-4 space-y-3 transition-[box-shadow,border-color] ${
      hoveredFocusCard === id ? 'ring-2 ring-[color:var(--wb-accent)]' : ''
    }`;

  const lighting = va?.lighting;
  const hasLightAngles =
    lighting?.direction_deg !== undefined || lighting?.elevation_deg !== undefined;
  const surfaces = va?.surfaces ?? [];
  const crops = va?.crops ?? [];
  const dna = va?.transferableStyle;

  const phraseLinks: Array<{ label: string; card: BreakdownCardId; text?: string }> = [
    ...(dna?.color_and_tone
      ? [
          {
            label: t('promptWizard.report.colorTone'),
            card: 'palette' as const,
            text: dna.color_and_tone,
          },
        ]
      : []),
    ...(dna?.lighting_and_shadow
      ? [
          {
            label: t('promptWizard.report.lighting'),
            card: 'light' as const,
            text: dna.lighting_and_shadow,
          },
        ]
      : []),
    ...(dna?.camera_and_composition
      ? [
          {
            label: t('promptWizard.report.cameraFraming'),
            card: 'camera' as const,
            text: dna.camera_and_composition,
          },
        ]
      : []),
    ...(dna?.texture_and_material
      ? [
          {
            label: t('promptWizard.report.textureMaterial'),
            card: 'medium' as const,
            text: dna.texture_and_material,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {/* One row that scrolls sideways: 19 jumps used to wrap into up to five rows. */}
      <nav
        aria-label={t('promptWizard.report.sections')}
        className="wizard-scroll-fade -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]"
      >
        {JUMP_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => scrollToCard(chip.id)}
            className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition-colors ${
              hoveredFocusCard === chip.id
                ? 'border-transparent bg-accent-tint text-app-text'
                : 'border-app-line bg-app-inset text-app-muted hover:text-app-text'
            }`}
          >
            {t(chip.label)}
          </button>
        ))}
      </nav>

      {/* Cards flow down as many columns as the board has room for, so a short card leaves no
          hole beside a tall one. */}
      <div className="columns-[22rem] gap-4 [&>*]:mb-4 [&>*]:break-inside-avoid">
        {/* 1. Color palette + region highlight */}
        <article id="pw-card-palette" className={cardClass('palette')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.palette')}
            </h3>
            <MeasuredBadge kind={measured?.palette.length ? 'measured' : 'estimated'} />
          </header>
          {/* The card header carries the badge. Region highlight lives once, in the strip under
              the image it changes. */}
          <PaletteChart bare measured={measured} agentPalette={va?.palette} />
        </article>

        {/* 2. Composition & lines */}
        <article id="pw-card-composition" className={cardClass('composition')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.composition')}
            </h3>
            <MeasuredBadge kind="estimated" confidence={va?.composition?.confidence} />
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.sheet.composition')} />
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['thirds', t('promptWizard.sheet.layers.thirds')],
                    ['golden', t('promptWizard.report.layers.phiGrid')],
                    ['diagonals', t('promptWizard.report.layers.diagonals')],
                    ['cross', t('promptWizard.report.layers.cross')],
                    ['focal', t('promptWizard.sheet.layers.focal')],
                    ['guides', t('promptWizard.report.layers.guides')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={Boolean(activeOverlayLayers[key])}
                    onClick={() => onToggleOverlayLayer(key)}
                    className={`rounded border px-2 py-1 text-xs ${
                      activeOverlayLayers[key]
                        ? 'border-transparent bg-accent-tint text-app-text'
                        : 'border-app-line bg-app-inset text-app-muted hover:text-app-text'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {sc ? (
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  {sc.framing && (
                    <div>
                      <dt className="text-[11px] text-app-muted">
                        {t('promptWizard.sheet.camera.framing')}
                      </dt>
                      <dd className="text-app-text">{sc.framing}</dd>
                    </div>
                  )}
                  {sc.geometry && (
                    <div>
                      <dt className="text-[11px] text-app-muted">
                        {t('promptWizard.report.geometry')}
                      </dt>
                      <dd className="text-app-text">{sc.geometry}</dd>
                    </div>
                  )}
                  {va?.composition?.rule && (
                    <div>
                      <dt className="text-[11px] text-app-muted">
                        {t('promptWizard.report.rule')}
                      </dt>
                      <dd className="capitalize text-app-text">
                        {va.composition.rule.replace(/_/g, ' ')}
                      </dd>
                    </div>
                  )}
                </dl>
              ) : (
                <p className="text-xs text-app-muted">
                  {t('promptWizard.report.inspectComposition')}
                </p>
              )}
            </>
          )}
        </article>

        {/* 3. Light & shadow */}
        <article id="pw-card-light" className={cardClass('light')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.lighting')}
            </h3>
            {/* The histogram (measured) and the light diagram (estimated) carry their own badge. */}
            {!measured?.histogram?.length && !hasLightAngles ? (
              <MeasuredBadge kind="estimated" confidence={lighting?.confidence} />
            ) : null}
          </header>
          {measured?.histogram?.length ? <LightHistogram histogram={measured.histogram} /> : null}
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.sheet.light')} />
          ) : lighting ? (
            <div className="space-y-2 text-xs">
              {hasLightAngles ? (
                <LightDiagram
                  directionDeg={lighting.direction_deg}
                  elevationDeg={lighting.elevation_deg}
                  temperatureK={lighting.temperature_k}
                  confidence={lighting.confidence}
                />
              ) : null}
              <dl className="grid grid-cols-2 gap-1.5 rounded-lg bg-app-inset p-2">
                {lighting.contrast && (
                  <div>
                    <dt className="text-2xs text-app-muted">{t('promptWizard.report.contrast')}</dt>
                    <dd className="font-medium text-app-text">{lighting.contrast}</dd>
                  </div>
                )}
                {lighting.falloff && (
                  <div>
                    <dt className="text-2xs text-app-muted">{t('promptWizard.report.falloff')}</dt>
                    <dd className="font-medium text-app-text">{lighting.falloff}</dd>
                  </div>
                )}
                {lighting.global_illumination && (
                  <div>
                    <dt className="text-2xs text-app-muted">
                      {t('promptWizard.report.illumination')}
                    </dt>
                    <dd className="font-medium text-app-text">{lighting.global_illumination}</dd>
                  </div>
                )}
                {typeof lighting.temperature_k === 'number' && (
                  <div>
                    <dt className="text-2xs text-app-muted">
                      {t('promptWizard.report.temperature')}
                    </dt>
                    <dd className="font-mono font-medium text-app-text">
                      {lighting.temperature_k}K
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          ) : null}
        </article>

        {/* 4. Medium, technique, surfaces & crops */}
        <article id="pw-card-medium" className={cardClass('medium')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.medium')}
            </h3>
            <MeasuredBadge kind="estimated" />
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.medium')} />
          ) : (
            <div className="space-y-3 text-xs">
              {va?.aesthetic && (
                <div className="space-y-1">
                  <div className="font-semibold text-app-text">
                    {[va.aesthetic.primary_style, va.aesthetic.fusion_technique]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {va.aesthetic.influences?.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {va.aesthetic.influences.slice(0, 6).map((inf) => (
                        <span
                          key={inf}
                          className="rounded bg-app-inset px-1.5 py-0.5 text-[11px] text-app-muted"
                        >
                          {inf}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {surfaces.length > 0 && (
                <ul className="space-y-1.5">
                  {surfaces.slice(0, 4).map((surf) => (
                    <li
                      key={`${surf.material}:${surf.finish}:${surf.roughness}:${surf.metalness}`}
                      className="flex items-center justify-between gap-2 rounded bg-app-inset px-2 py-1"
                    >
                      <span className="truncate font-medium text-app-text">
                        {surf.material} ·{' '}
                        <span className="font-normal text-app-muted">{surf.finish}</span>
                      </span>
                      <span className="shrink-0 font-mono text-2xs text-app-muted">
                        R {formatPercent(surf.roughness * 100)} · M{' '}
                        {formatPercent(surf.metalness * 100)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {crops.length > 0 && media?.previewUrl && (
                <div className="space-y-1.5 border-t border-app-line pt-2">
                  <div className="text-[11px] font-medium text-app-muted">
                    {t('promptWizard.report.textureCrops')}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {crops.slice(0, 4).map((crop) => (
                      <div
                        key={crop.id}
                        className="flex items-center gap-2 rounded border border-app-line bg-app-inset p-1.5"
                      >
                        <CropThumbnail src={media.previewUrl} box={crop.box_2d} />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-app-text">
                            {crop.label}
                          </div>
                          <div className="line-clamp-2 text-2xs text-app-muted">
                            {crop.isolated_prompt}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </article>

        {/* 5. Closest installed styles */}
        <article id="pw-card-closest-styles" className={cardClass('closest-styles')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.styles')}
            </h3>
            <span className="text-[11px] text-app-muted">
              {t('promptWizard.report.matches', { count: closestStyles.length })}
            </span>
          </header>
          {waitingAgent || stylesLoading ? (
            <AgentSkeleton label={t('promptWizard.report.jump.styles')} />
          ) : closestStyles.length === 0 ? (
            <p className="text-xs text-app-muted">{t('promptWizard.report.noMatches')}</p>
          ) : (
            // Columns follow the card's width, not the window's: names stay readable in 3 columns.
            <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
              {closestStyles.map(({ preset, matchedTerms, paletteDeltaE }) => (
                <div
                  key={preset.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-app-line bg-app-inset p-2 text-xs"
                >
                  {/* A long name is cut on the card; the tooltip keeps all of it. */}
                  <div
                    className="flex items-center gap-2"
                    data-tooltip={[preset.name, preset.packName, matchedTerms.join(', ')]
                      .filter(Boolean)
                      .join('\n')}
                  >
                    {preset.defaultImage ? (
                      <img
                        src={preset.defaultImage}
                        alt=""
                        className="size-10 shrink-0 rounded object-cover"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-app-text">{preset.name}</div>
                      <div className="truncate text-2xs text-app-muted">
                        {[
                          preset.packName,
                          matchedTerms.join(', '),
                          typeof paletteDeltaE === 'number'
                            ? t('promptWizard.report.deltaE', {
                                value: paletteDeltaE.toFixed(3),
                              })
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      className="h-7 flex-1 px-2 text-[11px]"
                      onClick={() => addStyleToCreate(preset.packId, preset.id)}
                      title={t('promptWizard.report.closest.addHint')}
                    >
                      <Plus className="size-3" /> {t('promptWizard.report.closest.add')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => requestStudioOpen({ kind: 'styles', query: preset.name })}
                      aria-label={t('promptWizard.report.openStyle', { name: preset.name })}
                    >
                      <ExternalLink className="size-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {styleMixStatus && (
            <p role="alert" className="text-[11px] text-app-danger">
              {styleMixStatus}
            </p>
          )}
        </article>

        {/* 6. Reconstructed prompt & phrase links */}
        <article id="pw-card-reconstructed" className={cardClass('reconstructed')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.reconstructed')}
            </h3>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => onJumpToTab('prompts')}
            >
              {t('promptWizard.report.allPrompts')}
            </Button>
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.reconstructed')} />
          ) : reconstructedText ? (
            <div className="space-y-2.5">
              <p className="line-clamp-4 text-xs leading-relaxed text-app-text">
                {reconstructedText}
              </p>
              {phraseLinks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {phraseLinks.map((link) => (
                    <button
                      key={link.label}
                      type="button"
                      onMouseEnter={() => setHoveredFocusCard(link.card)}
                      onMouseLeave={() => setHoveredFocusCard(null)}
                      onClick={() => scrollToCard(link.card)}
                      title={link.text}
                      className="rounded border border-app-line bg-app-inset px-2 py-0.5 text-[11px] text-app-muted hover:border-[color:var(--wb-accent)] hover:text-app-text"
                    >
                      {link.label} →
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => {
                    void navigator.clipboard?.writeText(reconstructedText);
                    setCopiedPrompt(true);
                    window.setTimeout(() => setCopiedPrompt(false), 1500);
                  }}
                >
                  {copiedPrompt ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  <span>
                    {copiedPrompt ? t('promptWizard.report.copied') : t('promptWizard.report.copy')}
                  </span>
                </Button>
                {promptModeChoice ? (
                  <div className="flex items-center gap-1 rounded border border-app-line bg-app-inset p-0.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void sendToCreate('replace')}
                    >
                      {t('promptWizard.report.replace')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void sendToCreate('append')}
                    >
                      {t('promptWizard.report.append')}
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => setPromptModeChoice(true)}
                  >
                    <PencilLine className="size-3.5" />
                    <span>{t('promptWizard.report.sendToCreate')}</span>
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-app-muted">{t('promptWizard.report.analyzeFirst')}</p>
          )}
        </article>

        {/* 7. Subjects & objects as tags + apply to Library */}
        <article id="pw-card-tags" className={cardClass('tags')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.tags')}
            </h3>
            <span className="text-[11px] text-app-muted">{allTags.length}</span>
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.tags')} />
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((tag) => {
                  const element = (session.elements ?? []).find(
                    (el) => el.label.toLowerCase() === tag.toLowerCase(),
                  );
                  return (
                    <button
                      key={tag}
                      type="button"
                      onMouseEnter={() =>
                        element && focusElement(session.id, element.id, 'elements')
                      }
                      onMouseLeave={() => clearFocus()}
                      onClick={() => element && focusElement(session.id, element.id, 'elements')}
                      className={`rounded-md border px-2 py-0.5 text-xs ${
                        element?.box_2d
                          ? 'border-transparent bg-accent-tint/50 text-app-text'
                          : 'border-app-line bg-app-inset text-app-muted'
                      }`}
                    >
                      #{tag}
                    </button>
                  );
                })}
              </div>
              {media?.catalogImageId && libraryTags.length > 0 && (
                <div className="border-t border-app-line pt-2">
                  {tagSelection ? (
                    <div className="space-y-2 rounded-lg bg-app-inset p-2 text-xs">
                      <p className="text-app-muted">
                        {t('promptWizard.report.tags.confirm', { count: tagSelection.size })}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {libraryTags.map((tag) => {
                          const kept = tagSelection.has(tag);
                          return (
                            <button
                              key={tag}
                              type="button"
                              aria-pressed={kept}
                              disabled={tagApplyBusy}
                              onClick={() =>
                                setTagSelection((current) => {
                                  const next = new Set(current);
                                  if (kept) next.delete(tag);
                                  else next.add(tag);
                                  return next;
                                })
                              }
                              className={`rounded-md border border-app-line px-2 py-0.5 text-xs ${
                                kept
                                  ? 'bg-accent-tint text-app-text'
                                  : 'bg-app-surface text-app-muted line-through'
                              }`}
                            >
                              #{tag}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          disabled={tagApplyBusy || tagSelection.size === 0}
                          onClick={() => void applyTagsToCatalog()}
                        >
                          {tagApplyBusy
                            ? t('promptWizard.report.tags.saving')
                            : t('promptWizard.report.tags.apply', { count: tagSelection.size })}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          disabled={tagApplyBusy}
                          onClick={() => setTagSelection(null)}
                        >
                          {t('promptWizard.analysis.overlay.cancel')}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setTagApplyStatus(null);
                        setTagSelection(new Set(libraryTags));
                      }}
                    >
                      <Tag className="size-3.5" />
                      <span>{t('promptWizard.report.tags.open')}</span>
                    </Button>
                  )}
                  {tagApplyStatus && (
                    <p className="mt-1 text-[11px] text-app-muted">{tagApplyStatus}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </article>

        {/* 8. Value / notan map (measured) */}
        <article id="pw-card-notan" className={cardClass('notan')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.notan')}
            </h3>
            <MeasuredBadge kind="measured" />
          </header>
          <div className="grid grid-cols-2 gap-2">
            {maps ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onSelectBitmapMode(activeBitmapMode === 'notan3' ? 'none' : 'notan3')
                  }
                  aria-pressed={activeBitmapMode === 'notan3'}
                  className={`overflow-hidden rounded-lg border text-left ${activeBitmapMode === 'notan3' ? 'border-transparent bg-accent-tint' : 'border-app-line'}`}
                >
                  <img
                    src={maps.notan3Url}
                    alt={t('promptWizard.report.threeLevels')}
                    className="h-24 w-full object-contain bg-[var(--wb-well)]"
                  />
                  <div className="px-2 py-1 text-[11px] text-app-muted">
                    {t('promptWizard.report.threeTones')}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSelectBitmapMode(activeBitmapMode === 'notan5' ? 'none' : 'notan5')
                  }
                  aria-pressed={activeBitmapMode === 'notan5'}
                  className={`overflow-hidden rounded-lg border text-left ${activeBitmapMode === 'notan5' ? 'border-transparent bg-accent-tint' : 'border-app-line'}`}
                >
                  <img
                    src={maps.notan5Url}
                    alt={t('promptWizard.report.fiveLevels')}
                    className="h-24 w-full object-contain bg-[var(--wb-well)]"
                  />
                  <div className="px-2 py-1 text-[11px] text-app-muted">
                    {t('promptWizard.report.fiveTones')}
                  </div>
                </button>
              </>
            ) : (
              <div className="col-span-2 h-24 animate-pulse rounded bg-app-inset" />
            )}
          </div>
          {bands && (
            <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
              <div className="rounded bg-app-inset px-2 py-1">
                {t('promptWizard.sheet.light.shadows')} {formatPercent(bands.shadows * 100)}
              </div>
              <div className="rounded bg-app-inset px-2 py-1">
                {t('promptWizard.sheet.light.midtones')} {formatPercent(bands.midtones * 100)}
              </div>
              <div className="rounded bg-app-inset px-2 py-1">
                {t('promptWizard.sheet.light.highlights')} {formatPercent(bands.highlights * 100)}
              </div>
            </div>
          )}
        </article>

        {/* 9. Edge & detail density map (measured) */}
        <article id="pw-card-edges" className={cardClass('edges')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.edges')}
            </h3>
            <MeasuredBadge kind="measured" />
          </header>
          {maps ? (
            <button
              type="button"
              onClick={() => onSelectBitmapMode(activeBitmapMode === 'edges' ? 'none' : 'edges')}
              aria-pressed={activeBitmapMode === 'edges'}
              className={`w-full overflow-hidden rounded-lg border text-left ${activeBitmapMode === 'edges' ? 'border-transparent bg-accent-tint' : 'border-app-line'}`}
            >
              <img
                src={maps.edgesUrl}
                alt={t('promptWizard.report.edgeMap')}
                className="h-28 w-full object-contain bg-[var(--wb-well)]"
              />
              <div className="flex items-center justify-between px-2 py-1.5 text-[11px] text-app-muted">
                <span>
                  {t('promptWizard.report.strongEdges')}{' '}
                  {formatPercent(maps.edgeDensityPct, { maximumFractionDigits: 1 })}
                </span>
                <span>{t('promptWizard.report.overlay')}</span>
              </div>
            </button>
          ) : (
            <div className="h-28 animate-pulse rounded bg-app-inset" />
          )}
        </article>

        {/* 10. Measured facts strip */}
        <article id="pw-card-facts" className={cardClass('facts')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.facts')}
            </h3>
            <MeasuredBadge kind="measured" />
          </header>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
            <div className="rounded bg-app-inset p-2">
              <dt className="text-2xs text-app-muted">{t('promptWizard.report.dimensions')}</dt>
              <dd className="font-mono font-semibold text-app-text">
                {media?.width && media?.height
                  ? `${media.width}×${media.height}`
                  : `${measured?.w ?? '—'}×${measured?.h ?? '—'}`}
              </dd>
            </div>
            <div className="rounded bg-app-inset p-2">
              <dt className="text-2xs text-app-muted">{t('promptWizard.report.ratio')}</dt>
              <dd className="font-mono font-semibold text-app-text">
                {media?.aspectRatio ??
                  ratioFromSize(media?.width ?? measured?.w, media?.height ?? measured?.h)}
              </dd>
            </div>
            <div className="rounded bg-app-inset p-2">
              <dt className="text-2xs text-app-muted">{t('promptWizard.report.saturation')}</dt>
              <dd className="font-mono font-semibold text-app-text">
                {measured?.facts
                  ? formatPercent(measured.facts.meanSaturation, { maximumFractionDigits: 1 })
                  : '—'}
              </dd>
            </div>
            <div className="rounded bg-app-inset p-2">
              <dt className="text-2xs text-app-muted">{t('promptWizard.sheet.light.histogram')}</dt>
              <dd className="font-mono font-semibold text-app-text">
                {measured?.facts
                  ? formatPercent(measured.facts.meanBrightness, { maximumFractionDigits: 1 })
                  : '—'}
              </dd>
            </div>
            <div className="rounded bg-app-inset p-2">
              <dt className="text-2xs text-app-muted">{t('promptWizard.report.colorfulness')}</dt>
              <dd className="font-mono font-semibold text-app-text">
                {measured?.facts ? `${measured.facts.colorfulness}` : '—'}
              </dd>
            </div>
            <div className="rounded bg-app-inset p-2">
              <dt className="text-2xs text-app-muted">{t('promptWizard.report.topContrast')}</dt>
              <dd className="font-mono font-semibold text-app-text">
                {measured?.facts?.contrastRatioTopPair
                  ? `${measured.facts.contrastRatioTopPair}:1`
                  : '—'}
              </dd>
            </div>
          </dl>
        </article>

        {/* 11. Depth & planes */}
        <article id="pw-card-depth" className={cardClass('depth')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.depth')}
            </h3>
            <MeasuredBadge kind="estimated" />
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.depth')} />
          ) : (
            <div className="space-y-1.5 text-xs">
              {(
                [
                  [t('promptWizard.report.foreground'), depthGroups.foreground],
                  [t('promptWizard.report.midground'), depthGroups.midground],
                  [t('promptWizard.report.background'), depthGroups.background],
                ] as const
              ).map(([band, items]) => (
                <div key={band} className="rounded bg-app-inset px-2.5 py-1.5">
                  <div className="text-2xs font-semibold uppercase text-app-muted">{band}</div>
                  <div className="mt-0.5 text-app-text">
                    {items.length ? items.map((n) => n.label).join(' · ') : '—'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        {/* 12. Perspective */}
        <article id="pw-card-perspective" className={cardClass('perspective')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.perspective')}
            </h3>
            <MeasuredBadge kind="estimated" />
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.perspective')} />
          ) : (
            <div className="space-y-2 text-xs">
              <p className={sc?.perspective ? 'text-app-text' : 'text-app-muted'}>
                {sc?.perspective || t('promptWizard.report.notReported')}
              </p>
              {typeof sc?.vanishing_points === 'number' && (
                <p className="text-app-muted">
                  {t('promptWizard.report.vanishing')} {sc.vanishing_points}
                </p>
              )}
            </div>
          )}
        </article>

        {/* 13. Visual weight & balance */}
        <article id="pw-card-balance" className={cardClass('balance')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.balance')}
            </h3>
            {typeof va?.aesthetic?.score === 'number' && (
              <span className="font-mono text-xs font-semibold text-app-accent">
                {va.aesthetic.score}/100
              </span>
            )}
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.balance')} />
          ) : (
            <div className="space-y-2 text-xs">
              {sc?.visual_weight_distribution || va?.aesthetic?.visual_balance ? (
                <p className="text-app-text">
                  {sc?.visual_weight_distribution || va?.aesthetic?.visual_balance}
                </p>
              ) : (
                <p className="text-app-muted">{t('promptWizard.report.notReported')}</p>
              )}
              <button
                type="button"
                aria-pressed={Boolean(activeOverlayLayers.weight)}
                onClick={() => onToggleOverlayLayer('weight')}
                className={`rounded border px-2.5 py-1 text-xs ${
                  activeOverlayLayers.weight
                    ? 'border-transparent bg-accent-tint text-app-text'
                    : 'border-app-line bg-app-inset text-app-muted hover:text-app-text'
                }`}
              >
                {t('promptWizard.report.showBalance')}
              </button>
            </div>
          )}
        </article>

        {/* 14. Camera */}
        <article id="pw-card-camera" className={cardClass('camera')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.camera')}
            </h3>
            <MeasuredBadge kind="estimated" confidence={va?.camera?.confidence} />
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.sheet.camera')} />
          ) : va?.camera ? (
            <div className="space-y-2">
              <CameraCard camera={va.camera} />
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-app-muted">
                {va.camera.focus_type && (
                  <span>
                    {t('promptWizard.report.focus')} {va.camera.focus_type}
                  </span>
                )}
                {va.camera.depth_of_field && (
                  <span>
                    {t('promptWizard.report.dof')} {va.camera.depth_of_field}
                  </span>
                )}
                {va.camera.sensor_format && (
                  <span>
                    {t('promptWizard.report.sensor')} {va.camera.sensor_format}
                  </span>
                )}
                {va.camera.film_stock && (
                  <span>
                    {t('promptWizard.report.film')} {va.camera.film_stock}
                  </span>
                )}
                {va.camera.shutter_speed && (
                  <span>
                    {t('promptWizard.report.shutter')} {va.camera.shutter_speed}
                  </span>
                )}
                {va.camera.iso && (
                  <span>{t('promptWizard.report.iso', { value: va.camera.iso })}</span>
                )}
              </div>
            </div>
          ) : null}
        </article>

        {/* 15. Style DNA */}
        <article id="pw-card-style-dna" className={cardClass('style-dna')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.dna')}
            </h3>
            <SaveAsStyleButton session={session} />
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.dna')} />
          ) : dna ? (
            <div className="space-y-2 text-xs">
              <dl className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    [t('promptWizard.report.aesthetic'), dna.aesthetic],
                    [t('promptWizard.report.colorTone'), dna.color_and_tone],
                    [t('promptWizard.report.shadow'), dna.lighting_and_shadow],
                    [t('promptWizard.report.cameraFraming'), dna.camera_and_composition],
                    [t('promptWizard.report.textureMaterial'), dna.texture_and_material],
                    [t('promptWizard.report.subject'), dna.subject_treatment],
                    [t('promptWizard.report.atmosphere'), dna.atmosphere_and_mood],
                    [t('promptWizard.report.rendering'), dna.rendering_and_quality],
                  ] as const
                )
                  .filter(([, val]) => Boolean(val))
                  .map(([label, val]) => (
                    <div key={label} className="rounded bg-app-inset px-2 py-1">
                      <span className="font-semibold text-app-muted">{label}: </span>
                      <span className="text-app-text">{val}</span>
                    </div>
                  ))}
              </dl>
            </div>
          ) : null}
        </article>

        {/* 16. How to recreate */}
        <article id="pw-card-recreate" className={cardClass('recreate')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.recreate')}
            </h3>
            {va?.editRecipe?.software_suggestions?.length ? (
              <span className="text-[11px] text-app-muted">
                {va.editRecipe.software_suggestions.slice(0, 3).join(', ')}
              </span>
            ) : null}
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.recreate')} />
          ) : va?.editRecipe?.steps?.length ? (
            <ol className="space-y-1.5 text-xs">
              {va.editRecipe.steps.map((step, index) => (
                <li
                  key={`${step.tool}:${step.action}:${step.value ?? ''}`}
                  className="rounded bg-app-inset px-2.5 py-1.5"
                >
                  <span className="font-semibold text-app-text">
                    {index + 1}. {step.tool}:{' '}
                  </span>
                  <span className="text-app-muted">{step.action}</span>
                  {step.value ? (
                    <span className="ml-1 font-mono text-app-accent">({step.value})</span>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : session.technicalAnalysis ? (
            <div className="max-h-48 overflow-y-auto text-xs">
              <MarkdownRenderer content={session.technicalAnalysis} />
            </div>
          ) : null}
        </article>

        {/* 17. Characters & environment */}
        <article id="pw-card-characters" className={cardClass('characters')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.characters')}
            </h3>
          </header>
          {waitingAgent ? (
            <AgentSkeleton label={t('promptWizard.report.jump.characters')} />
          ) : va?.extractedCharacters?.length ||
            va?.characterDesigns?.length ||
            va?.extractedEnvironment ? (
            <div className="space-y-2 text-xs">
              {(va.extractedCharacters ?? []).map((char) => (
                <div key={char.id || char.name_label} className="rounded bg-app-inset p-2">
                  <div className="font-semibold text-app-text">{char.name_label}</div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-app-muted">
                    {char.recreation_prompt}
                  </p>
                </div>
              ))}
              {va.extractedEnvironment && (
                <div className="rounded bg-app-inset p-2">
                  <div className="font-semibold text-app-text">
                    {va.extractedEnvironment.setting_type}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-app-muted">
                    {va.extractedEnvironment.isolated_prompt}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => onJumpToTab('pieces')}
            >
              {t('promptWizard.report.pieces', { count: session.elements?.length ?? 0 })}
            </Button>
          )}
        </article>

        {/* 18. Prompt quality & JSON */}
        <article id="pw-card-quality" className={cardClass('quality')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.quality')}
            </h3>
            {va?.antiSlop && (
              <span className="font-mono text-xs font-semibold text-app-accent">
                {va.antiSlop.score}/100
              </span>
            )}
          </header>
          {va?.antiSlop?.flags?.length ? (
            <ul className="space-y-1 text-xs">
              {va.antiSlop.flags.slice(0, 4).map((flag) => (
                <li
                  key={`${flag.issue}:${flag.antidote}`}
                  className="rounded bg-app-inset px-2 py-1"
                >
                  <span className="font-medium text-app-text">{flag.issue}: </span>
                  <span className="text-app-muted">{flag.antidote}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-app-muted">
              {va?.antiSlop
                ? t('promptWizard.report.quality.noFlags')
                : t('promptWizard.report.notReported')}
            </p>
          )}
          <details className="border-t border-app-line pt-2 text-xs">
            <summary className="cursor-pointer text-app-muted hover:text-app-text">
              {t('promptWizard.report.details')}
            </summary>
            <pre className="mt-2 max-h-40 overflow-auto rounded bg-app-inset p-2 font-mono text-2xs">
              {JSON.stringify(va ?? {}, null, 2)}
            </pre>
          </details>
        </article>

        {/* 19. Evolution strip */}
        <article id="pw-card-evolution" className={cardClass('evolution')}>
          <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
              {t('promptWizard.report.heading.evolution', {
                count: formatNumber(evolutionIds.length),
              })}
            </h3>
            {evolutionIds.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => onJumpToTab('compare')}
              >
                {t('promptWizard.report.compareDelta')}
              </Button>
            )}
          </header>
          {evolutionIds.length > 0 ? (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {shownEvolutionIds.map((id) => {
                const delta = evolutionDeltas[id];
                const deltaLabel =
                  delta === undefined
                    ? undefined
                    : t('promptWizard.compare.bars.total', {
                        value: delta.toFixed(3),
                        level: t(`promptWizard.compare.bars.level.${deltaLevel(delta)}`),
                      });
                return (
                  <div key={id} className="flex w-16 shrink-0 flex-col gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        requestStudioOpen({ kind: 'image', imageId: id, imageIds: evolutionIds })
                      }
                      title={deltaLabel}
                      aria-label={deltaLabel}
                      className="size-16 overflow-hidden rounded-lg border border-app-line bg-app-inset hover:border-[color:var(--wb-accent)]"
                    >
                      {evolutionThumbs[id] ? (
                        <img src={evolutionThumbs[id]} alt="" className="size-full object-cover" />
                      ) : null}
                    </button>
                    {delta !== undefined && (
                      <>
                        <span
                          className="h-1 w-full overflow-hidden rounded-full bg-app-inset"
                          aria-hidden="true"
                        >
                          <span
                            className={`block h-full rounded-full ${DELTA_LEVEL_CLASS[deltaLevel(delta)]}`}
                            style={{
                              width: `${Math.max(4, Math.min(100, (delta / FULL_BAR_DELTA_E) * 100))}%`,
                            }}
                          />
                        </span>
                        <span
                          className="text-center font-mono text-2xs text-app-muted"
                          aria-hidden="true"
                        >
                          {t('promptWizard.report.deltaE', { value: delta.toFixed(3) })}
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-app-muted">{t('promptWizard.report.compareHelp')}</p>
          )}
        </article>
      </div>
    </div>
  );
}
