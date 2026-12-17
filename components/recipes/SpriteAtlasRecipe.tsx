import { Field, FieldLabel } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { projectGenerationBackgroundParams } from '../../lib/generationBackground';
import { CozyLoader as Loader2 } from '../CozyMascot';
import { EmptyState as SharedEmptyState } from '../EmptyState';
import {
  RecipeControls,
  useWorkflowPrompt,
  RecipePrimaryAction,
  RecipeOptionsPanel,
} from './RecipeWorkbenchContext';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import React from 'react';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconCheck as Check,
  IconArrowsExchange as DataTransferBoth,
  IconChevronDown as ChevronDown,
  IconList as ClipboardList,
  IconFileImport as FileImport,
  IconFileFilled as FileText,
  IconFolderFilled as Folder,
  IconPackageFilled as Package,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconSearchFilled as Search,
} from '@tabler/icons-react';
import { buildGeneratedImageContextAttachment } from '../../hooks/useGenerationConfig';
import {
  createSpriteAtlasContract,
  createSpriteAtlasContractParams,
  isSpriteAtlasIdleRow,
  SPRITE_ATLAS_ASSET_KINDS,
  type SpriteAtlasAssetKind,
  type SpriteAtlasExtractionMode,
  type SpriteAtlasFrameSemantics,
  type SpriteAtlasPresetId,
  type SpriteAtlasPresetSummary,
  type SpriteAtlasWorkflowLane,
  type SpriteAtlasRowState,
  type SpriteAtlasRowStatus,
  type SpriteAtlasRun,
} from '../../packages/shared/src/spriteAtlasContracts';
import type { Job as StudioJob } from '../../packages/shared/src/types';
import type { GenerationProviderId } from '../../packages/shared/src';
import type { Attachment, ImageGenerationConfig, GeneratedImageWithConfig } from '../../types';
import {
  acceptSpriteAtlasVisualReview,
  composeSpriteAtlas,
  composeSpriteAtlasFixture,
  createSpriteAtlasRun,
  getSpriteAtlasAtlasUrl,
  getSpriteAtlasFrameUrl,
  getSpriteAtlasLayoutGuideUrl,
  getSpriteAtlasRowPrompt,
  getSpriteAtlasRun,
  importSpriteAtlasRow,
  listSpriteAtlasPresets,
  listSpriteAtlasRuns,
  reconcileSpriteAtlasRun,
  runSpriteAtlasQa,
} from '../../services/studio-api/spriteAtlas';
import { createStudioEventStream } from '../../services/studioEventSource';
import { formatDateTime, t, useT, type TranslationKey } from '../../lib/i18n';
import { getProviderFacts } from '../../packages/shared/src/providerCapabilities';

interface SpriteAtlasRecipeProps {
  images?: GeneratedImageWithConfig[];
  workspaceId?: string;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: {
      preventModal?: boolean;
      useCurrentAttachments?: boolean;
      onJobCreated?: (job: StudioJob) => void;
    },
  ) => void;
  activeProviderId?: GenerationProviderId | null;
  isGenerating: boolean;
}

function providerName(id: GenerationProviderId) {
  return getProviderFacts(id)?.label ?? id;
}

const STAGE_LABEL_KEYS: Record<SpriteAtlasRun['status'], TranslationKey> = {
  draft: 'recipe.atlas.stage.draft',
  prepared: 'recipe.atlas.stage.prepared',
  waiting_for_rows: 'recipe.atlas.stage.waiting',
  ready_to_extract: 'recipe.atlas.stage.ready',
  composed: 'recipe.atlas.stage.composed',
  qa_passed: 'recipe.atlas.stage.qaPassed',
  blocked: 'recipe.atlas.stage.blocked',
};

const ROW_STATUS_LABEL_KEYS: Record<SpriteAtlasRowStatus, TranslationKey> = {
  planned: 'recipe.atlas.row.planned',
  generating: 'recipe.atlas.row.queued',
  raw_imported: 'recipe.atlas.row.imported',
  blocked: 'recipe.atlas.row.blocked',
  extracted: 'recipe.atlas.row.extracted',
};

const ASSET_KIND_LABEL_KEYS: Record<SpriteAtlasAssetKind, TranslationKey> = {
  sprite: 'recipe.atlas.kind.sprite',
  tileset: 'recipe.atlas.kind.tileset',
  texture: 'recipe.atlas.kind.texture',
  asset: 'recipe.atlas.kind.asset',
  custom: 'recipe.atlas.kind.custom',
};

const EXTRACTION_MODE_LABEL_KEYS: Record<SpriteAtlasExtractionMode, TranslationKey> = {
  components: 'recipe.atlas.extraction.components',
  slots: 'recipe.atlas.extraction.slots',
};

const WORKFLOW_LANE_LABEL_KEYS: Record<SpriteAtlasWorkflowLane, TranslationKey> = {
  'static-items': 'recipe.atlas.lane.staticItems',
  'true-grid': 'recipe.atlas.lane.trueGrid',
  animation: 'recipe.atlas.lane.animation',
  tileset: 'recipe.atlas.lane.tileset',
};

const FRAME_SEMANTICS_LABEL_KEYS: Record<SpriteAtlasFrameSemantics, TranslationKey> = {
  items: 'recipe.atlas.frames.items',
  variants: 'recipe.atlas.frames.variants',
  temporal: 'recipe.atlas.frames.temporal',
  tiles: 'recipe.atlas.frames.tiles',
};

const STYLE_PRESET_LABEL_KEYS: Record<string, TranslationKey> = {
  'pixel-art': 'recipe.atlas.style.pixelArt',
  illustration: 'recipe.atlas.style.illustration',
  painterly: 'recipe.atlas.style.painterly',
  realistic: 'recipe.atlas.style.realistic',
  anime: 'recipe.atlas.style.anime',
  vector: 'recipe.atlas.style.vector',
  custom: 'recipe.atlas.style.custom',
};

const STYLE_PRESETS = Object.keys(STYLE_PRESET_LABEL_KEYS);

const PRESET_TEXT_KEYS: Record<
  SpriteAtlasPresetId,
  { name: TranslationKey; description: TranslationKey }
> = {
  'codex-pet': {
    name: 'recipe.atlas.preset.codexPet',
    description: 'recipe.atlas.preset.codexPetDescription',
  },
  'platformer-character': {
    name: 'recipe.atlas.preset.platformerCharacter',
    description: 'recipe.atlas.preset.platformerCharacterDescription',
  },
  'topdown-character': {
    name: 'recipe.atlas.preset.topdownCharacter',
    description: 'recipe.atlas.preset.topdownCharacterDescription',
  },
  'isometric-character': {
    name: 'recipe.atlas.preset.isometricCharacter',
    description: 'recipe.atlas.preset.isometricCharacterDescription',
  },
  'combat-character': {
    name: 'recipe.atlas.preset.combatCharacter',
    description: 'recipe.atlas.preset.combatCharacterDescription',
  },
  'fighting-game-character': {
    name: 'recipe.atlas.preset.fightingGameCharacter',
    description: 'recipe.atlas.preset.fightingGameCharacterDescription',
  },
  'rpg-monster': {
    name: 'recipe.atlas.preset.rpgMonster',
    description: 'recipe.atlas.preset.rpgMonsterDescription',
  },
  'ui-avatar': {
    name: 'recipe.atlas.preset.uiAvatar',
    description: 'recipe.atlas.preset.uiAvatarDescription',
  },
  'tileset-topdown': {
    name: 'recipe.atlas.preset.tilesetTopdown',
    description: 'recipe.atlas.preset.tilesetTopdownDescription',
  },
  'tileset-platformer': {
    name: 'recipe.atlas.preset.tilesetPlatformer',
    description: 'recipe.atlas.preset.tilesetPlatformerDescription',
  },
  'texture-pack': {
    name: 'recipe.atlas.preset.texturePack',
    description: 'recipe.atlas.preset.texturePackDescription',
  },
  'asset-pack': {
    name: 'recipe.atlas.preset.assetPack',
    description: 'recipe.atlas.preset.assetPackDescription',
  },
  'custom-asset-atlas': {
    name: 'recipe.atlas.preset.customAssetAtlas',
    description: 'recipe.atlas.preset.customAssetAtlasDescription',
  },
  'custom-atlas': {
    name: 'recipe.atlas.preset.customAtlas',
    description: 'recipe.atlas.preset.customAtlasDescription',
  },
};

const STAGE_MATTES = ['checker', 'black', 'gray', 'white'] as const;
type StageMatte = (typeof STAGE_MATTES)[number];

const STAGE_MATTE_LABEL_KEYS: Record<StageMatte, TranslationKey> = {
  checker: 'recipe.atlas.matte.checker',
  black: 'recipe.atlas.matte.black',
  gray: 'recipe.atlas.matte.gray',
  white: 'recipe.atlas.matte.white',
};

const INSPECTOR_TAB_LABEL_KEYS: Record<'guide' | 'prompt' | 'artifacts', TranslationKey> = {
  guide: 'recipe.atlas.tab.guide',
  prompt: 'recipe.atlas.tab.prompt',
  artifacts: 'recipe.atlas.tab.artifacts',
};

const QA_MODE_LABEL_KEYS: Record<'fixture_smoke' | 'generated_art', TranslationKey> = {
  fixture_smoke: 'recipe.atlas.qaMode.fixture',
  generated_art: 'recipe.atlas.qaMode.generated',
};

