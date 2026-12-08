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
import {
  RecipeControls,
  useWorkflowPrompt,
  RecipePrimaryAction,
  RecipeOptionsPanel,
} from './RecipeWorkbenchContext';
import React from 'react';
import {
  WarningTriangle as AlertTriangle,
  Check,
  DataTransferBoth,
  NavArrowDown as ChevronDown,
  List as ClipboardList,
  Import as FileImport,
  Page as FileText,
  Folder,
  Package,
  Plus,
  Refresh as RefreshCw,
  Search,
} from 'iconoir-react';
import { buildGeneratedImageContextAttachment } from '../../hooks/useGenerationConfig';
import {
  createSpriteAtlasContract,
  createSpriteAtlasContractParams,
  isSpriteAtlasIdleRow,
  SPRITE_ATLAS_ASSET_KINDS,
  type SpriteAtlasAssetKind,
  type SpriteAtlasPresetSummary,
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
import { DemandMountedGsapDropdown } from '../ui/DemandMountedGsapDropdown';
import { formatDateTime } from '../../lib/i18n';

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

const STAGE_LABELS: Record<SpriteAtlasRun['status'], string> = {
  draft: 'Draft',
  prepared: 'Prepared',
  waiting_for_rows: 'Waiting',
  ready_to_extract: 'Ready',
  composed: 'Composed',
  qa_passed: 'Technical pass',
  blocked: 'Blocked',
};

const ROW_STATUS_LABELS: Record<SpriteAtlasRowStatus, string> = {
  planned: 'Planned',
  generating: 'Queued',
  raw_imported: 'Imported',
  blocked: 'Blocked',
  extracted: 'Extracted',
};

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
    return 'border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] ';
  if (row.status === 'raw_imported' || row.status === 'extracted') {
    return 'border-[color:var(--wb-success)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] ';
  }
  if (row.status === 'generating') {
    return 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ';
  }
  return 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
}

function getRunTone(status: SpriteAtlasRun['status'] | null | undefined) {
  if (status === 'blocked')
    return 'border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] ';
  if (status === 'qa_passed') {
    return 'border-[color:var(--wb-success)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] ';
  }
  if (status === 'ready_to_extract' || status === 'composed') {
    return 'border-[color:color-mix(in_srgb,var(--wb-warning)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)] ';
  }
  return 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ';
}

