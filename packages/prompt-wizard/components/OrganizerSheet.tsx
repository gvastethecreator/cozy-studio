import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  normalizeImageHashtag,
  type OrganizerPlan,
  type OrganizerPlanGroup,
  type StudioWorkspace,
} from '../../shared/src';
import { toStudioAssetUrl } from '../../../services/studio-api/assetUrls';
import { notifyCatalogOrganizationChanged } from '../../../services/studio-api/catalog';
import { requestPromptWizard } from '../../../services/studio-api/promptWizard';
import { listWorkspaces } from '../../../services/studio-api/workspaces';
import { onLibraryChanged } from '../services/storage';
import { useUIStore } from '../store/uiStore';
import { IconCheck, IconLoader, IconPlus, IconRotateCcw, IconSparkles, IconX } from './Icons';

interface PlansResponse {
  schemaVersion: number;
  plans: OrganizerPlan[];
}

interface RunPlanResponse {
  schemaVersion: number;
  revision: number;
  plan: OrganizerPlan;
}

const STATUS_BADGE: Record<OrganizerPlan['status'], { label: string; className: string }> = {
  analyzing: {
    label: 'Analyzing',
    className: 'bg-brand-500/15 text-brand-300 border-brand-500/30',
  },
  pending_review: {
    label: 'Pending review',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  },
  confirmed: { label: 'Confirmed', className: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  applying: { label: 'Applying', className: 'bg-brand-500/15 text-brand-300 border-brand-500/30' },
  applied: {
    label: 'Applied',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  },
  undone: { label: 'Undone', className: 'bg-app-inset text-app-muted border-app-line' },
  failed: { label: 'Failed', className: 'bg-red-500/15 text-red-300 border-red-500/30' },
  cancelled: { label: 'Cancelled', className: 'bg-app-inset text-app-muted border-app-line' },
};

export const OrganizerSheet: React.FC = () => {
  const isOrganizerOpen = useUIStore((state) => state.isOrganizerOpen);
  const organizerSelectionIds = useUIStore((state) => state.organizerSelectionIds);
  const closeOrganizer = useUIStore((state) => state.closeOrganizer);
  const addToast = useUIStore((state) => state.addToast);

  const [workspaces, setWorkspaces] = useState<StudioWorkspace[]>([]);
  const [plans, setPlans] = useState<OrganizerPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [editableGroups, setEditableGroups] = useState<OrganizerPlanGroup[]>([]);
  const [selectedWorkspaceIds, setSelectedWorkspaceIds] = useState<string[]>([]);
  const [mode, setMode] = useState<'unorganized' | 'full' | 'selection'>(
    organizerSelectionIds.length > 0 ? 'selection' : 'unorganized',
  );
  const [guidance, setGuidance] = useState('');
  const [tagDrafts, setTagDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<'propose' | 'apply' | 'undo' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoRanSelectionRef = useRef<string>('');

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const response = await requestPromptWizard<PlansResponse>('/v1/organizer/plans');
      setPlans(response.plans);
      setSelectedPlanId((current) => {
        if (current && response.plans.some((plan) => plan.id === current)) return current;
        const pending = response.plans.find((plan) => plan.status === 'pending_review');
        return pending?.id ?? response.plans[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load organizer plans.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOrganizerOpen) return undefined;
    setError(null);
    void loadPlans();
    void listWorkspaces()
      .then((list) => setWorkspaces(list))
      .catch(() => undefined);
    const offChanged = onLibraryChanged(() => {
      void loadPlans();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeOrganizer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      offChanged();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [closeOrganizer, isOrganizerOpen, loadPlans]);

  const activePlan = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? plans[0] ?? null,
    [plans, selectedPlanId],
  );

  useEffect(() => {
    setEditableGroups(activePlan ? activePlan.groups.map((group) => ({ ...group })) : []);
  }, [activePlan]);

  const runProposal = useCallback(
    async (overrides?: {
      mode?: 'unorganized' | 'full' | 'selection';
      imageIds?: string[];
      workspaceIds?: string[];
    }) => {
      setBusyAction('propose');
      setError(null);
      try {
        const effectiveMode = overrides?.mode ?? mode;
        const effectiveImageIds =
          overrides?.imageIds ??
          (effectiveMode === 'selection' ? organizerSelectionIds : undefined);
        const effectiveWorkspaceIds =
          overrides?.workspaceIds ??
          (selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : undefined);
        const res = await requestPromptWizard<RunPlanResponse>('/v1/organizer/plans/run', {
          body: {
            mode: effectiveMode,
            ...(effectiveImageIds?.length ? { imageIds: effectiveImageIds } : {}),
            ...(effectiveWorkspaceIds?.length ? { workspaceIds: effectiveWorkspaceIds } : {}),
            ...(guidance.trim() ? { guidance: guidance.trim() } : {}),
          },
        });
        setPlans((prev) => [res.plan, ...prev.filter((item) => item.id !== res.plan.id)]);
        setSelectedPlanId(res.plan.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to build organizer plan.');
      } finally {
        setBusyAction(null);
      }
    },
    [guidance, mode, organizerSelectionIds, selectedWorkspaceIds],
  );

  // Auto-generate a preview plan when launched directly from Library batch selection.
  useEffect(() => {
    if (!isOrganizerOpen || organizerSelectionIds.length === 0) return;
    setMode('selection');
    const key = organizerSelectionIds.join(',');
    if (autoRanSelectionRef.current === key) return;
    autoRanSelectionRef.current = key;
    void runProposal({ mode: 'selection', imageIds: organizerSelectionIds });
  }, [isOrganizerOpen, organizerSelectionIds, runProposal]);

  const workspaceNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ws of workspaces) map.set(ws.id, ws.name);
    return map;
  }, [workspaces]);

  const summary = useMemo(() => {
    const included = editableGroups.filter((group) => group.included && group.imageIds.length > 0);
    const images = new Set<string>();
    const collections = new Set<string>();
    const tags = new Set<string>();
    for (const group of included) {
      for (const id of group.imageIds) images.add(id);
      if (group.collection.trim())
        collections.add(`${group.workspaceId}:${group.collection.trim()}`);
      for (const tag of group.tags) tags.add(tag);
    }
    return {
      groupCount: included.length,
      imageCount: images.size,
      collectionCount: collections.size,
      tagCount: tags.size,
    };
  }, [editableGroups]);

  const handleConfirmAndApply = async () => {
    if (!activePlan) return;
    setBusyAction('apply');
    setError(null);
    try {
      const res = await requestPromptWizard<RunPlanResponse>(
        `/v1/organizer/plans/${encodeURIComponent(activePlan.id)}/confirm`,
        {
          body: {
            groups: editableGroups,
            apply: true,
          },
        },
      );
      setPlans((prev) => prev.map((item) => (item.id === res.plan.id ? res.plan : item)));
      notifyCatalogOrganizationChanged();
      addToast(
        `Organized ${summary.imageCount} images across ${summary.collectionCount} collections`,
        'success',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply organizer plan.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUndo = async () => {
    if (!activePlan) return;
    setBusyAction('undo');
    setError(null);
    try {
      const res = await requestPromptWizard<RunPlanResponse>(
        `/v1/organizer/plans/${encodeURIComponent(activePlan.id)}/undo`,
        { body: {} },
      );
      setPlans((prev) => prev.map((item) => (item.id === res.plan.id ? res.plan : item)));
      notifyCatalogOrganizationChanged();
      addToast('Organizer run undone', 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to undo organizer run.');
    } finally {
      setBusyAction(null);
    }
  };

  const updateGroup = (groupId: string, patch: Partial<OrganizerPlanGroup>) => {
    setEditableGroups((prev) =>
      prev.map((group) => (group.id === groupId ? { ...group, ...patch } : group)),
    );
  };

  const handleAddTag = (groupId: string) => {
    const draft = (tagDrafts[groupId] ?? '').trim();
    if (!draft) return;
    try {
      const normalized = normalizeImageHashtag(draft);
      setEditableGroups((prev) =>
        prev.map((group) =>
          group.id === groupId && !group.tags.includes(normalized)
            ? { ...group, tags: [...group.tags, normalized] }
            : group,
        ),
      );
      setTagDrafts((prev) => ({ ...prev, [groupId]: '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid hashtag format.');
    }
  };

  if (!isOrganizerOpen) return null;

  const isEditable = activePlan?.status === 'pending_review' || activePlan?.status === 'confirmed';
  const pendingCount = plans.filter((plan) => plan.status === 'pending_review').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cozy Organizer"
      className="fixed inset-0 z-[220] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div className="flex h-full max-h-[86vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-app-line bg-app-panel shadow-2xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-app-line px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-brand-500/15 text-brand-300">
              <IconSparkles className="size-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-app-text">Cozy Organizer</h2>
                {pendingCount > 0 && (
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                    {pendingCount} pending review
                  </span>
                )}
              </div>
              <p className="text-xs text-app-muted">
                Preview, edit, confirm, and undo collection &amp; tag proposals without moving or
                deleting files.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeOrganizer}
            aria-label="Close Cozy Organizer"
            className="studio-ghost-control size-8 justify-center rounded-lg"
          >
            <IconX className="size-4" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* Scope & history sidebar */}
          <aside className="flex flex-col gap-4 overflow-y-auto border-b border-app-line bg-app-inset/50 p-4 lg:border-b-0 lg:border-r custom-scrollbar">
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-app-muted">
                Scope &amp; Mode
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {organizerSelectionIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMode('selection')}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      mode === 'selection'
                        ? 'border-app-accent bg-app-accent/15 text-app-text'
                        : 'border-app-line bg-app-panel text-app-muted hover:text-app-text'
                    }`}
                  >
                    Selection ({organizerSelectionIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMode('unorganized')}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    mode === 'unorganized'
                      ? 'border-app-accent bg-app-accent/15 text-app-text'
                      : 'border-app-line bg-app-panel text-app-muted hover:text-app-text'
                  }`}
                >
                  Unorganized
                </button>
                <button
                  type="button"
                  onClick={() => setMode('full')}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    mode === 'full'
                      ? 'border-app-accent bg-app-accent/15 text-app-text'
                      : 'border-app-line bg-app-panel text-app-muted hover:text-app-text'
                  }`}
                >
                  Full scope
                </button>
              </div>

              {mode !== 'selection' && workspaces.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs text-app-muted">
                    <span>Workspaces</span>
                    {selectedWorkspaceIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedWorkspaceIds([])}
                        className="text-[11px] text-brand-300 hover:underline"
                      >
                        All
                      </button>
                    )}
                  </div>
                  <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-app-line bg-app-panel p-2 custom-scrollbar">
                    {workspaces.map((ws) => {
                      const checked = selectedWorkspaceIds.includes(ws.id);
                      return (
                        <label
                          key={ws.id}
                          className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-app-text hover:bg-app-inset"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => {
                              setSelectedWorkspaceIds((prev) =>
                                event.target.checked
                                  ? [...prev, ws.id]
                                  : prev.filter((id) => id !== ws.id),
                              );
                            }}
                          />
                          <span className="truncate">{ws.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1 pt-1">
                <label htmlFor="organizer-guidance" className="text-xs text-app-muted">
                  Guidance (optional)
                </label>
                <textarea
                  id="organizer-guidance"
                  rows={2}
                  value={guidance}
                  onChange={(event) => setGuidance(event.target.value)}
                  placeholder="e.g. separate character sheets from props, keep existing workspace tags"
                  className="w-full resize-none rounded-lg border border-app-line bg-app-panel px-2.5 py-1.5 text-xs text-app-text placeholder:text-app-muted focus:border-app-accent focus:outline-none"
                />
              </div>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runProposal()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-brand-400 disabled:opacity-50"
              >
                {busyAction === 'propose' ? (
                  <IconLoader className="size-3.5 animate-spin" />
                ) : (
                  <IconSparkles className="size-3.5" />
                )}
                <span>Propose Organization Plan</span>
              </button>
            </section>

            <section className="space-y-2 border-t border-app-line pt-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-app-muted">
                  Recent Plans
                </h3>
                {loading && <IconLoader className="size-3.5 animate-spin text-app-muted" />}
              </div>
              {plans.length === 0 ? (
                <p className="text-xs text-app-muted">
                  No plans yet. Propose one from here, Library selection, or an MCP agent.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {plans.map((plan) => {
                    const badge = STATUS_BADGE[plan.status];
                    const selected = activePlan?.id === plan.id;
                    return (
                      <li key={plan.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedPlanId(plan.id)}
                          className={`w-full rounded-lg border p-2.5 text-left transition ${
                            selected
                              ? 'border-app-accent bg-app-panel'
                              : 'border-app-line bg-app-panel/50 hover:bg-app-panel'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-medium text-app-text">
                              {plan.agentLabel ??
                                (plan.source === 'agent' ? 'Agent plan' : 'Organizer')}
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-app-muted">
                            <span>
                              {plan.groups.length} groups • {plan.totalImages} imgs
                            </span>
                            <span>
                              {new Date(plan.updatedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>

          {/* Main preview & confirm/undo canvas */}
          <div className="flex min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto p-5 custom-scrollbar space-y-4">
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
                >
                  {error}
                </div>
              )}

              {!activePlan ? (
                <div className="flex h-full min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-app-line p-8 text-center">
                  <IconSparkles className="mb-2 size-7 text-brand-300" />
                  <p className="text-sm font-medium text-app-text">
                    Ready to organize your Library safely
                  </p>
                  <p className="mt-1 max-w-md text-xs text-app-muted">
                    Choose a scope and propose a plan. Every batch shows exact counts before
                    changing collections or tags, and every run supports full undo.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-app-line bg-app-inset/60 px-4 py-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-app-text">
                          {activePlan.agentLabel ?? 'Organization Plan'}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE[activePlan.status].className}`}
                        >
                          {STATUS_BADGE[activePlan.status].label}
                        </span>
                        <span className="rounded bg-app-panel px-1.5 py-0.5 text-[10px] uppercase text-app-muted">
                          {activePlan.source}
                        </span>
                      </div>
                      {activePlan.guidance && (
                        <p className="text-xs text-app-muted">
                          Guidance: &ldquo;{activePlan.guidance}&rdquo;
                        </p>
                      )}
                    </div>
                    <div className="text-xs text-app-muted">
                      {activePlan.totalImages} scanned • {editableGroups.length} proposed groups
                    </div>
                  </div>

                  {editableGroups.length === 0 ? (
                    <p className="rounded-xl border border-app-line bg-app-inset/40 p-4 text-xs text-app-muted">
                      No unorganized images matched this scope.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {editableGroups.map((group) => {
                        const wsName = workspaceNameMap.get(group.workspaceId) ?? group.workspaceId;
                        return (
                          <div
                            key={group.id}
                            className={`rounded-xl border p-3.5 transition ${
                              group.included
                                ? 'border-app-line bg-app-inset/40'
                                : 'border-app-line/50 bg-app-panel/30 opacity-60'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <label className="flex items-center gap-2.5 text-sm font-medium text-app-text">
                                <input
                                  type="checkbox"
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
                                    aria-label="Collection name"
                                    onChange={(event) =>
                                      updateGroup(group.id, { collection: event.target.value })
                                    }
                                    placeholder="Collection name (optional)"
                                    className="rounded-lg border border-app-line bg-app-panel px-2.5 py-1 text-xs font-semibold text-app-text focus:border-app-accent focus:outline-none"
                                  />
                                ) : (
                                  <span className="text-xs font-semibold text-app-text">
                                    {group.collection || '(Tag-only update)'}
                                  </span>
                                )}
                              </label>
                              <div className="flex items-center gap-2 text-[11px] text-app-muted">
                                <span className="rounded bg-app-panel px-2 py-0.5">{wsName}</span>
                                <span>{group.imageIds.length} images</span>
                              </div>
                            </div>

                            <p className="mt-1.5 text-xs text-app-muted">{group.reason}</p>

                            {/* Tags editor */}
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              {group.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="inline-flex items-center gap-1 rounded-full border border-app-line bg-app-panel px-2 py-0.5 text-[11px] text-app-text"
                                >
                                  #{tag}
                                  {isEditable && (
                                    <button
                                      type="button"
                                      aria-label={`Remove tag ${tag}`}
                                      onClick={() =>
                                        updateGroup(group.id, {
                                          tags: group.tags.filter((item) => item !== tag),
                                        })
                                      }
                                      className="text-app-muted hover:text-app-text"
                                    >
                                      ×
                                    </button>
                                  )}
                                </span>
                              ))}
                              {isEditable && (
                                <form
                                  onSubmit={(event) => {
                                    event.preventDefault();
                                    handleAddTag(group.id);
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
                                    placeholder="+ tag"
                                    className="w-24 rounded-full border border-app-line bg-app-panel px-2 py-0.5 text-[11px] text-app-text placeholder:text-app-muted focus:border-app-accent focus:outline-none"
                                  />
                                  <button
                                    type="submit"
                                    aria-label="Add tag"
                                    className="studio-ghost-control size-5 justify-center rounded-full"
                                  >
                                    <IconPlus className="size-3" />
                                  </button>
                                </form>
                              )}
                            </div>

                            {/* Sample thumbnails */}
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              {group.imageIds.slice(0, 6).map((id) => (
                                <img
                                  key={id}
                                  src={toStudioAssetUrl(`/api/catalog/images/${id}/file`, {
                                    variant: 'thumb',
                                    maxEdge: 160,
                                  })}
                                  alt=""
                                  loading="lazy"
                                  className="size-12 rounded-lg border border-app-line object-cover bg-app-panel"
                                />
                              ))}
                              {group.imageIds.length > 6 && (
                                <span className="flex h-12 items-center rounded-lg border border-app-line bg-app-panel px-2.5 text-xs text-app-muted">
                                  +{group.imageIds.length - 6}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {activePlan.duplicates.length > 0 && (
                    <section className="space-y-2 pt-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-app-muted">
                        Possible Duplicates (Review Only — Never Auto-Deleted)
                      </h3>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {activePlan.duplicates.map((dup) => (
                          <div
                            key={dup.id}
                            className="rounded-xl border border-app-line bg-app-inset/40 p-3 text-xs"
                          >
                            <div className="truncate font-medium text-app-text">{dup.label}</div>
                            <div className="mt-1 text-[11px] text-app-muted">
                              {dup.imageIds.length} similar items
                            </div>
                            <div className="mt-2 flex gap-1.5">
                              {dup.imageIds.slice(0, 4).map((id) => (
                                <img
                                  key={id}
                                  src={toStudioAssetUrl(`/api/catalog/images/${id}/file`, {
                                    variant: 'thumb',
                                    maxEdge: 120,
                                  })}
                                  alt=""
                                  loading="lazy"
                                  className="size-10 rounded border border-app-line object-cover"
                                />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>

            {activePlan && (
              <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-app-line bg-app-inset/60 px-5 py-3">
                <div className="text-xs text-app-muted">
                  {isEditable
                    ? `Ready: ${summary.imageCount} images • ${summary.collectionCount} collections • ${summary.tagCount} tags`
                    : activePlan.status === 'applied'
                      ? `Applied across ${activePlan.operationIds.length} transaction batch(es)`
                      : activePlan.status === 'undone'
                        ? 'All changes from this run were reversed.'
                        : (activePlan.error ?? '')}
                </div>
                <div className="flex items-center gap-2">
                  {(activePlan.status === 'applied' || activePlan.status === 'failed') &&
                    activePlan.operationIds.length > 0 && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleUndo()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-app-line bg-app-panel px-3 py-1.5 text-xs font-medium text-app-text hover:bg-app-inset disabled:opacity-50"
                      >
                        {busyAction === 'undo' ? (
                          <IconLoader className="size-3.5 animate-spin" />
                        ) : (
                          <IconRotateCcw className="size-3.5" />
                        )}
                        <span>Undo run</span>
                      </button>
                    )}

                  {isEditable && summary.imageCount > 0 && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleConfirmAndApply()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-400 disabled:opacity-50"
                    >
                      {busyAction === 'apply' ? (
                        <IconLoader className="size-3.5 animate-spin" />
                      ) : (
                        <IconCheck className="size-3.5" />
                      )}
                      <span>
                        Apply plan ({summary.imageCount} images, {summary.collectionCount}{' '}
                        collections, {summary.tagCount} tags)
                      </span>
                    </button>
                  )}
                </div>
              </footer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