/** Display labels for contract values; an unknown value shows as it is. */
function labelFrom(keys: Record<string, TranslationKey>, value: string) {
  return Object.hasOwn(keys, value) ? t(keys[value]) : value;
}

/** Presets come from the server; a preset this build does not know keeps its own text. */
function presetText(preset: SpriteAtlasPresetSummary) {
  const keys = Object.hasOwn(PRESET_TEXT_KEYS, preset.id) ? PRESET_TEXT_KEYS[preset.id] : null;
  return keys
    ? { name: t(keys.name), description: t(keys.description) }
    : { name: preset.label, description: preset.description };
}

function presetNameById(presetId: string) {
  return Object.hasOwn(PRESET_TEXT_KEYS, presetId)
    ? t(PRESET_TEXT_KEYS[presetId as SpriteAtlasPresetId].name)
    : presetId;
}

const ROW_STATUS_FILTERS = [
  'all',
  'planned',
  'raw_imported',
  'blocked',
  'extracted',
] as const satisfies ReadonlyArray<'all' | SpriteAtlasRowStatus>;

type AssetKindFilter = 'all' | SpriteAtlasAssetKind;
type InspectorTab = 'guide' | 'prompt' | 'artifacts';

function getParams(config: ImageGenerationConfig) {
  return config.recipeParams ?? {};
}

function getRowTone(row: SpriteAtlasRowState) {
  if (row.status === 'blocked')
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] ';
  if (row.status === 'raw_imported' || row.status === 'extracted') {
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] ';
  }
  if (row.status === 'generating') {
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ';
  }
  return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
}

function getRunTone(status: SpriteAtlasRun['status'] | null | undefined) {
  if (status === 'blocked')
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] ';
  if (status === 'qa_passed') {
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] ';
  }
  if (status === 'ready_to_extract' || status === 'composed') {
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)] ';
  }
  return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ';
}

// The asset kind hue stays in the tint; badge text is ink so it reads on every theme.
function getPresetTone(assetKind: SpriteAtlasAssetKind) {
  if (assetKind === 'tileset')
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-ink)]';
  if (assetKind === 'texture')
    return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-ink)]';
  if (assetKind === 'asset')
    return 'border-[color:var(--wb-line)] bg-pink-500/10 text-[color:var(--wb-ink)]';
  if (assetKind === 'custom')
    return 'border-[color:var(--border)] bg-[color:var(--wb-segment-selected)] text-[color:var(--wb-accent-ink)]';
  return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-ink)]';
}

function normalizeSearch(value: string) {
  return value.trim().toLowerCase();
}

function getFrameTotal(rows: Array<{ frames: number }>) {
  return rows.reduce((total, row) => total + row.frames, 0);
}

function getRowCounts(rows: SpriteAtlasRowState[]) {
  return rows.reduce(
    (counts, row) => {
      counts[row.status] += 1;
      return counts;
    },
    {
      planned: 0,
      generating: 0,
      raw_imported: 0,
      blocked: 0,
      extracted: 0,
    } satisfies Record<SpriteAtlasRowStatus, number>,
  );
}

const UPDATED_AT_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
};

function formatUpdatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDateTime(date, UPDATED_AT_FORMAT);
}

/** Row prompts share one long header, so label library images by row and time instead. */
function formatSourceImageLabel(image: GeneratedImageWithConfig) {
  const rowId = image.config.recipeParams?.rowId;
  const date = new Date(image.createdAt);
  const when = Number.isNaN(date.getTime()) ? '' : ` · ${formatDateTime(date, UPDATED_AT_FORMAT)}`;
  return `${typeof rowId === 'string' && rowId ? rowId : t('recipe.atlas.libraryImage')}${when}`;
}

function buildPipeline(run: SpriteAtlasRun | null) {
  const rows = run?.rows ?? [];
  const total = rows.length;
  const jobs = rows.filter((row) => Boolean(row.jobId)).length;
  const imported = rows.filter(
    (row) => row.status === 'raw_imported' || row.status === 'extracted',
  ).length;

  return [
    {
      id: 'prepare',
      label: t('recipe.atlas.step.prepare'),
      detail: run ? t('recipe.atlas.rowCount', { count: total }) : t('recipe.atlas.noRun'),
      state: run ? 'complete' : 'idle',
    },
    {
      id: 'handoff',
      label: t('recipe.atlas.step.queue'),
      detail: t('recipe.atlas.step.queuedDetail', { done: jobs, total: total || 0 }),
      state: !run
        ? 'idle'
        : jobs === total && total > 0
          ? 'complete'
          : jobs > 0
            ? 'active'
            : 'idle',
    },
    {
      id: 'import',
      label: t('recipe.atlas.step.import'),
      detail: t('recipe.atlas.step.importedDetail', { done: imported, total: total || 0 }),
      state:
        !run || total === 0
          ? 'idle'
          : imported === total
            ? 'complete'
            : imported > 0
              ? 'active'
              : 'idle',
    },
    {
      id: 'compose',
      label: t('recipe.atlas.step.compose'),
      detail:
        run?.qa?.mode === 'fixture_smoke'
          ? t('recipe.atlas.step.testArt')
          : run?.status === 'composed' || run?.status === 'qa_passed'
            ? 'atlas.png'
            : t('recipe.atlas.step.pending'),
      state:
        (run?.status === 'composed' || run?.status === 'qa_passed') &&
        run?.qa?.mode !== 'fixture_smoke' &&
        imported === total &&
        total > 0
          ? 'complete'
          : run
            ? 'idle'
            : 'idle',
    },
    {
      id: 'qa',
      label: t('recipe.atlas.technicalCheck'),
      detail:
        run?.qa?.mode === 'fixture_smoke'
          ? t('recipe.atlas.step.testOnly')
          : run?.qa?.ok
            ? t('recipe.atlas.step.passed')
            : t('recipe.atlas.step.notPassed'),
      state:
        run?.status === 'blocked'
          ? 'blocked'
          : run?.qa?.ok && run.qa.technical?.representative
            ? 'complete'
            : 'idle',
    },
    {
      id: 'visual',
      label: t('recipe.atlas.step.visualCheck'),
      detail:
        run?.visualReview?.status === 'accepted'
          ? t('recipe.atlas.step.accepted')
          : t('recipe.atlas.step.pending'),
      state: run?.visualReview?.status === 'accepted' ? 'complete' : 'idle',
    },
  ] as const;
}

