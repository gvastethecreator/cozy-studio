import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  normalizeImageHashtag,
  type OrganizerPlan,
  type OrganizerPlanGroup,
  type OrganizerProgressEventPayload,
  type StudioWorkspace,
} from '../../shared/src';
import { Button } from '../../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../../components/ui/dialog';
import { useT } from '../../../lib/i18n';
import { toStudioAssetUrl } from '../../../services/studio-api/assetUrls';
import { notifyCatalogOrganizationChanged } from '../../../services/studio-api/catalog';
import { StudioApiError } from '../../../services/studio-api/http';
import { requestPromptWizard } from '../../../services/studio-api/promptWizard';
import { listWorkspaces } from '../../../services/studio-api/workspaces';
import { createStudioEventStream } from '../../../services/studioEventSource';
import {
  getProviderCapabilities,
  loadProviderCapabilities,
  ollamaModelFor,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
} from '../domain/analysis/providers';
import { libraryErrorText, inspectVisualClients } from '../services/visualAnalysisClient';
import { cozyGeneration } from '../services/cozyGeneration';
import { onLibraryChanged } from '../services/storage';
import { analysisCodeText } from '../store/analysisError';
import { analysisProviderName } from '../store/providerName';
import { useSettingsStore } from '../store/settingsStore';
import { useUIStore } from '../store/uiStore';
import {
  IconCheck,
  IconInfo,
  IconLoader,
  IconPlus,
  IconRotateCcw,
  IconSparkles,
  IconX,
} from './Icons';

interface PlansResponse {
  plans: OrganizerPlan[];
}
interface PlanResponse {
  plan: OrganizerPlan;
}
interface ScopeResponse {
  images: number;
  batches: number;
  truncated: boolean;
}
type Mode = OrganizerPlan['mode'];
type Engine = 'agent' | 'suggest';

/** Status colors from the theme tokens, so they read on every surface. */
const STATUS_TONE: Record<OrganizerPlan['status'], string> = {
  analyzing: 'var(--wb-info)',
  pending_review: 'var(--wb-warning)',
  confirmed: 'var(--wb-info)',
  applying: 'var(--wb-info)',
  applied: 'var(--wb-success)',
  undone: 'var(--wb-muted)',
  partially_undone: 'var(--wb-warning)',
  failed: 'var(--wb-danger)',
  cancelled: 'var(--wb-muted)',
};
const PREVIEW_COUNT = 8;
/** Selected state: the accent tint, no colored border (approved look). */
const segment = (active: boolean) =>
  `h-8 rounded-md px-2.5 text-xs font-medium transition-colors ${
    active
      ? 'bg-accent-tint text-app-text'
      : 'text-app-muted hover:bg-app-inset hover:text-app-text'
  }`;