function getPresetTone(assetKind: SpriteAtlasAssetKind) {
  if (assetKind === 'tileset')
    return 'border-[color:var(--wb-success)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] ';
  if (assetKind === 'texture')
    return 'border-[color:color-mix(in_srgb,var(--wb-warning)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)] ';
  if (assetKind === 'asset') return 'border-pink-500/2 bg-pink-500/10 text-pink-200';
  if (assetKind === 'custom')
    return 'border-[color:var(--wb-accent)] bg-[color:var(--wb-segment-selected)] text-[color:var(--wb-accent-ink)]';
  return 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ';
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
  return `${typeof rowId === 'string' && rowId ? rowId : 'Library image'}${when}`;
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
      label: 'Prepare',
      detail: run ? `${total} rows` : 'No run',
      state: run ? 'complete' : 'idle',
    },
    {
      id: 'handoff',
      label: 'Queue',
      detail: `${jobs}/${total || 0} queued`,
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
      label: 'Import',
      detail: `${imported}/${total || 0} rows`,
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
      label: 'Compose',
      detail:
        run?.qa?.mode === 'fixture_smoke'
          ? 'Fixture artifact'
          : run?.status === 'composed' || run?.status === 'qa_passed'
            ? 'atlas.png'
            : 'pending',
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
      label: 'Technical check',
      detail:
        run?.qa?.mode === 'fixture_smoke' ? 'Fixture only' : run?.qa?.ok ? 'Pass' : 'not passed',
      state:
        run?.status === 'blocked'
          ? 'blocked'
          : run?.qa?.ok && run.qa.technical?.representative
            ? 'complete'
            : 'idle',
    },
    {
      id: 'visual',
      label: 'Visual check',
      detail: run?.visualReview?.status === 'accepted' ? 'Accepted' : 'Pending',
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
      ? 'This preset has no rows. Choose a preset with rows to prepare a run.'
      : !hasPrepareInput
        ? 'Add a prompt or a reference image to prepare a run.'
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
  const pipeline = React.useMemo(() => buildPipeline(activeRun), [activeRun]);
  const currentPreset = presets.find((preset) => preset.id === contract.presetId);
  const busy = isBusy || isGenerating;
  const canQueue = Boolean(
    !busy && activeRun && selectedRow && activeProviderId && selectedPrompt && !promptError,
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
    label: 'Atlas prompt',
    placeholder: 'Describe the character, appearance, and actions for this atlas…',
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
      'Run prepared.',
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
    if (!activeProviderId) {
      setError('Choose a provider before queueing this row.');
      return;
    }
    if (!selectedPrompt || promptError) {
      setError(`The ${selectedRow.id} prompt is not loaded.`);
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
        setError(
          `The ${anchor.rowId} anchor image is not in this workspace. Import ${anchor.rowId} again before queueing ${rowId}.`,
        );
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
            setError(`Queued with ${job.providerId}.`);
          }
          setMessage(
            job.providerId === 'codex'
              ? `${rowId} queued with Codex.`
              : `${rowId} queued with ${job.providerId ?? 'the selected provider'}.`,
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
    refetchRun,
    selectedPrompt,
    selectedRow,
  ]);

  const handleImportRow = () => {
    if (!activeRun || !selectedRow || !rowCatalogImageId) return;
    void runAction(
      () =>
        importSpriteAtlasRow(activeRun.id, {
          rowId: selectedRow.id,
          catalogImageId: rowCatalogImageId,
        }),
      'Row imported.',
    );
  };

  const handleSyncRun = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(() => reconcileSpriteAtlasRun(activeRun.id), 'Rows synced with their jobs.');
  }, [activeRun, runAction]);

  const handleBlockRow = () => {
    if (!activeRun || !selectedRow) return;
    void runAction(
      () =>
        importSpriteAtlasRow(activeRun.id, {
          rowId: selectedRow.id,
          blocked: {
            status: 'blocked',
            reasonKind: 'imagegen_unavailable',
            userMessage: 'Image generation is unavailable for this row.',
            suggestion: 'Reconnect Codex/imagegen or import a real generated row strip.',
          },
        }),
      'Blocked sidecar written.',
    );
  };

  const handleComposeFixture = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(
      () => composeSpriteAtlasFixture(activeRun.id),
      'Fixture atlas written to the run fixture folder. The run status did not change.',
    );
  }, [activeRun, runAction]);

  const handleCompose = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(() => composeSpriteAtlas(activeRun.id), 'Production atlas composed.');
  }, [activeRun, runAction]);

  const handleRunQa = React.useCallback(() => {
    if (!activeRun) return;
    void runAction(() => runSpriteAtlasQa(activeRun.id), 'QA report written.');
  }, [activeRun, runAction]);

  const selectPreset = (preset: SpriteAtlasPresetSummary) => {
    updateConfig('recipeId', 'sprite-atlas');
    updateConfig('recipeParams', {
      ...getParams(config),
      presetId: preset.id,
      stylePreset: createSpriteAtlasContract({ presetId: preset.id }).stylePreset,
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
  return (
    <div className="studio-surface flex h-full min-h-0 flex-col bg-[color:var(--wb-panel)] text-[color:var(--wb-ink)]">
      <div className="recipe-run-stage">
        <AtlasRowDetails
          activeRun={activeRun}
          selectedRow={selectedRow}
          setInspectorTab={setInspectorTab}
          inspectorTab={inspectorTab}
          handleQueueRow={handleQueueRow}
          canQueue={canQueue}
          activeProviderId={activeProviderId}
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
          <aside className="min-h-0 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] xl:col-start-1 xl:row-start-2">
            <div className="flex items-center justify-between gap-2 border-b border-[color:var(--wb-line)] p-3">
              <div className="text-xs font-semibold tracking-normal text-[color:var(--wb-muted)]">
                Recent Runs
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
                      className={`rounded-[var(--wb-radius)] border p-2 text-left transition hover:border-[color:var(--wb-border)] ${
                        activeRun?.id === run.id
                          ? 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)]'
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
                          {STAGE_LABELS[run.status]}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                        <span>{run.contract.presetId}</span>
                        <span>{formatUpdatedAt(run.updatedAt)}</span>
                      </div>
                    </Button>
                  ))}
                </div>
              ) : (
                <div className="py-5 text-center text-xs text-[color:var(--wb-dim)]">
                  No runs yet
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
  onChange: (value: string) => void;
  className?: string;
}> = ({ label, value, options, onChange, className = '' }) => {
  const [isOpen, setIsOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const labelId = React.useId();
  const listboxId = React.useId();

  return (
    <div
      className={`grid gap-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)] ${className}`}
    >
      <span id={labelId}>{label}</span>
      <div className="relative">
        <Button
          variant="ghost"
          ref={triggerRef}
          type="button"
          onClick={() => setIsOpen((open) => !open)}
          aria-labelledby={labelId}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-[var(--wb-radius)] border px-2 text-left text-sm font-bold normal-case tracking-normal transition-[background-color,border-color,color,transform] ${
            isOpen
              ? 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-ink)]'
              : 'border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] text-[color:var(--wb-ink)] hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)]'
          }`}
        >
          <span className="truncate">{value}</span>
          <ChevronDown
            width={14}
            height={14}
            className={`shrink-0 text-[color:var(--wb-muted)] transition-[color,transform] ${
              isOpen ? 'rotate-180 text-[color:var(--wb-info)] ' : ''
            }`}
            aria-hidden="true"
          />
        </Button>
        <DemandMountedGsapDropdown
          portal
          id={listboxId}
          open={isOpen}
          onOpenChange={setIsOpen}
          triggerRef={triggerRef}
          placement="bottom-left"
          role="listbox"
          aria-labelledby={labelId}
          className="max-h-64 w-[var(--dropdown-trigger-width)] min-w-40 overflow-y-auto overscroll-contain rounded-[var(--wb-radius)] p-1"
        >
          {options.map((option) => {
            const selected = option === value;
            return (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={selected}
                data-dropdown-item
                onClick={() => {
                  onChange(option);
                  setIsOpen(false);
                }}
                className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-[var(--wb-radius)] px-2 py-1.5 text-left text-xs font-bold normal-case tracking-normal transition-[background-color,color] ${
                  selected
                    ? 'bg-sky-500/18 text-[color:var(--wb-ink)]'
                    : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]'
                }`}
              >
                <span className="truncate">{option}</span>
                {selected ? (
                  <Check width={12} height={12} className="shrink-0 text-[color:var(--wb-info)] " />
                ) : null}
              </button>
            );
          })}
        </DemandMountedGsapDropdown>
      </div>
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
          ? 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_15%,transparent)] text-[color:var(--wb-ink)]'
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
      ? 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)]  hover:bg-[color:color-mix(in_srgb,var(--wb-info)_15%,transparent)]'
      : tone === 'amber'
        ? 'border-[color:color-mix(in_srgb,var(--wb-warning)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)]  hover:bg-[color:color-mix(in_srgb,var(--wb-warning)_15%,transparent)]'
        : tone === 'emerald'
          ? 'border-[color:color-mix(in_srgb,var(--wb-success)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)]  hover:bg-[color:color-mix(in_srgb,var(--wb-success)_15%,transparent)]'
          : 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]';
  return (
    <Button
      variant="ghost"
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-9 items-center gap-2 rounded-[var(--wb-radius)] border px-3 text-xs font-bold tracking-normal transition disabled:cursor-not-allowed  ${toneClass}`}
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
      ? 'border-[color:var(--wb-success)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)] '
      : stage.state === 'blocked'
        ? 'border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)] '
        : stage.state === 'active'
          ? 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] '
          : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_3%,transparent)] text-[color:var(--wb-muted)]';
  return (
    <div className={`min-w-0 rounded-[var(--wb-radius)] border p-2 ${tone}`}>
      <div className="break-words text-[length:var(--wbp-label)] font-semibold tracking-normal">
        {stage.label}
      </div>
      <div className="mt-1 break-words font-mono text-[length:var(--wbp-label)] opacity-75">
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
  <div className="grid min-h-44 place-items-center rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_2%,transparent)] p-5 text-center">
    <div>
      <div className="mx-auto grid size-12 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-dim)]">
        {icon}
      </div>
      <p className="mt-3 text-sm font-bold text-[color:var(--wb-ink)]">{title}</p>
      <p className="mt-1 text-xs text-[color:var(--wb-muted)]">{copy}</p>
    </div>
  </div>
);

function AtlasRowDetails({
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
}: Pick<
  SpriteAtlasRecipeViewModel,
  | 'activeRun'
  | 'selectedRow'
  | 'setInspectorTab'
  | 'inspectorTab'
  | 'handleQueueRow'
  | 'canQueue'
  | 'activeProviderId'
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
  return (
    <RecipeOptionsPanel title="Row details">
      <aside className="flex min-h-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] shadow-2xl xl:row-span-2">
        {activeRun && selectedRow ? (
          <>
            <div className="border-b border-[color:var(--wb-line)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                    Row Inspector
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
                  {ROW_STATUS_LABELS[selectedRow.status]}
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
                    {tab}
                  </Button>
                ))}
              </div>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
              {inspectorTab === 'guide' && (
                <div className="grid gap-3">
                  <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-2">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold tracking-normal text-[color:var(--wb-muted)]">
                        Layout Guide
                      </span>
                      <FileText width={14} height={14} className="text-[color:var(--wb-muted)]" />
                    </div>
                    <img
                      src={getSpriteAtlasLayoutGuideUrl(activeRun.id, selectedRow.id)}
                      alt=""
                      className="h-auto w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-black object-contain"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={handleQueueRow}
                      disabled={!canQueue}
                      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] px-3 text-xs font-semibold tracking-normal text-[color:var(--wb-info)]  hover:bg-[color:color-mix(in_srgb,var(--wb-info)_15%,transparent)] "
                    >
                      <ClipboardList width={15} height={15} />
                      {activeProviderId
                        ? `${selectedRow.status === 'blocked' ? 'Retry' : 'Queue'} with ${activeProviderId}`
                        : 'Choose a provider'}
                    </Button>
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={handleBlockRow}
                      disabled={busy}
                      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] px-3 text-xs font-bold tracking-normal text-[color:var(--wb-danger)]  hover:bg-[color:color-mix(in_srgb,var(--wb-danger)_15%,transparent)] "
                    >
                      <AlertTriangle width={15} height={15} />
                      Block
                    </Button>
                  </div>

                  <div className="flex items-end gap-2">
                    <Field className="grid min-w-0 flex-1 gap-1">
                      <FieldLabel
                        aria-label="Row source image"
                        className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]"
                      >
                        Source image
                      </FieldLabel>
                      <Select<string>
                        modal={false}
                        value={String(rowCatalogImageId)}
                        onValueChange={(nextValue: string | null) =>
                          setRowCatalogImageId(nextValue ?? '')
                        }
                        items={[
                          { value: String(''), label: 'Choose a library image' },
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
                          aria-label="Row source image"
                          className="min-h-10 w-full rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] px-2 text-sm text-[color:var(--wb-ink)]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={String('')}>Choose a library image</SelectItem>
                          {images.map((image) => (
                            <SelectItem key={image.id} value={String(image.id)}>
                              {formatSourceImageLabel(image)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <span className="text-xs text-[color:var(--wb-muted)]">
                        Import external images through Settings → Data folder &amp; imports.
                      </span>
                    </Field>
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={handleImportRow}
                      disabled={busy || !rowCatalogImageId}
                      aria-label="Import selected row"
                      className="inline-flex min-h-10 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] px-3 text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] "
                    >
                      <FileImport width={15} height={15} />
                    </Button>
                  </div>
                </div>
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
                  <p>Source hash: {selectedRow.sourceSha256 ?? 'not imported'}</p>
                  {selectedRow.blocked ? (
                    <p>
                      {selectedRow.blocked.userMessage} {selectedRow.blocked.suggestion}
                    </p>
                  ) : (
                    <p>No blocked reason on this row.</p>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="grid h-full place-items-center p-3">
            <EmptyState
              icon={<FileText width={32} height={32} />}
              title="Select a row"
              copy="No row loaded."
            />
          </div>
        )}
      </aside>
    </RecipeOptionsPanel>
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
  | 'prepareRequirement'
>) {
  return (
    <RecipeControls>
      <details open={!activeRun} className="recipe-draft-settings">
        <summary>New atlas configuration</summary>
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] shadow-2xl">
          <div className="border-b border-[color:var(--wb-line)] p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-info)] ">
                  Atlas Recipe
                </div>
                <h2 className="mt-1 truncate text-base font-semibold text-[color:var(--wb-ink)]">
                  Sprite Atlas
                </h2>
                <p className="mt-1 truncate text-xs text-[color:var(--wb-muted)]">
                  {contract.assetKind} / {contract.extractionMode}
                </p>
              </div>
              <span className="grid size-10 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)] text-[color:var(--wb-info)] ">
                <Package width={20} height={20} />
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-2">
              <Metric label="Rows" value={String(contract.rows.length)} />
              <Metric label="Frames" value={String(getFrameTotal(contract.rows))} />
              <Metric label="Cell" value={`${contract.cell.width}px`} />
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
                  {kind}
                </FilterChip>
              ))}
            </div>

            <div className="grid gap-2">
              {filteredPresets.map((preset) => {
                const active = preset.id === contract.presetId;
                return (
                  <Button
                    variant="ghost"
                    key={preset.id}
                    type="button"
                    onClick={() => selectPreset(preset)}
                    aria-pressed={active}
                    className={`group grid gap-2 rounded-[var(--wb-radius)] border p-3 text-left transition-[background-color,border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-[color:var(--wb-border)] ${
                      active
                        ? 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)]'
                        : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">
                          {preset.label}
                        </div>
                        <div className="mt-0.5 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
                          {preset.rows} rows / {preset.frames} frames / {preset.cell.width}px
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-[var(--wb-radius)] border px-1.5 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getPresetTone(
                          preset.assetKind,
                        )}`}
                      >
                        {preset.assetKind}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-[color:var(--wb-muted)]">
                      {preset.description}
                    </p>
                  </Button>
                );
              })}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <SelectField
                label="Style"
                value={contract.stylePreset}
                onChange={(value) => setRecipeParam('stylePreset', value)}
                options={[
                  'pixel-art',
                  'illustration',
                  'painterly',
                  'realistic',
                  'anime',
                  'vector',
                  'custom',
                ]}
              />
              <div className="col-span-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-2 py-2 text-xs text-[color:var(--wb-muted)]">
                {contract.workflowLane === 'static-items'
                  ? ' Irregular items stay in spritesheet-expert.'
                  : ` Lane: ${contract.workflowLane}.`}
              </div>
            </div>
          </div>

          <div className="border-t border-[color:var(--wb-line)] p-3">
            {currentPreset && (
              <div className="mb-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-2 text-xs leading-relaxed text-[color:var(--wb-muted)]">
                {currentPreset.description}
              </div>
            )}
            <RecipePrimaryAction
              execute={handleCreateRun}
              disabled={busy || Boolean(prepareRequirement)}
            >
              <Button
                variant="default"
                type="button"
                onClick={handleCreateRun}
                disabled={busy || Boolean(prepareRequirement)}
                aria-describedby={
                  prepareRequirement ? 'sprite-atlas-prepare-requirement' : undefined
                }
                className=" min-h-11 w-full disabled:cursor-not-allowed "
              >
                {busy ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Plus width={15} height={15} />
                )}
                Prepare Run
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
  if (!activeRun) return null;
  return (
    <section className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-end gap-2 border-b border-[color:var(--wb-line)] p-3">
        <label className="grid min-w-[min(100%,14rem)] flex-1 basis-56 gap-1">
          <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            Search rows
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
              placeholder="Names, jobs, paths"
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
              {status === 'all' ? 'all' : ROW_STATUS_LABELS[status]}
            </FilterChip>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-b border-[color:var(--wb-line)] p-3">
        <Metric label="Imported" value={String(rowCounts.raw_imported)} />
        <Metric label="Blocked" value={String(rowCounts.blocked)} />
        <Metric label="Open" value={String(missingJobRows.length)} />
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
                    ? 'border-[color:color-mix(in_srgb,var(--wb-info)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-info)_10%,transparent)]'
                    : 'border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wb-ink)_4%,transparent)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">
                      {row.id}
                    </div>
                    <div className="mt-1 font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-dim)]">
                      {row.frames} frames / {ROW_STATUS_LABELS[row.status]}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-[var(--wb-radius)] border px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getRowTone(
                      row,
                    )}`}
                  >
                    {ROW_STATUS_LABELS[row.status]}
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
            title="No matching rows"
            copy="Clear search or status filter."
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
  return (
    <main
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
          Current step: {pipeline.find((stage) => stage.state !== 'complete')?.label ?? 'Review'}
        </p>
        {activeRun && (
          <p className="mt-3 text-sm text-[color:var(--wb-ink)]">
            {activeRun.rows.some((row) => !row.rawPath)
              ? 'Next: generate and import the missing row images. Select a row to see its prompt and import controls.'
              : activeRun.status === 'composed' || activeRun.status === 'qa_passed'
                ? 'Atlas composed. Review the extracted cells, then validate the artifact.'
                : 'Rows imported. Compose them into atlas.png and manifest.json.'}
          </p>
        )}
        <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(90px,1fr))] gap-1.5">
          {pipeline.map((stage) => (
            <PipelineStep key={stage.id} stage={stage} />
          ))}
        </div>
      </div>

      {error && (
        <div className="m-3 flex items-start gap-2 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-danger)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-danger)_10%,transparent)] p-3 text-sm text-[color:var(--wb-danger)] ">
          <AlertTriangle width={16} height={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="m-3 rounded-[var(--wb-radius)] border border-[color:color-mix(in_srgb,var(--wb-success)_35%,transparent)] bg-[color:color-mix(in_srgb,var(--wb-success)_10%,transparent)] p-3 text-sm text-[color:var(--wb-success)] ">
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
              title="No Sprite Atlas run"
              copy="Prepare Run writes the row contract. Queue sends one row to the selected provider."
            />
          </div>
        )}
      </div>
    </main>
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
  if (!activeRun || !selectedRow) return null;
  return (
    <div className="grid gap-3">
      <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-normal text-[color:var(--wb-muted)]">
            Prompt
          </span>
          {isPromptLoading && <Loader2 size={14} className="animate-spin" />}
        </div>
        {promptError ? (
          <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
            Prompt unavailable: {promptError}
          </p>
        ) : (
          <pre className="custom-scrollbar max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-[11px] leading-relaxed text-[color:var(--wb-ink)]">
            {isPromptLoading ? 'Loading prompt…' : selectedPrompt}
          </pre>
        )}
      </div>
      {activeRun.contract.rows.find((row) => row.id === selectedRow.id)?.mirrorPair ? (
        <p className="text-xs text-[color:var(--wb-muted)]">
          This app does not mirror the paired row.
        </p>
      ) : null}
    </div>
  );
}

function AtlasRunHeading({
  activeRun,
  contract,
}: Pick<SpriteAtlasRecipeViewModel, 'activeRun' | 'contract'>) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span
          className={`rounded-[var(--wb-radius)] border px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal ${getRunTone(
            activeRun?.status,
          )}`}
        >
          {activeRun ? STAGE_LABELS[activeRun.status] : 'No Run'}
        </span>
        <h3 className="truncate text-sm font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {activeRun?.title ?? 'Sprite Atlas Workbench'}
        </h3>
      </div>
      {activeRun ? (
        <p className="mt-1 truncate font-mono text-[11px] text-[color:var(--wb-muted)]">
          {activeRun.qa?.mode === 'fixture_smoke'
            ? 'Fixture check only. Generated rows still require import and validation.'
            : `${activeRun.contract.workflowLane} · ${activeRun.contract.frameSemantics} · ${activeRun.contract.camera}`}
        </p>
      ) : (
        <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
          Prepare {contract.rows.length} rows · {getFrameTotal(contract.rows)} frames ·{' '}
          {contract.cell.width}px cells.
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
  return (
    <div className="flex flex-wrap gap-2">
      <IconButton
        label="Refresh"
        onClick={() => void runAction(refreshRuns, 'Runs refreshed.')}
        disabled={busy}
      >
        <RefreshCw width={14} height={14} />
      </IconButton>
      <IconButton label="Sync" onClick={handleSyncRun} disabled={busy || !activeRun}>
        <DataTransferBoth width={14} height={14} />
      </IconButton>
      <IconButton
        label={
          activeProviderId ? `Queue selected row with ${activeProviderId}` : 'Choose a provider'
        }
        onClick={handleQueueRow}
        disabled={!canQueue}
        tone="sky"
      >
        <ClipboardList width={14} height={14} />
      </IconButton>
      <details className="relative">
        <summary className="cursor-pointer rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 py-2 text-xs">
          Diagnostics
        </summary>
        <div className="absolute right-0 z-50 mt-2 w-60 rounded-[var(--wb-radius)] bg-[color:var(--wb-bar)] p-3">
          <p className="mb-2 text-xs text-[color:var(--wb-ink)]">
            Creates test art to check the pipeline. This does not compose your imported rows.
          </p>
          <IconButton
            label="Compose fixture"
            onClick={handleComposeFixture}
            disabled={busy || !activeRun}
            tone="amber"
          >
            <Package width={14} height={14} />
          </IconButton>
        </div>
      </details>
      <IconButton
        label="Compose imported rows"
        onClick={handleCompose}
        disabled={busy || !activeRun || !canCompose}
        tone="sky"
      >
        <Package width={14} height={14} />
      </IconButton>
      <IconButton
        label="Accept visual check"
        onClick={() => {
          if (!activeRun) return;
          void runAction(
            () => acceptSpriteAtlasVisualReview(activeRun.id),
            'Visual check accepted.',
          );
        }}
        disabled={busy || !activeRun || !['composed', 'qa_passed'].includes(activeRun.status)}
        tone="emerald"
      >
        <Check width={14} height={14} />
      </IconButton>
      <IconButton
        label="Technical check"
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
  if (!activeRun) return null;
  return (
    <section className="mb-3 grid gap-3" aria-label="Atlas output">
      <div className="flex flex-wrap gap-1.5">
        {(['checker', 'black', 'gray', 'white'] as const).map((matte) => (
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
            {matte}
          </Button>
        ))}
      </div>
      {selectedRow && (selectedRow.status === 'extracted' || activeRun.status === 'qa_passed') ? (
        <div
          className={`rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-2 ${stageMatteClass(stageMatte)}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[color:var(--wb-muted)]">
            <span>
              {selectedRow.id} frame {playbackFrame}
              {activeRun.qa?.mode === 'fixture_smoke' ? ' · Fixture' : ''}
            </span>
            <Button
              variant="ghost"
              type="button"
              onClick={() => setPlaybackFrame((frame) => (frame % selectedRow.frames) + 1)}
              className="min-h-8 px-2"
            >
              Step
            </Button>
          </div>
          <img
            src={getSpriteAtlasFrameUrl(activeRun.id, selectedRow.id, playbackFrame)}
            alt={`${selectedRow.id} frame ${playbackFrame}`}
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
            alt="Composed atlas"
            className={`h-auto w-full object-contain ${
              activeRun.contract.stylePreset === 'pixel-art' ? '[image-rendering:pixelated]' : ''
            }`}
          />
        </div>
      ) : (
        <EmptyState
          icon={<Package width={28} height={28} />}
          title="Atlas not composed"
          copy="Queue a row, import the result, then compose the row strips."
        />
      )}

      <AtlasQaReport activeRun={activeRun} />
    </section>
  );
}

function AtlasQaReport({ activeRun }: Pick<SpriteAtlasRecipeViewModel, 'activeRun'>) {
  if (!activeRun?.qa) return null;
  return (
    <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_3%,transparent)] p-3 text-xs text-[color:var(--wb-ink)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold tracking-normal text-[color:var(--wb-muted)]">
          QA Report
        </span>
        <span className="font-mono text-[color:var(--wb-muted)]">{activeRun.qa.mode}</span>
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