function useAtlasRowPrompt(selectedRunId: string | null, selectedRowKey: string | null) {
  const [rowPrompt, setRowPrompt] = React.useState<{
    key: string;
    prompt: string;
    error: string | null;
  } | null>(null);
  const promptKey = selectedRunId && selectedRowKey ? `${selectedRunId}/${selectedRowKey}` : null;
  // A prompt fetched for another row never counts as the selected row's prompt.
  const currentRowPrompt = rowPrompt?.key === promptKey ? rowPrompt : null;
  const isPromptLoading = Boolean(promptKey) && !currentRowPrompt;
  const selectedPrompt = currentRowPrompt?.prompt ?? '';
  const promptError = currentRowPrompt?.error ?? null;
  React.useEffect(() => {
    if (!selectedRunId || !selectedRowKey) return;
    const key = `${selectedRunId}/${selectedRowKey}`;
    let cancelled = false;
    void getSpriteAtlasRowPrompt(selectedRunId, selectedRowKey)
      .then((payload) => {
        if (!cancelled) setRowPrompt({ key, prompt: payload.prompt, error: null });
      })
      .catch((err) => {
        if (!cancelled) {
          setRowPrompt({
            key,
            prompt: '',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRowKey, selectedRunId]);
  return { isPromptLoading, selectedPrompt, promptError };
}

function getPrepareRequirement(
  contract: ReturnType<typeof createSpriteAtlasContract>,
  config: ImageGenerationConfig,
) {
  const hasPrepareInput = Boolean(config.prompt?.trim()) || config.attachments.length > 0;
  const prepareRequirement =
    contract.rows.length === 0
      ? t('recipe.atlas.requirement.noRows')
      : !hasPrepareInput
        ? t('recipe.atlas.requirement.noInput')
        : null;
  return prepareRequirement;
}

function useSpriteAtlasRecipeController({
  images = [],
  workspaceId,
  config,
  updateConfig,
  onGenerate,
  activeProviderId = null,
  isGenerating,
}: SpriteAtlasRecipeProps) {
  const { t, language } = useT();
  const [presets, setPresets] = React.useState<SpriteAtlasPresetSummary[]>([]);
  const [runs, setRuns] = React.useState<SpriteAtlasRun[]>([]);
  const [activeRun, setActiveRun] = React.useState<SpriteAtlasRun | null>(null);
  const [selectedRowId, setSelectedRowId] = React.useState<string | null>(null);
  const [rowCatalogImageId, setRowCatalogImageId] = React.useState('');
  const [stageMatte, setStageMatte] = React.useState<'checker' | 'black' | 'gray' | 'white'>(
    'checker',
  );
  const [playbackFrame, setPlaybackFrame] = React.useState(1);
  const [assetKindFilter, setAssetKindFilter] = React.useState<AssetKindFilter>('all');
  const [rowQuery, setRowQuery] = React.useState('');
  const [rowStatusFilter, setRowStatusFilter] =
    React.useState<(typeof ROW_STATUS_FILTERS)[number]>('all');
  const [inspectorTab, setInspectorTab] = React.useState<InspectorTab>('guide');
  const [isBusy, setIsBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const providerBlock = React.useContext(RecipeWorkbenchContext).generateBlock ?? null;

  const params = getParams(config);
  const contract = React.useMemo(
    () =>
      createSpriteAtlasContract({
        ...params,
        ...projectGenerationBackgroundParams({
          ...config,
          recipeId: 'sprite-atlas',
          recipeParams: params,
        }),
      }),
    [params, config],
  );
  const selectedRow =
    activeRun?.rows.find((row) => row.id === selectedRowId) ?? activeRun?.rows[0] ?? null;
  const selectedRunId = activeRun?.id ?? null;
  const selectedRowKey = selectedRow?.id ?? null;
  const { isPromptLoading, selectedPrompt, promptError } = useAtlasRowPrompt(
    selectedRunId,
    selectedRowKey,
  );
  const rowCounts = React.useMemo(() => getRowCounts(activeRun?.rows ?? []), [activeRun]);
  // The step labels are translated, so a language change rebuilds them.
  const pipeline = React.useMemo(() => buildPipeline(activeRun), [activeRun, language]);
  const currentPreset = presets.find((preset) => preset.id === contract.presetId);
  const busy = isBusy || isGenerating;
  const canQueue = Boolean(
    !busy &&
    !providerBlock &&
    activeRun &&
    selectedRow &&
    activeProviderId &&
    selectedPrompt &&
    !promptError,
  );
  const canCompose = Boolean(
    activeRun?.rows.length &&
    activeRun.rows.every(
      (row) => row.rawPath && (row.status === 'raw_imported' || row.status === 'extracted'),
    ),
  );

  const filteredPresets = React.useMemo(() => {
    return presets.filter(
      (preset) => assetKindFilter === 'all' || preset.assetKind === assetKindFilter,
    );
  }, [assetKindFilter, presets]);

  const visibleRows = React.useMemo(() => {
    const query = normalizeSearch(rowQuery);
    return (activeRun?.rows ?? []).filter((row) => {
      const matchesStatus = rowStatusFilter === 'all' || row.status === rowStatusFilter;
      const matchesQuery =
        !query ||
        [row.id, row.status, row.promptPath, row.rawPath ?? '', row.jobId ?? '']
          .join(' ')
          .toLowerCase()
          .includes(query);
      return matchesStatus && matchesQuery;
    });
  }, [activeRun?.rows, rowQuery, rowStatusFilter]);

  const missingJobRows = React.useMemo(() => {
    return (activeRun?.rows ?? []).filter(
      (row) =>
        !row.jobId &&
        !row.rawPath &&
        row.status !== 'generating' &&
        row.status !== 'raw_imported' &&
        row.status !== 'extracted',
    );
  }, [activeRun?.rows]);

  const refreshRuns = React.useCallback(async () => {
    const payload = await listSpriteAtlasRuns();
    setRuns(payload.runs);
    setActiveRun((current) => {
      if (!current) return payload.runs[0] ?? null;
      return payload.runs.find((run) => run.id === current.id) ?? payload.runs[0] ?? null;
    });
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [presetPayload, runPayload] = await Promise.all([
          listSpriteAtlasPresets(),
          listSpriteAtlasRuns(),
        ]);
        if (cancelled) return;
        setPresets(presetPayload.presets);
        setRuns(runPayload.runs);
        setActiveRun(runPayload.runs[0] ?? null);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const applyRun = React.useCallback((run: SpriteAtlasRun) => {
    setActiveRun((current) => (current?.id === run.id ? run : current));
    setRuns((current) => current.map((item) => (item.id === run.id ? run : item)));
  }, []);

  const refetchRun = React.useCallback(
    async (runId: string) => {
      try {
        applyRun(await getSpriteAtlasRun(runId));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [applyRun],
  );

  // The backend reconciles rows. The view refetches when it reports a change or may have missed one.
  React.useEffect(() => {
    if (!selectedRunId) return;
    const runId = selectedRunId;
    const stream = createStudioEventStream();
    const unsubscribers = [
      stream.onWorkflowRunUpdated((payload) => {
        if (payload.recipeId === 'sprite-atlas' && payload.runId === runId) void refetchRun(runId);
      }),
      stream.onConnectionChange((connected) => {
        if (connected) void refetchRun(runId);
      }),
      stream.onRevisionGap?.(() => void refetchRun(runId)),
    ];
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe?.();
      stream.close();
    };
  }, [refetchRun, selectedRunId]);

  React.useEffect(() => {
    setPlaybackFrame(1);
  }, [selectedRowKey]);

  const setRecipeParam = React.useCallback(
    (key: string, value: unknown) => {
      updateConfig('recipeId', 'sprite-atlas');
      updateConfig('recipeParams', {
        ...getParams(config),
        [key]: value,
        // A chosen style replaces one written in words.
        ...(key === 'stylePreset' && { customStyle: '' }),
      });
    },
    [config, updateConfig],
  );

  const runAction = React.useCallback(
    async (
      action: () => Promise<SpriteAtlasRun | null | void>,
      success: string | (() => string),
    ) => {
      setIsBusy(true);
      setError(null);
      setMessage(null);
      try {
        const result = await action();
        if (result) setActiveRun(result);
        await refreshRuns();
        setMessage(typeof success === 'function' ? success() : success);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        await refreshRuns().catch(() => undefined);
      } finally {
        setIsBusy(false);
      }
    },
    [refreshRuns],
  );

  useWorkflowPrompt({
    value: config.prompt ?? '',
    onChange: (value) => updateConfig('prompt', value),
    label: t('recipe.atlas.promptLabel'),
    placeholder: t('recipe.atlas.promptPlaceholder'),
  });
  const prepareRequirement = getPrepareRequirement(contract, config);

  const handleCreateRun = () => {
    if (prepareRequirement) return;
    void runAction(
      async () =>
        createSpriteAtlasRun({
          workspaceId,
          title: `${contract.presetId} atlas`,
          prompt: config.prompt ?? '',
          ...params,
          backgroundRemoval: contract.backgroundRemoval,
          transparent: contract.transparent,
        }),
      t('recipe.atlas.message.runPrepared'),
    );
  };

  // The draft hands back a new attachments array on every prompt key; the handler reads it only
  // when clicked, so a ref keeps handleQueueRow (and the memoized run actions) stable while typing.
  const attachmentsRef = React.useRef(config.attachments);
  React.useLayoutEffect(() => {
    attachmentsRef.current = config.attachments;
  });
  const handleQueueRow = React.useCallback(() => {
    if (!activeRun || !selectedRow) return;
    if (providerBlock) {
      setError(providerBlock);
      return;
    }
    if (!activeProviderId) {
      setError(t('recipe.atlas.error.chooseProvider'));
      return;
    }
    if (!selectedPrompt || promptError) {
      setError(t('recipe.atlas.error.promptNotLoaded', { row: selectedRow.id }));
      return;
    }
    const rowId = selectedRow.id;
    const runId = activeRun.id;
    // Non-idle rows carry the imported idle strip as the identity anchor (attachment 0).
    const anchor = isSpriteAtlasIdleRow(rowId) ? null : activeRun.anchor;
    let anchorAttachment: Attachment | null = null;
    if (anchor) {
      const anchorImageId = activeRun.rows.find((row) => row.id === anchor.rowId)?.catalogImageId;
      const anchorImage = images.find((image) => image.id === anchorImageId);
      if (!anchorImage) {
        setError(t('recipe.atlas.error.anchorMissing', { anchor: anchor.rowId, row: rowId }));
        return;
      }
      anchorAttachment = {
        ...buildGeneratedImageContextAttachment(anchorImage),
        name: `${anchor.rowId} identity anchor`,
      };
    }
    onGenerate(
      selectedPrompt,
      {
        recipeId: 'sprite-atlas',
        outputBackground: activeRun.contract.transparent ? 'transparent' : 'workflow',
        // A row is one wide strip. The widest ratio gives each frame slot the most pixels.
        aspectRatio: '21:9',
        ...(anchorAttachment ? { attachments: [anchorAttachment, ...attachmentsRef.current] } : {}),
        // The stored run contract wins over the current draft settings.
        recipeParams: {
          ...createSpriteAtlasContractParams(activeRun.contract),
          runId,
          rowId,
        },
      },
      {
        preventModal: true,
        useCurrentAttachments: !anchorAttachment,
        onJobCreated: (job) => {
          if (job.providerId && activeProviderId && job.providerId !== activeProviderId) {
            setError(t('recipe.atlas.error.queuedWithOther', { provider: job.providerId }));
          }
          setMessage(
            t('recipe.atlas.message.rowQueued', {
              row: rowId,
              provider:
                job.providerId === 'codex'
                  ? 'Codex'
                  : (job.providerId ?? t('recipe.atlas.selectedProvider')),
            }),
          );
          // The backend recorded the job on the row before it answered.
          void refetchRun(runId);
        },
      },
    );
  }, [
    activeProviderId,
    activeRun,
    images,
    onGenerate,
    promptError,
    providerBlock,
    refetchRun,
    selectedPrompt,
    selectedRow,
    t,
  ]);

  const handleImportRow = () => {
    if (!activeRun || !selectedRow || !rowCatalogImageId) return;
    void runAction(
      () =>
        importSpriteAtlasRow(activeRun.id, {
          rowId: selectedRow.id,
          catalogImageId: rowCatalogImageId,
        }),
      t('recipe.atlas.message.rowImported'),
    );
  };

  const handleSyncRun = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(
      () => reconcileSpriteAtlasRun(activeRun.id),
      t('recipe.atlas.message.rowsSynced'),
    );
  }, [activeRun, runAction, t]);

  const handleBlockRow = () => {
    if (!activeRun || !selectedRow) return;
    void runAction(
      () =>
        importSpriteAtlasRow(activeRun.id, {
          rowId: selectedRow.id,
          blocked: {
            status: 'blocked',
            reasonKind: 'imagegen_unavailable',
            userMessage: t('recipe.spriteAtlas.imagegenUnavailable'),
            suggestion: t('recipe.spriteAtlas.imagegenSuggestion'),
          },
        }),
      t('recipe.atlas.message.rowBlocked'),
    );
  };

  const handleComposeFixture = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(
      () => composeSpriteAtlasFixture(activeRun.id),
      t('recipe.atlas.message.testAtlasWritten'),
    );
  }, [activeRun, runAction, t]);

  const handleCompose = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(() => composeSpriteAtlas(activeRun.id), t('recipe.atlas.message.atlasComposed'));
  }, [activeRun, runAction, t]);

  const handleRunQa = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(() => runSpriteAtlasQa(activeRun.id), t('recipe.atlas.message.checkWritten'));
  }, [activeRun, runAction, t]);

  const selectPreset = (preset: SpriteAtlasPresetSummary) => {
    updateConfig('recipeId', 'sprite-atlas');
    updateConfig('recipeParams', {
      ...getParams(config),
      presetId: preset.id,
      stylePreset: createSpriteAtlasContract({ presetId: preset.id }).stylePreset,
      customStyle: '',
    });
  };

  return {
    activeRun,
    selectedRow,
    setInspectorTab,
    inspectorTab,
    handleQueueRow,
    canQueue,
    activeProviderId,
    handleBlockRow,
    busy,
    rowCatalogImageId,
    setRowCatalogImageId,
    images,
    handleImportRow,
    isPromptLoading,
    promptError,
    selectedPrompt,
    contract,
    assetKindFilter,
    setAssetKindFilter,
    filteredPresets,
    selectPreset,
    setRecipeParam,
    currentPreset,
    handleCreateRun,
    prepareRequirement,
    runAction,
    refreshRuns,
    handleSyncRun,
    handleComposeFixture,
    handleCompose,
    canCompose,
    handleRunQa,
    pipeline,
    error,
    message,
    providerBlock,
    rowQuery,
    setRowQuery,
    rowStatusFilter,
    setRowStatusFilter,
    rowCounts,
    missingJobRows,
    setStageMatte,
    stageMatte,
    playbackFrame,
    setPlaybackFrame,
    visibleRows,
    setSelectedRowId,
    runs,
    setActiveRun,
  };
}

type SpriteAtlasRecipeViewModel = ReturnType<typeof useSpriteAtlasRecipeController>;

function SpriteAtlasRecipeView({
  activeRun,
  selectedRow,
  setInspectorTab,
  inspectorTab,
  handleQueueRow,
  canQueue,
  activeProviderId,
  handleBlockRow,
  busy,
  rowCatalogImageId,
  setRowCatalogImageId,
  images,
  handleImportRow,
  isPromptLoading,
  promptError,
  selectedPrompt,
  contract,
  assetKindFilter,
  setAssetKindFilter,
  filteredPresets,
  selectPreset,
  setRecipeParam,
  currentPreset,
  handleCreateRun,
  prepareRequirement,
  runAction,
  refreshRuns,
  handleSyncRun,
  handleComposeFixture,
  handleCompose,
  canCompose,
  handleRunQa,
  pipeline,
  error,
  message,
  providerBlock,
  rowQuery,
  setRowQuery,
  rowStatusFilter,
  setRowStatusFilter,
  rowCounts,
  missingJobRows,
  setStageMatte,
  stageMatte,
  playbackFrame,
  setPlaybackFrame,
  visibleRows,
  setSelectedRowId,
  runs,
  setActiveRun,
}: SpriteAtlasRecipeViewModel) {
  const { t } = useT();
  return (
    <div className="studio-surface flex h-full min-h-0 min-w-0 flex-col bg-[color:var(--wb-panel)] text-[color:var(--wb-ink)]">
      <div className="recipe-run-stage">
        <AtlasRowDetails
          activeRun={activeRun}
          selectedRow={selectedRow}
          setInspectorTab={setInspectorTab}
          inspectorTab={inspectorTab}
          handleQueueRow={handleQueueRow}
          canQueue={canQueue}
          activeProviderId={activeProviderId}
          providerBlock={providerBlock}
          handleBlockRow={handleBlockRow}
          busy={busy}
          rowCatalogImageId={rowCatalogImageId}
          setRowCatalogImageId={setRowCatalogImageId}
          images={images}
          handleImportRow={handleImportRow}
          isPromptLoading={isPromptLoading}
          promptError={promptError}
          selectedPrompt={selectedPrompt}
        />
        <AtlasConfiguration
          activeRun={activeRun}
          contract={contract}
          assetKindFilter={assetKindFilter}
          setAssetKindFilter={setAssetKindFilter}
          filteredPresets={filteredPresets}
          selectPreset={selectPreset}
          setRecipeParam={setRecipeParam}
          currentPreset={currentPreset}
          handleCreateRun={handleCreateRun}
          busy={busy}
          providerBlock={providerBlock}
          prepareRequirement={prepareRequirement}
        />

        <AtlasStage
          activeRun={activeRun}
          contract={contract}
          runAction={runAction}
          refreshRuns={refreshRuns}
          busy={busy}
          handleSyncRun={handleSyncRun}
          activeProviderId={activeProviderId}
          providerBlock={providerBlock}
          handleQueueRow={handleQueueRow}
          canQueue={canQueue}
          handleComposeFixture={handleComposeFixture}
          handleCompose={handleCompose}
          canCompose={canCompose}
          handleRunQa={handleRunQa}
          pipeline={pipeline}
          error={error}
          message={message}
          rowQuery={rowQuery}
          setRowQuery={setRowQuery}
          rowStatusFilter={rowStatusFilter}
          setRowStatusFilter={setRowStatusFilter}
          rowCounts={rowCounts}
          missingJobRows={missingJobRows}
          setStageMatte={setStageMatte}
          stageMatte={stageMatte}
          selectedRow={selectedRow}
          playbackFrame={playbackFrame}
          setPlaybackFrame={setPlaybackFrame}
          visibleRows={visibleRows}
          setSelectedRowId={setSelectedRowId}
          setInspectorTab={setInspectorTab}
        />

        <RecipeControls>
          <aside className="min-h-0 min-w-0 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] xl:col-start-1 xl:row-start-2">
            <div className="flex items-center justify-between gap-2 border-b border-[color:var(--wb-line)] p-3">
              <div className="text-xs font-semibold tracking-normal text-[color:var(--wb-muted)]">
                {t('recipe.atlas.recentRuns')}
              </div>
              <span className="font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                {runs.length}
              </span>
            </div>
            <div className="custom-scrollbar max-h-52 overflow-y-auto p-2 xl:max-h-64">
              {runs.length > 0 ? (
                <div className="grid gap-1.5">
                  {runs.slice(0, 12).map((run) => (
                    <Button
                      variant="ghost"
                      key={run.id}
                      type="button"
                      onClick={() => {
                        setActiveRun(run);
                        setSelectedRowId(run.rows[0]?.id ?? null);
                      }}
                      aria-pressed={activeRun?.id === run.id}
                      className={`w-full min-w-0 rounded-[var(--wb-radius)] border p-2 text-left transition hover:border-[color:var(--wb-border)] ${
                        activeRun?.id === run.id
                          ? 'border-[color:var(--wb-line)] bg-accent-tint'
                          : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_3%,transparent)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-xs font-bold text-[color:var(--wb-ink)]">
                          {run.title}
                        </span>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getRunTone(
                            run.status,
                          )}`}
                        >
                          {t(STAGE_LABEL_KEYS[run.status])}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                        <span>{presetNameById(run.contract.presetId)}</span>
                        <span>{formatUpdatedAt(run.updatedAt)}</span>
                      </div>
                    </Button>
                  ))}
                </div>
              ) : (
                <div className="py-5 text-center text-xs text-[color:var(--wb-dim)]">
                  {t('recipe.atlas.noRunsYet')}
                </div>
              )}
            </div>
          </aside>
        </RecipeControls>
      </div>
    </div>
  );
}

export const SpriteAtlasRecipe: React.FC<SpriteAtlasRecipeProps> = (props) => {
  const view = useSpriteAtlasRecipeController(props);
  return <SpriteAtlasRecipeView {...view} />;
};

const Metric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="min-w-0 text-center">
    <div className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">{value}</div>
    <div className="mt-0.5 truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
      {label}
    </div>
  </div>
);