export const OrganizerSheet: React.FC = () => {
  const { t } = useT();
  const isOrganizerOpen = useUIStore((state) => state.isOrganizerOpen);
  const organizerSelectionIds = useUIStore((state) => state.organizerSelectionIds);
  const organizerWorkspaceId = useUIStore((state) => state.organizerWorkspaceId);
  const closeOrganizer = useUIStore((state) => state.closeOrganizer);
  const addToast = useUIStore((state) => state.addToast);
  const globalSettings = useSettingsStore((state) => state.globalSettings);

  const [workspaces, setWorkspaces] = useState<StudioWorkspace[]>([]);
  const [plans, setPlans] = useState<OrganizerPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [editableGroups, setEditableGroups] = useState<OrganizerPlanGroup[]>([]);
  const [selectedWorkspaceIds, setSelectedWorkspaceIds] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>(
    organizerSelectionIds.length ? 'selection' : 'unorganized',
  );
  const [engine, setEngine] = useState<Engine>('agent');
  const [guidance, setGuidance] = useState('');
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState<ScopeResponse | null>(null);
  const [progress, setProgress] = useState<OrganizerProgressEventPayload | null>(null);
  const [busyAction, setBusyAction] = useState<'scope' | 'propose' | 'apply' | 'undo' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const errorText = useCallback((err: unknown, fallback: string) => {
    if (err instanceof StudioApiError && err.payload) {
      if (typeof err.payload.reason === 'string') return libraryErrorText(err.payload);
      if (err.code) return analysisCodeText(err.code, '');
    }
    return err instanceof Error && !(err instanceof StudioApiError) ? err.message : fallback;
  }, []);

  const loadPlans = useCallback(async () => {
    try {
      const response = await requestPromptWizard<PlansResponse>('/v1/organizer/plans');
      setPlans(response.plans);
      setSelectedPlanId((current) => {
        if (current && response.plans.some((plan) => plan.id === current)) return current;
        const live = response.plans.find(
          (plan) => plan.status === 'analyzing' || plan.status === 'pending_review',
        );
        return live?.id ?? response.plans[0]?.id ?? null;
      });
    } catch (err) {
      setError(errorText(err, t('promptWizard.organizer.error.load')));
    }
  }, [errorText, t]);

  useEffect(() => {
    if (!isOrganizerOpen) return undefined;
    setError(null);
    void loadPlans();
    void listWorkspaces()
      .then(setWorkspaces)
      .catch(() => undefined);
    if (getProviderCapabilities().length === 0)
      void loadProviderCapabilities(() => inspectVisualClients()).catch(() => undefined);
    const offChanged = onLibraryChanged(() => void loadPlans());
    // The agent run streams its real batch progress on Cozy's event channel.
    const stream = createStudioEventStream();
    stream.onEvent?.((event) => {
      if (event.type === 'prompt_wizard.organizer_progress')
        setProgress(event.payload as OrganizerProgressEventPayload);
    });
    return () => {
      offChanged();
      stream.close();
    };
  }, [isOrganizerOpen, loadPlans]);

  const activePlan = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? plans[0] ?? null,
    [plans, selectedPlanId],
  );

  // A plan holds image ids only: read each shown image's Library URL once, by id.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const requestedThumbs = useRef(new Set<string>());
  const shownIds = useMemo(
    () =>
      (activePlan?.groups ?? []).flatMap((group) =>
        expanded[group.id] ? group.imageIds : group.imageIds.slice(0, PREVIEW_COUNT),
      ),
    [activePlan, expanded],
  );
  useEffect(() => {
    const missing = shownIds.filter((id) => !requestedThumbs.current.has(id));
    if (missing.length === 0) return;
    for (const id of missing) requestedThumbs.current.add(id);
    void Promise.allSettled(
      missing.map(async (id) => {
        const image = await cozyGeneration.image(id);
        return [id, image.thumbnailUrl || image.publicUrl] as const;
      }),
    ).then((results) => {
      const found = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      );
      if (found.length) setThumbs((prev) => ({ ...prev, ...Object.fromEntries(found) }));
    });
  }, [shownIds]);
  const thumb = (id: string) =>
    thumbs[id] ? toStudioAssetUrl(thumbs[id], { variant: 'thumb', maxEdge: 160 }) : undefined;

  // Review edits reset only when another plan or a newer version of it arrives.
  const planKey = activePlan ? `${activePlan.id}:${activePlan.updatedAt}` : '';
  const [syncedPlanKey, setSyncedPlanKey] = useState(planKey);
  if (syncedPlanKey !== planKey) {
    setSyncedPlanKey(planKey);
    setEditableGroups(activePlan ? activePlan.groups.map((group) => ({ ...group })) : []);
  }

  const providerId = selectedAnalysisProviderId(globalSettings.analysisProviderId);
  const capabilities = getProviderCapabilities();
  const agentName = analysisProviderName(providerId, capabilities);
  const agentReady = providerReadyForAnalysis(providerId, capabilities);

  const scopeBody = useCallback(
    (forMode: Mode = mode) => ({
      mode: forMode,
      ...(forMode === 'selection' && organizerSelectionIds.length
        ? { imageIds: organizerSelectionIds }
        : {}),
      ...(forMode !== 'selection' && selectedWorkspaceIds.length
        ? { workspaceIds: selectedWorkspaceIds }
        : {}),
      ...(guidance.trim() ? { guidance: guidance.trim() } : {}),
    }),
    [guidance, mode, organizerSelectionIds, selectedWorkspaceIds],
  );

  const runSuggest = useCallback(async () => {
    setBusyAction('propose');
    setError(null);
    try {
      const res = await requestPromptWizard<PlanResponse>('/v1/organizer/plans/run', {
        body: { ...scopeBody(), engine: 'suggest' },
      });
      setPlans((prev) => [res.plan, ...prev.filter((item) => item.id !== res.plan.id)]);
      setSelectedPlanId(res.plan.id);
    } catch (err) {
      setError(errorText(err, t('promptWizard.analysis.error.generic')));
    } finally {
      setBusyAction(null);
    }
  }, [errorText, scopeBody, t]);

  /** Agent runs spend usage: the person sees the count, batches and agent first. */
  const askAgentRun = async () => {
    if (!agentReady) {
      setError(t('promptWizard.organizer.agentNotReady'));
      return;
    }
    setBusyAction('scope');
    setError(null);
    try {
      setConfirming(
        await requestPromptWizard<ScopeResponse>('/v1/organizer/scope', { body: scopeBody() }),
      );
    } catch (err) {
      setError(errorText(err, t('promptWizard.analysis.error.generic')));
    } finally {
      setBusyAction(null);
    }
  };

  const startAgentRun = async () => {
    setConfirming(null);
    setBusyAction('propose');
    setError(null);
    setProgress(null);
    const model =
      providerId === 'ollama'
        ? ollamaModelFor(
            globalSettings.ollamaModel,
            capabilities.find((item) => item.id === 'ollama'),
          )
        : providerId === 'claude-code'
          ? globalSettings.claudeModel || undefined
          : undefined;
    try {
      const res = await requestPromptWizard<PlanResponse>('/v1/organizer/plans/run', {
        body: {
          ...scopeBody(),
          engine: 'agent',
          agent: {
            providerId,
            ...(model ? { model } : {}),
            ...(providerId === 'claude-code' && globalSettings.claudeEffort
              ? { effort: globalSettings.claudeEffort }
              : {}),
          },
        },
      });
      setPlans((prev) => [res.plan, ...prev.filter((item) => item.id !== res.plan.id)]);
      setSelectedPlanId(res.plan.id);
    } catch (err) {
      setError(errorText(err, t('promptWizard.analysis.error.generic')));
    } finally {
      setBusyAction(null);
    }
  };

  // Launched from a Library selection: the scope is that selection. Nothing starts by itself;
  // an agent run spends usage, so it waits for the person's confirm.
  // Opened from a workspace menu, the scope is that workspace's unorganized images.
  useEffect(() => {
    if (!isOrganizerOpen) return;
    if (organizerSelectionIds.length > 0) setMode('selection');
    else if (organizerWorkspaceId) {
      setMode('unorganized');
      setSelectedWorkspaceIds([organizerWorkspaceId]);
    }
  }, [isOrganizerOpen, organizerSelectionIds, organizerWorkspaceId]);

  const cancelRun = async () => {
    if (!activePlan) return;
    try {
      await requestPromptWizard(`/v1/organizer/plans/${encodeURIComponent(activePlan.id)}/cancel`, {
        body: {},
      });
    } catch (err) {
      setError(errorText(err, t('promptWizard.analysis.error.generic')));
    }
  };

  const summary = useMemo(() => {
    const included = editableGroups.filter((group) => group.included && group.imageIds.length > 0);
    const images = new Set<string>();
    const collections = new Set<string>();
    const tags = new Set<string>();
    for (const group of included) {
      for (const id of group.imageIds) {
        images.add(id);
        for (const tag of group.imageTags?.[id] ?? []) tags.add(tag);
      }
      if (group.collection.trim())
        collections.add(`${group.workspaceId}:${group.collection.trim()}`);
      for (const tag of group.tags) tags.add(tag);
    }
    return { images: images.size, collections: collections.size, tags: tags.size };
  }, [editableGroups]);

  const confirmAndApply = async (retry = false) => {
    if (!activePlan) return;
    setBusyAction('apply');
    setError(null);
    try {
      const res = await requestPromptWizard<PlanResponse>(
        `/v1/organizer/plans/${encodeURIComponent(activePlan.id)}/confirm`,
        { body: retry ? { apply: true } : { groups: editableGroups, apply: true } },
      );
      setPlans((prev) => prev.map((item) => (item.id === res.plan.id ? res.plan : item)));
      notifyCatalogOrganizationChanged();
      addToast(t('promptWizard.organizer.toast.applied', { count: summary.images }), 'success');
    } catch (err) {
      setError(errorText(err, t('promptWizard.analysis.error.generic')));
      void loadPlans();
    } finally {
      setBusyAction(null);
    }
  };

  const undoRun = async () => {
    if (!activePlan) return;
    setBusyAction('undo');
    setError(null);
    try {
      const res = await requestPromptWizard<PlanResponse>(
        `/v1/organizer/plans/${encodeURIComponent(activePlan.id)}/undo`,
        { body: {} },
      );
      setPlans((prev) => prev.map((item) => (item.id === res.plan.id ? res.plan : item)));
      notifyCatalogOrganizationChanged();
      addToast(t('promptWizard.organizer.toast.undone'), 'info');
    } catch (err) {
      setError(errorText(err, t('promptWizard.analysis.error.generic')));
    } finally {
      setBusyAction(null);
    }
  };

  const updateGroup = (groupId: string, patch: Partial<OrganizerPlanGroup>) =>
    setEditableGroups((prev) =>
      prev.map((group) => (group.id === groupId ? { ...group, ...patch } : group)),
    );

  /** Leaving one image out is a group edit; the original ids stay in the plan. */
  const toggleImage = (group: OrganizerPlanGroup, id: string) => {
    const original = activePlan?.groups.find((item) => item.id === group.id)?.imageIds ?? [];
    const selectedIds = new Set(group.imageIds);
    const next = selectedIds.has(id)
      ? group.imageIds.filter((item) => item !== id)
      : original.filter((item) => item === id || selectedIds.has(item));
    updateGroup(group.id, { imageIds: next });
  };

  const addTag = (groupId: string) => {
    const draft = (tagDrafts[groupId] ?? '').trim();
    if (!draft) return;
    try {
      const normalized = normalizeImageHashtag(draft.replace(/\s+/g, '-'));
      setEditableGroups((prev) =>
        prev.map((group) =>
          group.id === groupId && !group.tags.includes(normalized)
            ? { ...group, tags: [...group.tags, normalized] }
            : group,
        ),
      );
      setTagDrafts((prev) => ({ ...prev, [groupId]: '' }));
    } catch {
      setError(t('promptWizard.organizer.error.invalidTag'));
    }
  };

  const workspaceName = (id: string) => workspaces.find((ws) => ws.id === id)?.name ?? id;
  const isEditable = activePlan?.status === 'pending_review' || activePlan?.status === 'confirmed';
  const running = activePlan?.status === 'analyzing';
  const liveProgress = running && progress?.planId === activePlan?.id ? progress : null;
  const sourceLabel = (plan: OrganizerPlan) =>
    plan.source === 'agent'
      ? (plan.agentLabel ?? t('promptWizard.organizer.plan.mcpSource'))
      : plan.engine === 'suggest'
        ? t('promptWizard.organizer.plan.suggestSource')
        : (plan.agentLabel ?? t('promptWizard.organizer.plan.agentSource'));

  const footerText = (() => {
    if (!activePlan) return '';
    if (isEditable)
      return t('promptWizard.organizer.footer.ready', {
        images: summary.images,
        collections: summary.collections,
        tags: summary.tags,
      });
    switch (activePlan.status) {
      case 'applied':
        return t('promptWizard.organizer.footer.applied', {
          count: activePlan.operationIds.length,
        });
      case 'undone':
        return t('promptWizard.organizer.footer.undone');
      case 'partially_undone':
        return t('promptWizard.organizer.footer.partiallyUndone', {
          count: activePlan.undoMissingOperationIds?.length ?? 0,
        });
      case 'failed':
      case 'cancelled':
        if (activePlan.error === 'interrupted_apply')
          return t('promptWizard.organizer.footer.interruptedApply');
        if (activePlan.error === 'interrupted_analysis')
          return t('promptWizard.organizer.footer.interruptedAnalysis');
        return activePlan.error && /^[a-z_]+$/.test(activePlan.error)
          ? analysisCodeText(activePlan.error, sourceLabel(activePlan))
          : (activePlan.error ?? '');
      default:
        return '';
    }
  })();
  const canUndo =
    (activePlan?.status === 'applied' ||
      activePlan?.status === 'failed' ||
      activePlan?.status === 'partially_undone') &&
    (activePlan?.operationIds.length ?? 0) > 0;
  const canRetry = activePlan?.status === 'failed' && (activePlan.appliedBatches?.length ?? 0) > 0;

  return (
    <Dialog open={isOrganizerOpen} onOpenChange={(next) => !next && closeOrganizer()}>
      <DialogContent
        showCloseButton={false}
        variant="elevated"
        className="flex h-[min(88vh,860px)] w-[min(96vw,1180px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
      >
        <header className="flex items-center gap-3 border-b border-app-line px-5 py-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-tint text-app-text">
            <IconSparkles className="size-4" />
          </span>
          <DialogTitle className="text-base font-semibold text-app-text">
            {t('promptWizard.organizer.title')}
          </DialogTitle>
          <span
            className="text-app-muted"
            title={t('promptWizard.organizer.help')}
            aria-label={t('promptWizard.organizer.help')}
          >
            <IconInfo className="size-4" />
          </span>
          <button
            type="button"
            onClick={closeOrganizer}
            aria-label={t('promptWizard.organizer.close')}
            className="studio-ghost-control ml-auto size-8 justify-center rounded-lg"
          >
            <IconX className="size-4" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="custom-scrollbar flex min-h-0 flex-col gap-5 overflow-y-auto border-b border-app-line p-4 md:border-r md:border-b-0">
            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-app-muted">
                {t('promptWizard.organizer.scope')}
              </h3>
              <div className="flex flex-wrap gap-1 rounded-lg bg-app-inset p-1">
                {organizerSelectionIds.length > 0 && (
                  <button
                    type="button"
                    aria-pressed={mode === 'selection'}
                    onClick={() => setMode('selection')}
                    className={segment(mode === 'selection')}
                  >
                    {t('promptWizard.organizer.scope.selection', {
                      count: organizerSelectionIds.length,
                    })}
                  </button>
                )}
                {(['unorganized', 'full'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={mode === value}
                    onClick={() => setMode(value)}
                    className={segment(mode === value)}
                  >
                    {t(`promptWizard.organizer.scope.${value}`)}
                  </button>
                ))}
              </div>
              {mode !== 'selection' && workspaces.length > 0 && (
                <div className="space-y-1">
                  <div className="flex h-6 items-center justify-between text-xs text-app-muted">
                    <span>{t('promptWizard.organizer.workspaces')}</span>
                    {selectedWorkspaceIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedWorkspaceIds([])}
                        className="text-xs text-app-text underline-offset-2 hover:underline"
                      >
                        {t('promptWizard.organizer.workspaces.all')}
                      </button>
                    )}
                  </div>
                  <div className="custom-scrollbar max-h-36 space-y-0.5 overflow-y-auto rounded-lg border border-app-line p-1">
                    {(() => {
                      const selectedSet = new Set(selectedWorkspaceIds);
                      return workspaces.map((ws) => (
                        <label
                          key={ws.id}
                          className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-xs text-app-text hover:bg-app-inset"
                        >
                          <input
                            type="checkbox"
                            checked={selectedSet.has(ws.id)}
                            onChange={(event) =>
                              setSelectedWorkspaceIds((prev) =>
                                event.target.checked
                                  ? [...prev, ws.id]
                                  : prev.filter((id) => id !== ws.id),
                              )
                            }
                          />
                          <span className="truncate">{ws.name}</span>
                        </label>
                      ));
                    })()}
                  </div>
                </div>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold text-app-muted">
                {t('promptWizard.organizer.engine')}
              </h3>
              <div className="flex gap-1 rounded-lg bg-app-inset p-1">
                {(['agent', 'suggest'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={engine === value}
                    onClick={() => setEngine(value)}
                    className={`${segment(engine === value)} flex-1`}
                  >
                    {t(`promptWizard.organizer.engine.${value}`)}
                  </button>
                ))}
              </div>
              <p className="text-xs leading-relaxed text-app-muted">
                {engine === 'agent'
                  ? t('promptWizard.organizer.engine.agentHint', { agent: agentName })
                  : t('promptWizard.organizer.engine.suggestHint')}
              </p>
            </section>

            <section className="space-y-1.5">
              <label htmlFor="organizer-guidance" className="text-xs font-semibold text-app-muted">
                {t('promptWizard.organizer.guidance')}
              </label>
              <textarea
                id="organizer-guidance"
                rows={2}
                maxLength={500}
                value={guidance}
                onChange={(event) => setGuidance(event.target.value)}
                placeholder={t('promptWizard.organizer.guidance.placeholder')}
                className="w-full resize-none rounded-lg border border-app-line bg-app-panel px-2.5 py-1.5 text-xs text-app-text placeholder:text-app-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-[color:var(--wb-accent)]"
              />
            </section>

            {confirming ? (
              <section className="space-y-2 rounded-lg bg-app-inset p-3" aria-live="polite">
                <p className="text-sm font-semibold text-app-text">
                  {t('promptWizard.organizer.confirm.title')}
                </p>
                <p className="text-xs text-app-muted">
                  {t('promptWizard.organizer.confirm.body', {
                    count: confirming.images,
                    batches: confirming.batches,
                    agent: agentName,
                  })}
                </p>
                {confirming.truncated && (
                  <p className="text-xs text-[color:var(--wb-warning)]">
                    {t('promptWizard.organizer.confirm.truncated', { max: confirming.images })}
                  </p>
                )}
                <div className="flex gap-2">
                  <Button size="sm" className="flex-1" onClick={() => void startAgentRun()}>
                    {t('promptWizard.organizer.confirm.start')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setConfirming(null)}>
                    {t('promptWizard.organizer.confirm.cancel')}
                  </Button>
                </div>
              </section>
            ) : (
              <Button
                size="sm"
                disabled={busyAction !== null || running}
                onClick={() => (engine === 'agent' ? void askAgentRun() : void runSuggest())}
                className="w-full"
              >
                {busyAction === 'propose' || busyAction === 'scope' ? (
                  <IconLoader className="size-3.5 animate-spin" />
                ) : (
                  <IconSparkles className="size-3.5" />
                )}
                {engine === 'agent'
                  ? t('promptWizard.organizer.start.agent')
                  : t('promptWizard.organizer.start.suggest')}
              </Button>
            )}

            <section className="space-y-1.5 border-t border-app-line pt-4">
              <h3 className="text-xs font-semibold text-app-muted">
                {t('promptWizard.organizer.plans')}
              </h3>
              {plans.length === 0 ? (
                <p className="text-xs text-app-muted">{t('promptWizard.organizer.plans.empty')}</p>
              ) : (
                <ul className="space-y-1">
                  {plans.map((plan) => {
                    const selected = activePlan?.id === plan.id;
                    const status = t(`promptWizard.organizer.status.${plan.status}`);
                    return (
                      <li key={plan.id}>
                        <button
                          type="button"
                          aria-current={selected ? 'true' : undefined}
                          onClick={() => setSelectedPlanId(plan.id)}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                            selected ? 'bg-accent-tint' : 'hover:bg-app-inset'
                          }`}
                        >
                          {/* One status badge lives in the plan header; the list shows a dot. */}
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ background: STATUS_TONE[plan.status] }}
                            title={status}
                            aria-label={status}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-app-text">
                              {sourceLabel(plan)}
                            </span>
                            <span className="block truncate text-xs text-app-muted">
                              {t('promptWizard.organizer.plan.meta', {
                                groups: plan.groups.length,
                                images: plan.totalImages,
                              })}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs text-app-muted tabular-nums">
                            {new Date(plan.updatedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>

          <div className="flex min-h-0 flex-col">
            <div className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
              {error && (
                <div
                  role="alert"
                  className="rounded-lg bg-[color-mix(in_oklab,var(--wb-danger)_12%,transparent)] px-3.5 py-2.5 text-xs text-app-text"
                >
                  {error}
                </div>
              )}

              {!activePlan ? (
                <div className="flex h-full min-h-56 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-app-line p-8 text-center">
                  <IconSparkles className="size-6 text-app-muted" />
                  <p className="text-sm font-medium text-app-text">
                    {t('promptWizard.organizer.empty.title')}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="min-w-0 truncate text-sm font-semibold text-app-text">
                      {sourceLabel(activePlan)}
                    </h3>
                    <span
                      className="inline-flex h-6 items-center gap-1.5 rounded-full bg-app-inset px-2.5 text-xs font-medium text-app-text"
                      data-status={activePlan.status}
                    >
                      <span
                        className="size-1.5 rounded-full"
                        style={{ background: STATUS_TONE[activePlan.status] }}
                      />
                      {t(`promptWizard.organizer.status.${activePlan.status}`)}
                    </span>
                    <span className="ml-auto flex flex-wrap gap-x-3 text-xs text-app-muted tabular-nums">
                      <span>
                        {t('promptWizard.organizer.summary.scanned', {
                          count: activePlan.totalImages,
                        })}
                      </span>
                      {activePlan.unchangedIds.length > 0 && (
                        <span>
                          {t('promptWizard.organizer.summary.unchanged', {
                            count: activePlan.unchangedIds.length,
                          })}
                        </span>
                      )}
                      {activePlan.skippedImageIds.length > 0 && (
                        <span>
                          {t('promptWizard.organizer.summary.skipped', {
                            count: activePlan.skippedImageIds.length,
                          })}
                        </span>
                      )}
                    </span>
                  </div>
                  {activePlan.guidance && (
                    <p className="truncate text-xs text-app-muted">“{activePlan.guidance}”</p>
                  )}
                  {activePlan.truncated && (
                    <p className="text-xs text-[color:var(--wb-warning)]">
                      {t('promptWizard.organizer.summary.truncated', {
                        count: activePlan.totalImages,
                      })}
                    </p>
                  )}

                  {running ? (
                    <div className="space-y-2 rounded-xl bg-app-inset p-4" aria-live="polite">
                      <div className="flex items-center gap-2 text-sm text-app-text">
                        <IconLoader className="size-4 animate-spin" />
                        <span>
                          {liveProgress?.phase === 'reading' || !liveProgress
                            ? t('promptWizard.organizer.progress.reading')
                            : liveProgress.phase === 'merging'
                              ? t('promptWizard.organizer.progress.merging')
                              : t('promptWizard.organizer.progress', {
                                  done: Math.min(liveProgress.done + 1, liveProgress.total),
                                  total: liveProgress.total,
                                })}
                        </span>
                        {liveProgress && (
                          <span className="ml-auto text-xs text-app-muted tabular-nums">
                            {t('promptWizard.organizer.progress.elapsed', {
                              seconds: Math.round(liveProgress.elapsedMs / 1000),
                            })}
                          </span>
                        )}
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-app-panel">
                        <div
                          className="h-full rounded-full bg-[color:var(--wb-accent)] transition-[width] duration-300 motion-reduce:transition-none"
                          style={{
                            width: `${
                              liveProgress && liveProgress.total
                                ? Math.round((liveProgress.done / liveProgress.total) * 100)
                                : 4
                            }%`,
                          }}
                        />
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => void cancelRun()}>
                        {t('promptWizard.organizer.cancelRun')}
                      </Button>
                    </div>
                  ) : editableGroups.length === 0 ? (
                    <p className="rounded-xl bg-app-inset p-4 text-xs text-app-muted">
                      {t('promptWizard.organizer.noGroups')}
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {editableGroups.map((group) => {
                        const original =
                          activePlan.groups.find((item) => item.id === group.id)?.imageIds ??
                          group.imageIds;
                        const open = expanded[group.id];
                        const shown = open ? original : original.slice(0, PREVIEW_COUNT);
                        return (
                          <section
                            key={group.id}
                            className={`rounded-xl border border-app-line p-3.5 transition-opacity ${
                              group.included ? '' : 'opacity-55'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2.5">
                              <input
                                type="checkbox"
                                aria-label={t('promptWizard.organizer.group.include')}
                                disabled={!isEditable}
                                checked={group.included}
                                onChange={(event) =>
                                  updateGroup(group.id, { included: event.target.checked })
                                }
                              />
                              {isEditable ? (
                                <input
                                  type="text"
                                  value={group.collection}
                                  aria-label={t('promptWizard.organizer.group.collection')}
                                  placeholder={t(
                                    'promptWizard.organizer.group.collectionPlaceholder',
                                  )}
                                  onChange={(event) =>
                                    updateGroup(group.id, { collection: event.target.value })
                                  }
                                  className="h-8 min-w-0 flex-1 basis-48 rounded-md border border-app-line bg-app-panel px-2.5 text-sm font-semibold text-app-text placeholder:font-normal placeholder:text-app-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-[color:var(--wb-accent)]"
                                />
                              ) : (
                                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-app-text">
                                  {group.collection ||
                                    t('promptWizard.organizer.group.collectionPlaceholder')}
                                </span>
                              )}
                              <span className="shrink-0 text-xs text-app-muted">
                                {workspaceName(group.workspaceId)} ·{' '}
                                {t('promptWizard.organizer.group.images', {
                                  count: group.imageIds.length,
                                })}
                              </span>
                            </div>
                            {group.reason && (
                              <p className="mt-1.5 text-xs text-app-muted">{group.reason}</p>
                            )}

                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              {group.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="inline-flex h-6 items-center gap-1 rounded-full bg-app-inset px-2.5 text-xs text-app-text"
                                >
                                  #{tag}
                                  {isEditable && (
                                    <button
                                      type="button"
                                      aria-label={t('promptWizard.organizer.group.removeTag', {
                                        tag,
                                      })}
                                      onClick={() =>
                                        updateGroup(group.id, {
                                          tags: group.tags.filter((item) => item !== tag),
                                        })
                                      }
                                      className="text-app-muted hover:text-app-text"
                                    >
                                      <IconX className="size-3" />
                                    </button>
                                  )}
                                </span>
                              ))}
                              {isEditable && (
                                <form
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    addTag(group.id);
                                  }}
                                  className="inline-flex items-center gap-1"
                                >
                                  <input
                                    type="text"
                                    value={tagDrafts[group.id] ?? ''}
                                    onChange={(event) =>
                                      setTagDrafts((prev) => ({
                                        ...prev,
                                        [group.id]: event.target.value,
                                      }))
                                    }
                                    placeholder={t('promptWizard.organizer.group.tagPlaceholder')}
                                    className="h-6 w-28 rounded-full border border-app-line bg-app-panel px-2.5 text-xs text-app-text placeholder:text-app-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-[color:var(--wb-accent)]"
                                  />
                                  <button
                                    type="submit"
                                    aria-label={t('promptWizard.organizer.group.addTag')}
                                    className="studio-ghost-control size-6 justify-center rounded-full"
                                  >
                                    <IconPlus className="size-3" />
                                  </button>
                                </form>
                              )}
                            </div>

                            {/* Image by image: each row shows the tags that image will get,
                                its own tags first, then the group's shared tags. */}
                            {Object.keys(group.imageTags ?? {}).length > 0 && (
                              <p className="mt-2 text-xs text-app-muted">
                                {t('promptWizard.organizer.image.legend')}
                              </p>
                            )}
                            <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-1.5">
                              {(() => {
                                const keptSet = new Set(group.imageIds);
                                return shown.map((id) => {
                                  const kept = keptSet.has(id);
                                  const own = group.imageTags?.[id] ?? [];
                                  const ownSet = new Set(own);
                                  const shared = group.tags.filter((tag) => !ownSet.has(tag));
                                  return (
                                    <li
                                      key={id}
                                      className={`flex items-center gap-2.5 rounded-lg bg-app-inset p-1.5 transition-opacity ${
                                        kept ? '' : 'opacity-55'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        disabled={!isEditable}
                                        aria-pressed={kept}
                                        aria-label={
                                          kept
                                            ? t('promptWizard.organizer.group.excludeImage')
                                            : t('promptWizard.organizer.group.includeImage')
                                        }
                                        onClick={() => toggleImage(group, id)}
                                        className="relative size-12 shrink-0 overflow-hidden rounded-md bg-app-panel disabled:cursor-default"
                                      >
                                        {thumb(id) && (
                                          <img
                                            src={thumb(id)}
                                            alt=""
                                            loading="lazy"
                                            className={`size-full object-cover transition-opacity ${kept ? '' : 'opacity-30 grayscale'}`}
                                          />
                                        )}
                                        {!kept && (
                                          <span className="absolute inset-0 flex items-center justify-center text-app-text">
                                            <IconX className="size-4" />
                                          </span>
                                        )}
                                      </button>
                                      <p className="line-clamp-2 min-w-0 flex-1 text-xs leading-4 break-words">
                                        {!kept ? (
                                          <span className="text-app-muted">
                                            {t('promptWizard.organizer.image.excluded')}
                                          </span>
                                        ) : own.length + shared.length === 0 ? (
                                          <span className="text-app-muted">
                                            {t('promptWizard.organizer.image.noTags')}
                                          </span>
                                        ) : (
                                          <>
                                            {own.map((tag) => (
                                              <span
                                                key={tag}
                                                className="font-semibold text-app-text"
                                              >
                                                #{tag}{' '}
                                              </span>
                                            ))}
                                            {shared.map((tag) => (
                                              <span key={tag} className="text-app-muted">
                                                #{tag}{' '}
                                              </span>
                                            ))}
                                          </>
                                        )}
                                      </p>
                                    </li>
                                  );
                                });
                              })()}
                            </ul>
                            {original.length > PREVIEW_COUNT && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpanded((prev) => ({ ...prev, [group.id]: !open }))
                                }
                                className="studio-ghost-control mt-2 h-8 rounded-lg px-2.5 text-xs"
                              >
                                {open
                                  ? t('promptWizard.organizer.group.showLess')
                                  : t('promptWizard.organizer.group.showAll', {
                                      count: original.length,
                                    })}
                              </button>
                            )}
                          </section>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {activePlan && !running && (
              <footer className="flex flex-wrap items-center gap-3 border-t border-app-line px-5 py-3">
                <p className="min-w-0 flex-1 text-xs text-app-muted">{footerText}</p>
                {canUndo && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={() => void undoRun()}
                  >
                    {busyAction === 'undo' ? (
                      <IconLoader className="size-3.5 animate-spin" />
                    ) : (
                      <IconRotateCcw className="size-3.5" />
                    )}
                    {t('promptWizard.organizer.undo')}
                  </Button>
                )}
                {canRetry && (
                  <Button
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => void confirmAndApply(true)}
                  >
                    {t('promptWizard.organizer.retry')}
                  </Button>
                )}
                {isEditable && summary.images > 0 && (
                  <Button
                    size="sm"
                    disabled={busyAction !== null}
                    onClick={() => void confirmAndApply()}
                  >
                    {busyAction === 'apply' ? (
                      <IconLoader className="size-3.5 animate-spin" />
                    ) : (
                      <IconCheck className="size-3.5" />
                    )}
                    {t('promptWizard.organizer.apply', { count: summary.images })}
                  </Button>
                )}
              </footer>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