function stageMatteClass(matte: 'checker' | 'black' | 'gray' | 'white') {
  if (matte === 'black') return 'bg-black';
  if (matte === 'white') return 'bg-white';
  if (matte === 'gray') return 'bg-zinc-500';
  return 'bg-[linear-gradient(45deg,#27272a_25%,transparent_25%,transparent_75%,#27272a_75%,#27272a),linear-gradient(45deg,#27272a_25%,transparent_25%,transparent_75%,#27272a_75%,#27272a)] bg-[length:16px_16px] bg-[position:0_0,8px_8px] bg-zinc-300';
}

const SelectField: React.FC<{
  label: string;
  value: string;
  options: string[];
  getLabel: (value: string) => string;
  onChange: (value: string) => void;
  className?: string;
}> = ({ label, value, options, getLabel, onChange, className = '' }) => {
  const labelId = React.useId();

  return (
    <div
      className={`grid gap-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)] ${className}`}
    >
      <span id={labelId}>{label}</span>
      <Select<string>
        modal={false}
        value={value}
        onValueChange={(next: string | null) => {
          if (next !== null) onChange(next);
        }}
        items={options.map((option) => ({ value: option, label: getLabel(option) }))}
      >
        <SelectTrigger aria-labelledby={labelId} className="w-full min-h-10">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start" className="max-h-64 min-w-40">
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {getLabel(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};

function FilterChipButton<T extends string>({
  value,
  active,
  onSelect,
  children,
}: {
  value: T;
  active: boolean;
  onSelect: (value: T) => void;
  children: string;
}) {
  return (
    <Button
      variant="ghost"
      type="button"
      onClick={() => onSelect(value)}
      aria-pressed={active}
      className={`min-h-8 rounded-[var(--wb-radius)] border px-2 text-[length:var(--wbp-label)] font-semibold tracking-normal transition ${
        active
          ? 'border-[color:var(--wb-line)] bg-accent-tint text-[color:var(--wb-ink)]'
          : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-muted)] hover:border-[color:var(--wb-border)] hover:text-[color:var(--wb-ink)]'
      }`}
    >
      {children}
    </Button>
  );
}

/** Takes the state setter and its own value, so a parent render skips every chip. */
const FilterChip = React.memo(FilterChipButton) as typeof FilterChipButton;

const IconButton: React.FC<{
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'neutral' | 'sky' | 'amber' | 'emerald';
  children: React.ReactNode;
}> = ({ label, onClick, disabled = false, tone = 'neutral', children }) => {
  const toneClass =
    tone === 'sky'
      ? 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)]  hover:bg-[color:color-mix(in_srgb,var(--wb-info)_15%,transparent)]'
      : tone === 'amber'
        ? 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)]  hover:bg-[color:color-mix(in_srgb,var(--wb-warning)_15%,transparent)]'
        : tone === 'emerald'
          ? 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)]  hover:bg-[color:color-mix(in_srgb,var(--wb-success)_15%,transparent)]'
          : 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]';
  return (
    <Button
      variant="ghost"
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-9 items-center gap-2 rounded-[var(--wb-radius)] border px-3 text-xs font-bold tracking-normal transition disabled:cursor-not-allowed  ${disabled ? 'border-[color:var(--wb-line)] bg-transparent text-[color:var(--wb-muted)] opacity-60' : toneClass}`}
    >
      {children}
      {label}
    </Button>
  );
};

const PipelineStep = React.memo(function PipelineStep({
  stage,
}: {
  stage: ReturnType<typeof buildPipeline>[number];
}) {
  const tone =
    stage.state === 'complete'
      ? 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] '
      : stage.state === 'blocked'
        ? 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] '
        : stage.state === 'active'
          ? 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] '
          : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_3%,transparent)] text-[color:var(--wb-muted)]';
  return (
    <div className={`min-w-0 rounded-[var(--wb-radius)] border p-2 ${tone}`}>
      <div className="break-words text-[length:var(--wbp-label)] font-semibold tracking-normal">
        {stage.label}
      </div>
      <div className="mt-1 break-words font-mono text-[length:var(--wbp-label)]">
        {stage.detail}
      </div>
    </div>
  );
});

const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  copy: string;
}> = ({ icon, title, copy }) => (
  <SharedEmptyState
    size="compact"
    className="min-h-44 rounded-[var(--wb-radius)]"
    icon={icon}
    title={title}
    info={copy}
  />
);

function AtlasRowDetails({
  activeRun,
  selectedRow,
  setInspectorTab,
  inspectorTab,
  handleQueueRow,
  canQueue,
  activeProviderId,
  providerBlock,
  handleBlockRow,
  busy,
  rowCatalogImageId,
  setRowCatalogImageId,
  images,
  handleImportRow,
  isPromptLoading,
  promptError,
  selectedPrompt,
}: Pick<
  SpriteAtlasRecipeViewModel,
  | 'activeRun'
  | 'selectedRow'
  | 'setInspectorTab'
  | 'inspectorTab'
  | 'handleQueueRow'
  | 'canQueue'
  | 'activeProviderId'
  | 'providerBlock'
  | 'handleBlockRow'
  | 'busy'
  | 'rowCatalogImageId'
  | 'setRowCatalogImageId'
  | 'images'
  | 'handleImportRow'
  | 'isPromptLoading'
  | 'promptError'
  | 'selectedPrompt'
>) {
  const { t } = useT();
  return (
    <RecipeOptionsPanel title={t('recipe.atlas.rowDetails')}>
      <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] shadow-2xl xl:row-span-2">
        {activeRun && selectedRow ? (
          <>
            <div className="border-b border-[color:var(--wb-line)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                    {t('recipe.atlas.rowInspector')}
                  </div>
                  <h3 className="mt-1 truncate text-base font-semibold text-[color:var(--wb-ink)]">
                    {selectedRow.id}
                  </h3>
                </div>
                <span
                  className={`shrink-0 rounded-[var(--wb-radius)] border px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getRowTone(
                    selectedRow,
                  )}`}
                >
                  {t(ROW_STATUS_LABEL_KEYS[selectedRow.status])}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-1.5">
                {(['guide', 'prompt', 'artifacts'] as const).map((tab) => (
                  <Button
                    variant="ghost"
                    key={tab}
                    type="button"
                    onClick={() => setInspectorTab(tab)}
                    aria-pressed={inspectorTab === tab}
                    className={`min-h-8 rounded-[var(--wb-radius)] px-2 text-[length:var(--wbp-label)] font-semibold tracking-normal transition ${
                      inspectorTab === tab
                        ? 'bg-[color:color-mix(in_srgb,var(--wb-ink)_12%,transparent)] text-[color:var(--wb-ink)]'
                        : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] hover:text-[color:var(--wb-ink)]'
                    }`}
                  >
                    {t(INSPECTOR_TAB_LABEL_KEYS[tab])}
                  </Button>
                ))}
              </div>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
              {inspectorTab === 'guide' && (
                <AtlasRowGuideTab
                  activeRun={activeRun}
                  selectedRow={selectedRow}
                  providerBlock={providerBlock}
                  handleQueueRow={handleQueueRow}
                  canQueue={canQueue}
                  activeProviderId={activeProviderId}
                  handleBlockRow={handleBlockRow}
                  busy={busy}
                  rowCatalogImageId={rowCatalogImageId}
                  setRowCatalogImageId={setRowCatalogImageId}
                  images={images}
                  handleImportRow={handleImportRow}
                />
              )}

              {inspectorTab === 'prompt' && (
                <AtlasRowPrompt
                  activeRun={activeRun}
                  selectedRow={selectedRow}
                  isPromptLoading={isPromptLoading}
                  promptError={promptError}
                  selectedPrompt={selectedPrompt}
                />
              )}

              {inspectorTab === 'artifacts' && (
                <div className="grid gap-2 text-xs text-[color:var(--wb-ink)]">
                  <p>
                    {t('recipe.atlas.sourceHash', {
                      hash: selectedRow.sourceSha256 ?? t('recipe.atlas.notImported'),
                    })}
                  </p>
                  {selectedRow.blocked ? (
                    <p>
                      {selectedRow.blocked.userMessage} {selectedRow.blocked.suggestion}
                    </p>
                  ) : (
                    <p>{t('recipe.atlas.noBlockedReason')}</p>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="grid h-full place-items-center p-3">
            <EmptyState
              icon={<FileText width={32} height={32} />}
              title={t('recipe.atlas.selectRow')}
              copy={t('recipe.atlas.noRowLoaded')}
            />
          </div>
        )}
      </aside>
    </RecipeOptionsPanel>
  );
}

function AtlasRowGuideTab({
  activeRun,
  selectedRow,
  providerBlock,
  handleQueueRow,
  canQueue,
  activeProviderId,
  handleBlockRow,
  busy,
  rowCatalogImageId,
  setRowCatalogImageId,
  images,
  handleImportRow,
}: {
  activeRun: NonNullable<SpriteAtlasRecipeViewModel['activeRun']>;
  selectedRow: NonNullable<SpriteAtlasRecipeViewModel['selectedRow']>;
} & Pick<
  SpriteAtlasRecipeViewModel,
  | 'providerBlock'
  | 'handleQueueRow'
  | 'canQueue'
  | 'activeProviderId'
  | 'handleBlockRow'
  | 'busy'
  | 'rowCatalogImageId'
  | 'setRowCatalogImageId'
  | 'images'
  | 'handleImportRow'
>) {
  const { t } = useT();
  return (
    <div className="grid gap-3">
      <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-2">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-normal text-[color:var(--wb-muted)]">
            {t('recipe.atlas.layoutGuide')}
          </span>
          <FileText width={14} height={14} className="text-[color:var(--wb-muted)]" />
        </div>
        <img
          src={getSpriteAtlasLayoutGuideUrl(activeRun.id, selectedRow.id)}
          alt=""
          className="h-auto w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-black object-contain"
        />
      </div>

      {providerBlock ? (
        <p role="status" className="break-words text-xs text-[color:var(--wb-warning)]">
          {providerBlock}
        </p>
      ) : null}

      <div className="flex min-w-0 flex-wrap gap-2">
        <Button
          variant="ghost"
          type="button"
          onClick={handleQueueRow}
          disabled={!canQueue}
          className="inline-flex min-h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] px-3 text-xs font-semibold tracking-normal text-[color:var(--wb-info)] hover:bg-[color:color-mix(in_srgb,var(--wb-info)_15%,transparent)]"
        >
          <ClipboardList width={15} height={15} className="shrink-0" />
          <span className="truncate">
            {activeProviderId
              ? t(
                  selectedRow.status === 'blocked'
                    ? 'recipe.atlas.retryWith'
                    : 'recipe.atlas.queueWith',
                  { provider: providerName(activeProviderId) },
                )
              : t('recipe.atlas.chooseProvider')}
          </span>
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={handleBlockRow}
          disabled={busy}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] px-3 text-xs font-bold tracking-normal text-[color:var(--wb-danger)] hover:bg-[color:color-mix(in_srgb,var(--wb-danger)_15%,transparent)]"
        >
          <AlertTriangle width={15} height={15} className="shrink-0" />
          {t('recipe.atlas.block')}
        </Button>
      </div>

      <div className="flex items-end gap-2">
        <Field className="grid min-w-0 flex-1 gap-1">
          <FieldLabel
            aria-label={t('recipe.atlas.rowSourceImage')}
            className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]"
          >
            {t('recipe.atlas.sourceImage')}
          </FieldLabel>
          <Select<string>
            modal={false}
            value={String(rowCatalogImageId)}
            onValueChange={(nextValue: string | null) => setRowCatalogImageId(nextValue ?? '')}
            items={[
              { value: String(''), label: t('recipe.atlas.chooseLibraryImage') },
              ...[
                images.map((image) => ({
                  value: String(image.id),
                  label: String(formatSourceImageLabel(image)),
                })),
              ]
                .flat()
                .filter((item) => item != null && typeof item === 'object'),
            ]}
          >
            <SelectTrigger
              aria-label={t('recipe.atlas.rowSourceImage')}
              className="min-h-10 w-full rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] px-2 text-sm text-[color:var(--wb-ink)]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String('')}>{t('recipe.atlas.chooseLibraryImage')}</SelectItem>
              {images.map((image) => (
                <SelectItem key={image.id} value={String(image.id)}>
                  {formatSourceImageLabel(image)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-[color:var(--wb-muted)]">
            {t('recipe.atlas.importHint', { section: t('settings.group.sources') })}
          </span>
        </Field>
        <Button
          variant="ghost"
          type="button"
          onClick={handleImportRow}
          disabled={busy || !rowCatalogImageId}
          aria-label={t('recipe.atlas.importRow')}
          className="inline-flex min-h-10 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] px-3 text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] "
        >
          <FileImport width={15} height={15} />
        </Button>
      </div>
    </div>
  );
}

function AtlasConfiguration({
  activeRun,
  contract,
  assetKindFilter,
  setAssetKindFilter,
  filteredPresets,
  selectPreset,
  setRecipeParam,
  currentPreset,
  handleCreateRun,
  busy,
  providerBlock,
  prepareRequirement,
}: Pick<
  SpriteAtlasRecipeViewModel,
  | 'activeRun'
  | 'contract'
  | 'assetKindFilter'
  | 'setAssetKindFilter'
  | 'filteredPresets'
  | 'selectPreset'
  | 'setRecipeParam'
  | 'currentPreset'
  | 'handleCreateRun'
  | 'busy'
  | 'providerBlock'
  | 'prepareRequirement'
>) {
  const { t } = useT();
  return (
    <RecipeControls>
      <details open={!activeRun} className="recipe-draft-settings">
        <summary>{t('recipe.atlas.newAtlasSettings')}</summary>
        <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] shadow-2xl">
          <div className="border-b border-[color:var(--wb-line)] p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-info)] ">
                  {t('recipe.atlas.workflowLabel')}
                </div>
                <h2 className="mt-1 truncate text-base font-semibold text-[color:var(--wb-ink)]">
                  {t('recipe.atlas.title')}
                </h2>
                <p className="mt-1 truncate text-xs text-[color:var(--wb-muted)]">
                  {labelFrom(ASSET_KIND_LABEL_KEYS, contract.assetKind)} /{' '}
                  {labelFrom(EXTRACTION_MODE_LABEL_KEYS, contract.extractionMode)}
                </p>
              </div>
              <span className="grid size-10 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ">
                <Package width={20} height={20} />
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-2">
              <Metric label={t('recipe.atlas.metric.rows')} value={String(contract.rows.length)} />
              <Metric
                label={t('recipe.atlas.metric.frames')}
                value={String(getFrameTotal(contract.rows))}
              />
              <Metric label={t('recipe.atlas.metric.cell')} value={`${contract.cell.width}px`} />
            </div>
          </div>

          <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
            <div className="mb-3 flex flex-wrap gap-1.5">
              {(['all', ...SPRITE_ATLAS_ASSET_KINDS] as const).map((kind) => (
                <FilterChip
                  key={kind}
                  value={kind}
                  active={assetKindFilter === kind}
                  onSelect={setAssetKindFilter}
                >
                  {kind === 'all' ? t('recipe.atlas.filter.all') : t(ASSET_KIND_LABEL_KEYS[kind])}
                </FilterChip>
              ))}
            </div>

            <div className="grid gap-2">
              {filteredPresets.map((preset) => {
                const active = preset.id === contract.presetId;
                const text = presetText(preset);
                return (
                  <Button
                    variant="ghost"
                    key={preset.id}
                    type="button"
                    onClick={() => selectPreset(preset)}
                    aria-pressed={active}
                    className={`group grid w-full min-w-0 grid-cols-1 justify-stretch gap-2 rounded-[var(--wb-radius)] border p-3 text-left whitespace-normal transition-[background-color,border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-[color:var(--wb-border)] ${
                      active
                        ? 'border-[color:var(--wb-line)] bg-accent-tint'
                        : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">
                          {text.name}
                        </div>
                        <div className="mt-0.5 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
                          {t('recipe.atlas.presetMeta', {
                            rows: preset.rows,
                            frames: preset.frames,
                            width: preset.cell.width,
                          })}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-[var(--wb-radius)] border px-1.5 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getPresetTone(
                          preset.assetKind,
                        )}`}
                      >
                        {labelFrom(ASSET_KIND_LABEL_KEYS, preset.assetKind)}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-[color:var(--wb-muted)]">
                      {text.description}
                    </p>
                  </Button>
                );
              })}
            </div>

            <div className="mt-4 grid min-w-0 grid-cols-1 gap-2">
              <SelectField
                label={t('recipe.atlas.styleField')}
                value={contract.stylePreset}
                onChange={(value) => setRecipeParam('stylePreset', value)}
                options={STYLE_PRESETS}
                getLabel={(value) => labelFrom(STYLE_PRESET_LABEL_KEYS, value)}
              />
              <div className="min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-2 py-2 text-xs text-[color:var(--wb-muted)]">
                {contract.workflowLane === 'static-items'
                  ? t('recipe.atlas.staticItemsHint')
                  : t('recipe.atlas.laneHint', {
                      lane: labelFrom(WORKFLOW_LANE_LABEL_KEYS, contract.workflowLane),
                    })}
              </div>
            </div>
          </div>

          <div className="border-t border-[color:var(--wb-line)] p-3">
            {currentPreset && (
              <div className="mb-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-2 text-xs leading-relaxed text-[color:var(--wb-muted)]">
                {presetText(currentPreset).description}
              </div>
            )}
            <RecipePrimaryAction
              execute={handleCreateRun}
              disabled={busy || Boolean(prepareRequirement)}
            >
              {providerBlock ? (
                <p
                  role="status"
                  className="mb-2 break-words text-xs text-[color:var(--wb-warning)]"
                >
                  {providerBlock}
                </p>
              ) : null}
              <Button
                variant="default"
                type="button"
                onClick={handleCreateRun}
                disabled={busy || Boolean(prepareRequirement)}
                aria-describedby={
                  prepareRequirement ? 'sprite-atlas-prepare-requirement' : undefined
                }
                className="min-h-(--control-height) w-full min-w-0 disabled:cursor-not-allowed"
              >
                {busy ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Plus width={15} height={15} />
                )}
                {t('recipe.atlas.prepareRun')}
              </Button>
              {prepareRequirement && (
                <p
                  id="sprite-atlas-prepare-requirement"
                  className="mt-2 text-xs text-[color:var(--wb-muted)]"
                >
                  {prepareRequirement}
                </p>
              )}
            </RecipePrimaryAction>
          </div>
        </aside>
      </details>
    </RecipeControls>
  );
}

function AtlasRunOutput({
  rowQuery,
  setRowQuery,
  rowStatusFilter,
  setRowStatusFilter,
  rowCounts,
  missingJobRows,
  setStageMatte,
  stageMatte,
  selectedRow,
  activeRun,
  playbackFrame,
  setPlaybackFrame,
  visibleRows,
  setSelectedRowId,
  setInspectorTab,
}: Pick<
  SpriteAtlasRecipeViewModel,
  | 'rowQuery'
  | 'setRowQuery'
  | 'rowStatusFilter'
  | 'setRowStatusFilter'
  | 'rowCounts'
  | 'missingJobRows'
  | 'setStageMatte'
  | 'stageMatte'
  | 'selectedRow'
  | 'activeRun'
  | 'playbackFrame'
  | 'setPlaybackFrame'
  | 'visibleRows'
  | 'setSelectedRowId'
  | 'setInspectorTab'
>) {
  const { t } = useT();
  if (!activeRun) return null;
  return (
    <section className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-end gap-2 border-b border-[color:var(--wb-line)] p-3">
        <label className="grid min-w-[min(100%,14rem)] flex-1 basis-56 gap-1">
          <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            {t('recipe.atlas.searchRows')}
          </span>
          <span className="relative min-w-0">
            <Search
              width={14}
              height={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--wb-dim)]"
              aria-hidden="true"
            />
            <Input
              value={rowQuery}
              onChange={(event) => setRowQuery(event.target.value)}
              placeholder={t('recipe.atlas.searchPlaceholder')}
              className="h-9 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] pl-9 pr-3 text-xs text-[color:var(--wb-ink)] outline-none placeholder:text-[color:var(--wb-dim)] transition focus-visible:outline-2 focus-visible:outline-[color:var(--wb-accent-ink)]"
            />
          </span>
        </label>
        <div className="flex flex-wrap gap-1.5">
          {ROW_STATUS_FILTERS.map((status) => (
            <FilterChip
              key={status}
              value={status}
              active={rowStatusFilter === status}
              onSelect={setRowStatusFilter}
            >
              {status === 'all' ? t('recipe.atlas.filter.all') : t(ROW_STATUS_LABEL_KEYS[status])}
            </FilterChip>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-b border-[color:var(--wb-line)] p-3">
        <Metric label={t('recipe.atlas.row.imported')} value={String(rowCounts.raw_imported)} />
        <Metric label={t('recipe.atlas.row.blocked')} value={String(rowCounts.blocked)} />
        <Metric label={t('recipe.atlas.metric.open')} value={String(missingJobRows.length)} />
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
        <AtlasOutputPreview
          activeRun={activeRun}
          selectedRow={selectedRow}
          stageMatte={stageMatte}
          setStageMatte={setStageMatte}
          playbackFrame={playbackFrame}
          setPlaybackFrame={setPlaybackFrame}
        />
        {visibleRows.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2">
            {visibleRows.map((row) => (
              <Button
                variant="ghost"
                type="button"
                key={row.id}
                onClick={() => {
                  setSelectedRowId(row.id);
                  setInspectorTab('guide');
                }}
                aria-pressed={selectedRow?.id === row.id}
                className={`group flex min-h-[96px] flex-col justify-between rounded-[var(--wb-radius)] border p-3 text-left transition-[background-color,border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-[color:var(--wb-border)] ${
                  selectedRow?.id === row.id
                    ? 'border-[color:var(--wb-line)] bg-accent-tint'
                    : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">
                      {row.id}
                    </div>
                    <div className="mt-1 font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                      {t('recipe.atlas.rowMeta', {
                        frames: row.frames,
                        status: t(ROW_STATUS_LABEL_KEYS[row.status]),
                      })}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-[var(--wb-radius)] border px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getRowTone(
                      row,
                    )}`}
                  >
                    {t(ROW_STATUS_LABEL_KEYS[row.status])}
                  </span>
                </div>
                {row.blocked && (
                  <p className="mt-2 line-clamp-2 text-xs text-[color:var(--wb-danger)] ">
                    {row.blocked.userMessage}
                  </p>
                )}
              </Button>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Search width={30} height={30} />}
            title={t('recipe.atlas.noMatchingRows')}
            copy={t('recipe.atlas.clearFilters')}
          />
        )}
      </div>
    </section>
  );
}

function AtlasStage({
  activeRun,
  contract,
  runAction,
  refreshRuns,
  busy,
  handleSyncRun,
  activeProviderId,
  providerBlock,
  handleQueueRow,
  canQueue,
  handleComposeFixture,
  handleCompose,
  canCompose,
  handleRunQa,
  pipeline,
  error,
  message,
  rowQuery,
  setRowQuery,
  rowStatusFilter,
  setRowStatusFilter,
  rowCounts,
  missingJobRows,
  setStageMatte,
  stageMatte,
  selectedRow,
  playbackFrame,
  setPlaybackFrame,
  visibleRows,
  setSelectedRowId,
  setInspectorTab,
}: Pick<
  SpriteAtlasRecipeViewModel,
  | 'activeRun'
  | 'contract'
  | 'runAction'
  | 'refreshRuns'
  | 'busy'
  | 'handleSyncRun'
  | 'activeProviderId'
  | 'providerBlock'
  | 'handleQueueRow'
  | 'canQueue'
  | 'handleComposeFixture'
  | 'handleCompose'
  | 'canCompose'
  | 'handleRunQa'
  | 'pipeline'
  | 'error'
  | 'message'
  | 'rowQuery'
  | 'setRowQuery'
  | 'rowStatusFilter'
  | 'setRowStatusFilter'
  | 'rowCounts'
  | 'missingJobRows'
  | 'setStageMatte'
  | 'stageMatte'
  | 'selectedRow'
  | 'playbackFrame'
  | 'setPlaybackFrame'
  | 'visibleRows'
  | 'setSelectedRowId'
  | 'setInspectorTab'
>) {
  const { t } = useT();
  return (
    <div
      data-recipe-stage
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-canvas)] xl:row-span-2"
    >
      <div className="border-b border-[color:var(--wb-line)] p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <AtlasRunHeading activeRun={activeRun} contract={contract} />

          <AtlasRunActions
            activeRun={activeRun}
            runAction={runAction}
            refreshRuns={refreshRuns}
            busy={busy}
            handleSyncRun={handleSyncRun}
            activeProviderId={activeProviderId}
            handleQueueRow={handleQueueRow}
            canQueue={canQueue}
            handleComposeFixture={handleComposeFixture}
            handleCompose={handleCompose}
            canCompose={canCompose}
            handleRunQa={handleRunQa}
          />
        </div>

        <p className="mt-3 text-sm font-semibold">
          {t('recipe.atlas.currentStep', {
            step:
              pipeline.find((stage) => stage.state !== 'complete')?.label ??
              t('recipe.atlas.step.review'),
          })}
        </p>
        {activeRun && (
          <p className="mt-3 text-sm text-[color:var(--wb-ink)]">
            {activeRun.rows.some((row) => !row.rawPath)
              ? t('recipe.atlas.next.importRows')
              : activeRun.status === 'composed' || activeRun.status === 'qa_passed'
                ? t('recipe.atlas.next.review')
                : t('recipe.atlas.next.compose')}
          </p>
        )}
        <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(90px,1fr))] gap-1.5">
          {pipeline.map((stage) => (
            <PipelineStep key={stage.id} stage={stage} />
          ))}
        </div>
      </div>

      {providerBlock && !error && (
        <div
          role="status"
          className="m-3 flex items-start gap-2 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-warning)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] p-3 text-sm text-[color:var(--wb-warning)]"
        >
          <AlertTriangle width={16} height={16} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{providerBlock}</span>
        </div>
      )}
      {error && (
        <div className="m-3 flex items-start gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] p-3 text-sm text-[color:var(--wb-danger)] ">
          <AlertTriangle width={16} height={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="m-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] p-3 text-sm text-[color:var(--wb-success)] ">
          {message}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-hidden">
        {activeRun ? (
          <AtlasRunOutput
            rowQuery={rowQuery}
            setRowQuery={setRowQuery}
            rowStatusFilter={rowStatusFilter}
            setRowStatusFilter={setRowStatusFilter}
            rowCounts={rowCounts}
            missingJobRows={missingJobRows}
            setStageMatte={setStageMatte}
            stageMatte={stageMatte}
            selectedRow={selectedRow}
            activeRun={activeRun}
            playbackFrame={playbackFrame}
            setPlaybackFrame={setPlaybackFrame}
            visibleRows={visibleRows}
            setSelectedRowId={setSelectedRowId}
            setInspectorTab={setInspectorTab}
          />
        ) : (
          <div className="grid h-full place-items-center p-3">
            <EmptyState
              icon={<Folder width={34} height={34} />}
              title={t('recipe.atlas.noAtlasRun')}
              copy={t('recipe.atlas.noAtlasRunHint')}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function AtlasRowPrompt({
  activeRun,
  selectedRow,
  isPromptLoading,
  promptError,
  selectedPrompt,
}: Pick<
  SpriteAtlasRecipeViewModel,
  'activeRun' | 'selectedRow' | 'isPromptLoading' | 'promptError' | 'selectedPrompt'
>) {
  const { t } = useT();
  if (!activeRun || !selectedRow) return null;
  return (
    <div className="grid gap-3">
      <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-normal text-[color:var(--wb-muted)]">
            {t('recipe.atlas.tab.prompt')}
          </span>
          {isPromptLoading && <Loader2 size={14} className="animate-spin" />}
        </div>
        {promptError ? (
          <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
            {t('recipe.atlas.promptUnavailable', { error: promptError })}
          </p>
        ) : (
          <pre className="custom-scrollbar max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-[11px] leading-relaxed text-[color:var(--wb-ink)]">
            {isPromptLoading ? t('recipe.atlas.loadingPrompt') : selectedPrompt}
          </pre>
        )}
      </div>
      {activeRun.contract.rows.find((row) => row.id === selectedRow.id)?.mirrorPair ? (
        <p className="text-xs text-[color:var(--wb-muted)]">{t('recipe.atlas.noMirror')}</p>
      ) : null}
    </div>
  );
}

function AtlasRunHeading({
  activeRun,
  contract,
}: Pick<SpriteAtlasRecipeViewModel, 'activeRun' | 'contract'>) {
  const { t } = useT();
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span
          className={`rounded-[var(--wb-radius)] border px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getRunTone(
            activeRun?.status,
          )}`}
        >
          {activeRun ? t(STAGE_LABEL_KEYS[activeRun.status]) : t('recipe.atlas.noRun')}
        </span>
        <h3 className="truncate text-sm font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {activeRun?.title ?? t('recipe.atlas.workbench')}
        </h3>
      </div>
      {activeRun ? (
        <p className="mt-1 truncate font-mono text-[11px] text-[color:var(--wb-muted)]">
          {activeRun.qa?.mode === 'fixture_smoke'
            ? t('recipe.atlas.testCheckOnly')
            : `${labelFrom(WORKFLOW_LANE_LABEL_KEYS, activeRun.contract.workflowLane)} · ${labelFrom(FRAME_SEMANTICS_LABEL_KEYS, activeRun.contract.frameSemantics)} · ${activeRun.contract.camera}`}
        </p>
      ) : (
        <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
          {t('recipe.atlas.prepareSummary', {
            rows: contract.rows.length,
            frames: getFrameTotal(contract.rows),
            width: contract.cell.width,
          })}
        </p>
      )}
    </div>
  );
}

const AtlasRunActions = React.memo(function AtlasRunActions({
  activeRun,
  runAction,
  refreshRuns,
  busy,
  handleSyncRun,
  activeProviderId,
  handleQueueRow,
  canQueue,
  handleComposeFixture,
  handleCompose,
  canCompose,
  handleRunQa,
}: Pick<
  SpriteAtlasRecipeViewModel,
  | 'activeRun'
  | 'runAction'
  | 'refreshRuns'
  | 'busy'
  | 'handleSyncRun'
  | 'activeProviderId'
  | 'handleQueueRow'
  | 'canQueue'
  | 'handleComposeFixture'
  | 'handleCompose'
  | 'canCompose'
  | 'handleRunQa'
>) {
  const { t } = useT();
  return (
    <div className="flex flex-wrap gap-2">
      <IconButton
        label={t('recipe.atlas.refresh')}
        onClick={() => void runAction(refreshRuns, t('recipe.atlas.message.runsRefreshed'))}
        disabled={busy}
      >
        <RefreshCw width={14} height={14} />
      </IconButton>
      <IconButton
        label={t('recipe.atlas.sync')}
        onClick={handleSyncRun}
        disabled={busy || !activeRun}
      >
        <DataTransferBoth width={14} height={14} />
      </IconButton>
      <IconButton
        label={
          activeProviderId
            ? t('recipe.atlas.queueSelectedWith', { provider: providerName(activeProviderId) })
            : t('recipe.atlas.chooseProvider')
        }
        onClick={handleQueueRow}
        disabled={!canQueue}
        tone="sky"
      >
        <ClipboardList width={14} height={14} />
      </IconButton>
      <details className="relative">
        <summary className="cursor-pointer rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 py-2 text-xs">
          {t('recipe.atlas.diagnostics')}
        </summary>
        <div className="absolute right-0 z-50 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-bar)] p-3 shadow-lg">
          <p className="mb-2 text-xs text-[color:var(--wb-ink)]">
            {t('recipe.atlas.diagnosticsHint')}
          </p>
          <IconButton
            label={t('recipe.atlas.composeTest')}
            onClick={handleComposeFixture}
            disabled={busy || !activeRun}
            tone="amber"
          >
            <Package width={14} height={14} />
          </IconButton>
        </div>
      </details>
      <IconButton
        label={t('recipe.atlas.composeRows')}
        onClick={handleCompose}
        disabled={busy || !activeRun || !canCompose}
        tone="sky"
      >
        <Package width={14} height={14} />
      </IconButton>
      <IconButton
        label={t('recipe.atlas.acceptVisualCheck')}
        onClick={() => {
          if (!activeRun) return;
          void runAction(
            () => acceptSpriteAtlasVisualReview(activeRun.id),
            t('recipe.atlas.message.visualAccepted'),
          );
        }}
        disabled={busy || !activeRun || !['composed', 'qa_passed'].includes(activeRun.status)}
        tone="emerald"
      >
        <Check width={14} height={14} />
      </IconButton>
      <IconButton
        label={t('recipe.atlas.technicalCheck')}
        onClick={handleRunQa}
        disabled={busy || !activeRun || !['composed', 'qa_passed'].includes(activeRun.status)}
        tone="emerald"
      >
        <Check width={14} height={14} />
      </IconButton>
    </div>
  );
});

function AtlasOutputPreview({
  activeRun,
  selectedRow,
  stageMatte,
  setStageMatte,
  playbackFrame,
  setPlaybackFrame,
}: Pick<
  SpriteAtlasRecipeViewModel,
  | 'activeRun'
  | 'selectedRow'
  | 'stageMatte'
  | 'setStageMatte'
  | 'playbackFrame'
  | 'setPlaybackFrame'
>) {
  const { t } = useT();
  if (!activeRun) return null;
  return (
    <section className="mb-3 grid gap-3" aria-label={t('recipe.atlas.output')}>
      <div className="flex flex-wrap gap-1.5">
        {STAGE_MATTES.map((matte) => (
          <Button
            variant="ghost"
            key={matte}
            type="button"
            onClick={() => setStageMatte(matte)}
            aria-pressed={stageMatte === matte}
            className={`min-h-8 rounded-[var(--wb-radius)] border px-2 text-xs ${
              stageMatte === matte
                ? 'border-sky-400/40 text-[color:var(--wb-ink)]'
                : 'border-[color:var(--wb-line)] text-[color:var(--wb-muted)]'
            }`}
          >
            {t(STAGE_MATTE_LABEL_KEYS[matte])}
          </Button>
        ))}
      </div>
      {selectedRow && (selectedRow.status === 'extracted' || activeRun.status === 'qa_passed') ? (
        <div
          className={`rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-2 ${stageMatteClass(stageMatte)}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[color:var(--wb-muted)]">
            <span>
              {t('recipe.atlas.frameLabel', { row: selectedRow.id, frame: playbackFrame })}
              {activeRun.qa?.mode === 'fixture_smoke' ? ` · ${t('recipe.atlas.testTag')}` : ''}
            </span>
            <Button
              variant="ghost"
              type="button"
              onClick={() => setPlaybackFrame((frame) => (frame % selectedRow.frames) + 1)}
              className="min-h-8 px-2"
            >
              {t('recipe.atlas.nextFrame')}
            </Button>
          </div>
          <img
            src={getSpriteAtlasFrameUrl(activeRun.id, selectedRow.id, playbackFrame)}
            alt={t('recipe.atlas.frameLabel', { row: selectedRow.id, frame: playbackFrame })}
            className={`mx-auto h-auto max-h-80 w-auto object-contain ${
              activeRun.contract.stylePreset === 'pixel-art' ? '[image-rendering:pixelated]' : ''
            }`}
          />
        </div>
      ) : activeRun.status === 'composed' || activeRun.status === 'qa_passed' ? (
        <div
          className={`rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-2 ${stageMatteClass(stageMatte)}`}
        >
          <img
            src={getSpriteAtlasAtlasUrl(activeRun.id)}
            alt={t('recipe.atlas.composedAtlas')}
            className={`h-auto w-full object-contain ${
              activeRun.contract.stylePreset === 'pixel-art' ? '[image-rendering:pixelated]' : ''
            }`}
          />
        </div>
      ) : (
        <EmptyState
          icon={<Package width={28} height={28} />}
          title={t('recipe.atlas.notComposed')}
          copy={t('recipe.atlas.notComposedHint')}
        />
      )}

      <AtlasQaReport activeRun={activeRun} />
    </section>
  );
}

function AtlasQaReport({ activeRun }: Pick<SpriteAtlasRecipeViewModel, 'activeRun'>) {
  const { t } = useT();
  if (!activeRun?.qa) return null;
  return (
    <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-3 text-xs text-[color:var(--wb-ink)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold tracking-normal text-[color:var(--wb-muted)]">
          {t('recipe.atlas.checkReport')}
        </span>
        <span className="font-mono text-[color:var(--wb-muted)]">
          {labelFrom(QA_MODE_LABEL_KEYS, activeRun.qa.mode)}
        </span>
      </div>
      <p className="mt-2 text-[color:var(--wb-ink)]">{activeRun.qa.summary}</p>
      {activeRun.qa.issues.length > 0 && (
        <ul className="mt-2 grid gap-1 text-[color:var(--wb-warning)] ">
          {activeRun.qa.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
