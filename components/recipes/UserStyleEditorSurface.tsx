import { Field, FieldLabel } from '@/components/ui/field';
import { FileUploadInput } from '@/components/ui/file-upload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { buildStylePromptText } from './stylePromptText';
import {
  IconCopyFilled as Copy,
  IconDeviceFloppyFilled as Save,
  IconSparklesFilled as Sparkles,
  IconTrashFilled as Trash2,
  IconUpload as Upload,
  IconX as X,
} from '@tabler/icons-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import type {
  CodexStyleReferenceImage,
  UserStyleDraftAction,
  UserStyleDraftFieldId,
  UserStylePreset,
  UserStylePresetAssets,
  UserStylePresetDraft,
  UserStylePresetSource,
  UserStylePresetTask,
  UserStyleVisualDnaKey,
} from '../../packages/shared/src/userStyles';
import { USER_STYLE_SUPPORTED_TASKS } from '../../packages/shared/src/userStyles';
import {
  archiveUserStylePreset,
  createUserStylePreset,
  draftUserStylePreset,
  duplicateUserStylePreset,
  updateUserStylePreset,
} from '../../services/studio-api/userStyles';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';
import {
  USER_STYLE_DNA_FIELDS,
  createUserStyleDraftFromReferenceImages,
  createUserStyleReferenceImageSummary,
  createUserStyleInputFromDraft,
  createUserStyleVisualDna,
  mergeUserStyleDraftWithDisabledFields,
  type UserStyleFieldRequest,
} from './userStyleDraftBuilders';
import { formatBytes, useT } from '../../lib/i18n';

type UserStyleEditorMode = 'create' | 'edit';

interface UserStyleEditorSurfaceProps {
  sessionId: number;
  mode: UserStyleEditorMode;
  initialDraft: UserStylePresetDraft;
  initialSource: UserStylePresetSource | null;
  /** Saved with a new style, such as the analyzed image of a Prompt Wizard draft. */
  initialAssets?: UserStylePresetAssets;
  /** Visual DNA fields the draft leaves empty: marked, and required before saving. */
  pendingFields?: UserStyleVisualDnaKey[];
  /** Fields the agent filled. Marked «suggested» until the user changes them. */
  suggestedFields?: UserStyleVisualDnaKey[];
  /** «Pedir solo esa parte»: the draft's agent writes the missing fields. Absent hides the button. */
  requestFields?: UserStyleFieldRequest;
  editingStyleId?: string;
  selectedStyleLayers?: unknown[];
  onClose: () => void;
  onSaved: (style: UserStylePreset) => void;
  onArchived: (style: UserStylePreset) => void;
}

const DRAFT_ACTIONS: Array<{ id: UserStyleDraftAction; label: string }> = [
  { id: 'draft_from_description', label: 'Draft' },
  { id: 'improve_draft', label: 'Improve' },
  { id: 'make_transferable', label: 'Transfer' },
  { id: 'audit_style_quality', label: 'Audit' },
];

const MAX_REFERENCE_IMAGES = 12;
const NO_PENDING_FIELDS: UserStyleVisualDnaKey[] = [];
const DEFAULT_REFERENCE_ASSIST_PROMPT =
  'Distill these references into a transferable style preset. Extract visual DNA only; avoid source pose, exact composition, readable text, logos, or character likeness.';

const DRAFT_FIELD_SWITCHES: Array<{ id: UserStyleDraftFieldId; label: string }> = [
  { id: 'name', label: 'Name' },
  { id: 'category', label: 'Category' },
  { id: 'tags', label: 'Tags' },
  { id: 'supportedTasks', label: 'Tasks' },
  { id: 'creative_brief', label: 'Brief' },
  ...USER_STYLE_DNA_FIELDS.map((field) => ({ id: field.key, label: field.label })),
  { id: 'avoidRules', label: 'Avoid' },
];

type ReferenceImageItem = CodexStyleReferenceImage & {
  id: string;
  previewUrl: string;
  included: boolean;
};

function parseListText(value: string) {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of value.split(/[,;\n]/g)) {
    const clean = part.trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(clean);
  }
  return list;
}

function uniqueTextList(values: string[]) {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const value of values) {
    const clean = value.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(clean);
  }
  return list;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Style action failed.';
}

function taskLabel(task: UserStylePresetTask) {
  return task.replace(/_/g, ' ');
}

function stripReferenceImage(item: ReferenceImageItem): CodexStyleReferenceImage {
  return {
    id: item.id,
    name: item.name,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    role: item.role,
    notes: item.notes,
  };
}

function mergeSourceData(sourceData: unknown, extraData: Record<string, unknown>) {
  if (sourceData && typeof sourceData === 'object' && !Array.isArray(sourceData)) {
    return { ...sourceData, ...extraData };
  }
  if (sourceData === undefined || sourceData === null) return extraData;
  return { previous: sourceData, ...extraData };
}

function useUserStyleEditorSessionController({
  mode,
  initialDraft,
  initialSource,
  initialAssets,
  pendingFields = NO_PENDING_FIELDS,
  suggestedFields = NO_PENDING_FIELDS,
  requestFields,
  editingStyleId,
  selectedStyleLayers = [],
  onClose,
  onSaved,
  onArchived,
}: UserStyleEditorSurfaceProps) {
  const { t } = useT();
  const [draft, setDraft] = useState<UserStylePresetDraft>(initialDraft);
  const sourceRef = useRef<UserStylePresetSource | null>(initialSource);
  const [section, setSection] = useState<'basics' | 'dna' | 'references' | 'assistant'>(
    pendingFields.length + suggestedFields.length > 0 ? 'dna' : 'basics',
  );
  // Text the agent wrote, by field. A field is «suggested» while it still holds that text.
  const [suggestions, setSuggestions] = useState<Partial<Record<UserStyleVisualDnaKey, string>>>(
    () =>
      Object.fromEntries(
        suggestedFields.flatMap((key) => {
          const text = initialDraft.visualDna[key]?.trim();
          return text ? [[key, text]] : [];
        }),
      ),
  );
  const [isRequesting, setIsRequesting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [referenceImages, setReferenceImages] = useState<ReferenceImageItem[]>([]);
  const [disabledDraftFields, setDisabledDraftFields] = useState<UserStyleDraftFieldId[]>([]);
  const [tagsText, setTagsText] = useState(() => initialDraft.tags.join(', '));
  const [avoidRulesText, setAvoidRulesText] = useState(() => initialDraft.avoidRules.join('\n'));
  const [assistPrompt, setAssistPrompt] = useState('');
  const [assistAction, setAssistAction] = useState<UserStyleDraftAction>('draft_from_description');
  const [assistWarnings, setAssistWarnings] = useState<string[]>(initialDraft.warnings);
  const [isSaving, setIsSaving] = useState(false);
  const [isAssisting, setIsAssisting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const referenceImageUrlsRef = useRef<string[]>([]);
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const closeDialog = () => setDialogOpen(false);

  useEffect(
    () => () => {
      for (const url of referenceImageUrlsRef.current) URL.revokeObjectURL(url);
      referenceImageUrlsRef.current = [];
    },
    [],
  );

  // A pending or suggested field is never filled with generic text: empty means missing.
  const requiredFields = useMemo(
    () => [
      ...new Set([...pendingFields, ...(Object.keys(suggestions) as UserStyleVisualDnaKey[])]),
    ],
    [pendingFields, suggestions],
  );
  const missingFields = useMemo(
    () => requiredFields.filter((key) => !String(draft.visualDna[key] ?? '').trim()),
    [draft.visualDna, requiredFields],
  );
  const normalizedDraft = useMemo(() => {
    const visualDna = createUserStyleVisualDna(draft.visualDna);
    for (const key of missingFields) visualDna[key] = '';
    return {
      ...draft,
      tags: parseListText(tagsText),
      avoidRules: parseListText(avoidRulesText),
      visualDna,
    };
  }, [avoidRulesText, draft, missingFields, tagsText]);

  const canSave = normalizedDraft.name.trim().length > 0 && missingFields.length === 0 && !isSaving;
  const includedReferenceImages = useMemo(
    () => referenceImages.flatMap((image) => (image.included ? [stripReferenceImage(image)] : [])),
    [referenceImages],
  );
  const referenceSummary = useMemo(
    () => createUserStyleReferenceImageSummary(includedReferenceImages),
    [includedReferenceImages],
  );
  const disabledDraftFieldSet = useMemo(
    () => new Set<UserStyleDraftFieldId>(disabledDraftFields),
    [disabledDraftFields],
  );
  const updateDraft = <K extends keyof UserStylePresetDraft>(
    key: K,
    value: UserStylePresetDraft[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const updateVisualDna = (key: UserStyleVisualDnaKey | 'creative_brief', value: string) => {
    setDraft((current) => ({
      ...current,
      visualDna: {
        ...current.visualDna,
        [key]: value,
      },
    }));
  };

  const toggleTask = (task: UserStylePresetTask) => {
    setDraft((current) => {
      const exists = current.supportedTasks.includes(task);
      const supportedTasks = exists
        ? current.supportedTasks.filter((item) => item !== task)
        : [...current.supportedTasks, task];
      return { ...current, supportedTasks };
    });
  };

  const toggleDraftField = (field: UserStyleDraftFieldId) => {
    setDisabledDraftFields((current) =>
      current.includes(field) ? current.filter((item) => item !== field) : [...current, field],
    );
  };

  const handleReferenceFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const images = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (images.length === 0) {
      setAssistWarnings((current) =>
        uniqueTextList([...current, 'Only image files can be used as style references.']),
      );
      return;
    }

    const items = images.map((file, index) => {
      // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- Registered immediately below; removal, overflow and unmount revoke the same previewUrl.
      const previewUrl = URL.createObjectURL(file);
      referenceImageUrlsRef.current.push(previewUrl);
      return {
        id: `style-ref-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        role: 'style_reference' as const,
        notes: '',
        previewUrl,
        included: true,
      };
    });

    const referenceDraft = createUserStyleDraftFromReferenceImages(
      items.map(stripReferenceImage),
      assistPrompt,
    );
    if (referenceImages.length === 0 && normalizedDraft.name.trim() === 'Custom Style') {
      setDraft(referenceDraft);
      setTagsText(referenceDraft.tags.join(', '));
      setAvoidRulesText(referenceDraft.avoidRules.join('\n'));
      setAssistWarnings((current) => uniqueTextList([...current, ...referenceDraft.warnings]));
    }

    setReferenceImages((current) => {
      const openSlots = Math.max(0, MAX_REFERENCE_IMAGES - current.length);
      const accepted = items.slice(0, openSlots);
      for (const item of items.slice(openSlots)) URL.revokeObjectURL(item.previewUrl);
      return [...current, ...accepted];
    });
    setAssistAction('draft_from_description');
    setAssistPrompt((current) => current || DEFAULT_REFERENCE_ASSIST_PROMPT);
    sourceRef.current ??= {
      kind: 'manual',
      note: 'Created from visual references in Style Editor.',
    };
  };

  const handleRemoveReferenceImage = (id: string) => {
    setReferenceImages((current) => {
      const target = current.find((image) => image.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter((image) => image.id !== id);
    });
  };

  const updateReferenceImage = (
    id: string,
    patch: Partial<Pick<ReferenceImageItem, 'included' | 'notes' | 'role'>>,
  ) => {
    setReferenceImages((current) =>
      current.map((image) => (image.id === id ? { ...image, ...patch } : image)),
    );
  };

  const createSourceForSave = () => {
    const baseSource =
      sourceRef.current ??
      ({
        kind: 'manual',
        note: 'Created manually in Style Editor.',
      } satisfies UserStylePresetSource);
    if (includedReferenceImages.length === 0 && disabledDraftFields.length === 0) return baseSource;

    return {
      ...baseSource,
      note:
        baseSource.note ??
        (includedReferenceImages.length > 0
          ? 'Created with visual references in Style Editor.'
          : 'Created in Style Editor.'),
      data: mergeSourceData(baseSource.data, {
        ...(includedReferenceImages.length > 0
          ? {
              referenceImages: includedReferenceImages,
              referenceSummary,
            }
          : {}),
        ...(disabledDraftFields.length > 0 ? { disabledDraftFields } : {}),
      }),
    };
  };

  const handleAssist = async () => {
    setError(null);
    setIsAssisting(true);
    try {
      const description = [assistPrompt.trim(), referenceSummary].filter(Boolean).join('\n\n');
      const response = await draftUserStylePreset({
        action: assistAction,
        description,
        draft: normalizedDraft,
        selectedStyleLayers,
        referenceImages: includedReferenceImages,
        disabledFields: disabledDraftFields,
      });
      const nextDraft = mergeUserStyleDraftWithDisabledFields(
        normalizedDraft,
        response.draft,
        disabledDraftFields,
      );
      setDraft(nextDraft);
      setTagsText(nextDraft.tags.join(', '));
      setAvoidRulesText(nextDraft.avoidRules.join('\n'));
      setAssistWarnings(uniqueTextList([...nextDraft.warnings, ...response.warnings]));
      const assistData = {
        action: assistAction,
        source: response.source,
        referenceImages: includedReferenceImages,
        disabledDraftFields,
      };
      // A Prompt Wizard draft keeps its origin and session; the assist is recorded beside it.
      sourceRef.current =
        sourceRef.current?.kind === 'prompt_wizard'
          ? {
              ...sourceRef.current,
              data: mergeSourceData(sourceRef.current.data, { assist: assistData }),
            }
          : {
              kind: 'codex_assist',
              note:
                includedReferenceImages.length > 0
                  ? 'Created or revised through style assist with visual references.'
                  : 'Created or revised through style assist.',
              data: assistData,
            };
    } catch (assistError) {
      setError(getErrorMessage(assistError));
    } finally {
      setIsAssisting(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    setIsSaving(true);
    try {
      const input = createUserStyleInputFromDraft(
        normalizedDraft,
        createSourceForSave(),
        mode === 'create' ? initialAssets : undefined,
      );
      const saved =
        mode === 'edit' && editingStyleId
          ? await updateUserStylePreset(editingStyleId, input)
          : await createUserStylePreset(input);
      onSaved(saved);
    } catch (saveError) {
      setError(getErrorMessage(saveError));
    } finally {
      setIsSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!editingStyleId) return;
    setError(null);
    setIsSaving(true);
    try {
      const archived = await archiveUserStylePreset(editingStyleId);
      onArchived(archived);
    } catch (archiveError) {
      setError(getErrorMessage(archiveError));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!editingStyleId) return;
    setError(null);
    setIsSaving(true);
    try {
      const duplicate = await duplicateUserStylePreset(editingStyleId);
      onSaved(duplicate);
    } catch (duplicateError) {
      setError(getErrorMessage(duplicateError));
    } finally {
      setIsSaving(false);
    }
  };

  const previewPrompt = buildStylePromptText({
    id: 'draft',
    name: normalizedDraft.name,
    category: normalizedDraft.category,
    style: normalizedDraft.visualDna,
  });
  const sections = ['basics', 'dna', 'references', 'assistant'] as const;
  const sectionLabels = {
    basics: 'Identity',
    dna: 'Visual DNA',
    references: 'References',
    assistant: 'Assistant',
  };

  return {
    dialogOpen,
    closeDialog,
    mode,
    draft,
    onClose,
    sections,
    section,
    setSection,
    sectionLabels,
    updateDraft,
    tagsText,
    setTagsText,
    updateVisualDna,
    toggleTask,
    avoidRulesText,
    setAvoidRulesText,
    handleReferenceFiles,
    includedReferenceImages,
    referenceImages,
    updateReferenceImage,
    handleRemoveReferenceImage,
    assistAction,
    setAssistAction,
    assistPrompt,
    setAssistPrompt,
    disabledDraftFieldSet,
    toggleDraftField,
    handleAssist,
    isAssisting,
    isSaving,
    normalizedDraft,
    previewPrompt,
    assistWarnings,
    handleDuplicate,
    handleArchive,
    error,
    handleSave,
    canSave,
    missingFields,
    pendingFields: requiredFields,
    suggestions,
    canRequestFields: Boolean(requestFields),
    isRequesting,
    requestError,
    handleRequestFields: async () => {
      if (!requestFields || missingFields.length === 0 || isRequesting) return;
      setIsRequesting(true);
      setRequestError(null);
      try {
        const answer = await requestFields(missingFields);
        const filled = missingFields.filter((key) => answer[key]?.trim());
        if (filled.length === 0) throw new Error(t('promptWizard.report.styleEditor.askEmpty'));
        const texts = Object.fromEntries(filled.map((key) => [key, answer[key]!.trim()]));
        setDraft((current) => ({
          ...current,
          visualDna: { ...current.visualDna, ...texts },
        }));
        setSuggestions((current) => ({ ...current, ...texts }));
      } catch (failure) {
        // The agent failed: no other agent is tried and the fields stay empty.
        setRequestError(failure instanceof Error ? failure.message : String(failure));
      } finally {
        setIsRequesting(false);
      }
    },
    previewImage: initialAssets?.previewImage
      ? toStudioAssetUrl(initialAssets.previewImage, { variant: 'thumb', maxEdge: 160 })
      : undefined,
  };
}

type UserStyleEditorSessionViewModel = ReturnType<typeof useUserStyleEditorSessionController>;

function UserStyleEditorSessionView({ model }: { model: UserStyleEditorSessionViewModel }) {
  const {
    dialogOpen,
    closeDialog,
    mode,
    draft,
    onClose,
    sections,
    section,
    setSection,
    sectionLabels,
    isAssisting,
    isSaving,
    normalizedDraft,
    previewPrompt,
    assistWarnings,
    handleDuplicate,
    handleArchive,
    error,
    handleSave,
    canSave,
    missingFields,
    previewImage,
  } = model;
  const { t } = useT();
  const missingFieldSet = new Set(missingFields);
  const missingLabels = USER_STYLE_DNA_FIELDS.filter((field) => missingFieldSet.has(field.key)).map(
    (field) => field.label,
  );

  return (
    <Dialog
      open={dialogOpen}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) closeDialog();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus='[aria-label="Close style editor"]'
        data-user-style-editor
        aria-label="Style editor"
        className="studio-style-editor inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none p-0 gap-0"
      >
        <header className="user-style-header">
          {previewImage && (
            <img
              src={previewImage}
              alt={t('promptWizard.report.styleEditor.imageAlt')}
              className="size-12 shrink-0 rounded-[var(--wb-radius-sm)] object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <p>{mode === 'edit' ? 'Custom style' : 'New custom style'}</p>
            <h2>{draft.name || 'Untitled style'}</h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label="Close style editor"
            onClick={closeDialog}
          >
            <X width={18} height={18} />
          </Button>
        </header>
        <div className="user-style-workspace">
          <nav
            className="user-style-navigation"
            role="tablist"
            aria-label="Style editor sections"
            aria-orientation="vertical"
          >
            {sections.map((id) => (
              <button
                key={id}
                id={`style-editor-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={section === id}
                aria-controls={`style-editor-${id}`}
                tabIndex={section === id ? 0 : -1}
                onClick={() => setSection(id)}
                onKeyDown={(event) => {
                  if (
                    !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(
                      event.key,
                    )
                  )
                    return;
                  event.preventDefault();
                  const next =
                    event.key === 'Home'
                      ? sections[0]
                      : event.key === 'End'
                        ? sections[3]
                        : sections[
                            (sections.indexOf(id) +
                              (event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : 3)) %
                              4
                          ];
                  setSection(next);
                  document.getElementById(`style-editor-tab-${next}`)?.focus();
                }}
              >
                {sectionLabels[id]}
              </button>
            ))}
          </nav>
          <UserStyleEditorForm model={model} />
          <aside className="user-style-preview" aria-label="Style draft preview">
            <h3>Prompt preview</h3>
            <p>{normalizedDraft.category || 'Uncategorized'}</p>
            <pre>{previewPrompt}</pre>
            {normalizedDraft.avoidRules.length > 0 && (
              <>
                <h4>Avoid</h4>
                <p>{normalizedDraft.avoidRules.join(', ')}</p>
              </>
            )}
            {assistWarnings.map((warning) => (
              <p key={warning} className="text-[color:var(--wb-warning)]">
                {warning}
              </p>
            ))}
          </aside>
        </div>
        <footer className="user-style-footer">
          <div className="user-style-chip-list">
            {mode === 'edit' && (
              <>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={handleDuplicate}
                  disabled={isSaving || isAssisting}
                >
                  <Copy width={14} height={14} />
                  Duplicate
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={handleArchive}
                  disabled={isSaving || isAssisting}
                >
                  <Trash2 width={14} height={14} />
                  Archive
                </Button>
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="text-[color:var(--wb-danger)]">
              {error}
            </p>
          )}
          {missingLabels.length > 0 && (
            <p role="status" className="text-[color:var(--wb-warning)]">
              {t('promptWizard.report.styleEditor.missing', {
                count: missingLabels.length,
                fields: missingLabels.join(', '),
              })}
            </p>
          )}
          <Button
            variant="default"
            type="button"
            onClick={handleSave}
            disabled={!canSave || isAssisting}
            className=""
          >
            <Save width={16} height={16} />
            {isSaving ? 'Saving…' : 'Save style'}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

const UserStyleEditorSession: React.FC<UserStyleEditorSurfaceProps> = (props) => {
  const view = useUserStyleEditorSessionController(props);
  return <UserStyleEditorSessionView model={view} />;
};

export const UserStyleEditorSurface: React.FC<UserStyleEditorSurfaceProps> = (props) => (
  <UserStyleEditorSession key={props.sessionId} {...props} />
);

function UserStyleEditorForm({
  model,
}: {
  model: Pick<
    UserStyleEditorSessionViewModel,
    | 'section'
    | 'draft'
    | 'updateDraft'
    | 'tagsText'
    | 'setTagsText'
    | 'updateVisualDna'
    | 'toggleTask'
    | 'avoidRulesText'
    | 'setAvoidRulesText'
    | 'handleReferenceFiles'
    | 'includedReferenceImages'
    | 'referenceImages'
    | 'updateReferenceImage'
    | 'handleRemoveReferenceImage'
    | 'assistAction'
    | 'setAssistAction'
    | 'assistPrompt'
    | 'setAssistPrompt'
    | 'disabledDraftFieldSet'
    | 'toggleDraftField'
    | 'handleAssist'
    | 'isAssisting'
    | 'isSaving'
    | 'missingFields'
    | 'pendingFields'
    | 'suggestions'
    | 'canRequestFields'
    | 'isRequesting'
    | 'requestError'
    | 'handleRequestFields'
  >;
}) {
  const { t } = useT();
  const {
    section,
    draft,
    updateDraft,
    tagsText,
    setTagsText,
    updateVisualDna,
    toggleTask,
    avoidRulesText,
    setAvoidRulesText,
    handleReferenceFiles,
    includedReferenceImages,
    referenceImages,
    updateReferenceImage,
    handleRemoveReferenceImage,
    assistAction,
    setAssistAction,
    assistPrompt,
    setAssistPrompt,
    disabledDraftFieldSet,
    toggleDraftField,
    handleAssist,
    isAssisting,
    isSaving,
    missingFields,
    pendingFields,
    suggestions,
    canRequestFields,
    isRequesting,
    requestError,
    handleRequestFields,
  } = model;

  return (
    <section
      className="user-style-form"
      role="tabpanel"
      id={`style-editor-${section}`}
      aria-labelledby={`style-editor-tab-${section}`}
    >
      {section === 'basics' && (
        <>
          <h3>Give your style an identity</h3>
          <label>
            Name
            <Input
              value={draft.name}
              onChange={(event) => updateDraft('name', event.target.value)}
              maxLength={160}
            />
          </label>
          <label>
            Category
            <Input
              value={draft.category}
              onChange={(event) => updateDraft('category', event.target.value)}
            />
          </label>
          <label>
            Tags
            <Input
              value={tagsText}
              onChange={(event) => setTagsText(event.target.value)}
              placeholder="Separate tags with commas"
            />
          </label>
          <label>
            Creative brief
            <Textarea
              value={draft.visualDna.creative_brief ?? ''}
              onChange={(event) => updateVisualDna('creative_brief', event.target.value)}
              rows={4}
            />
          </label>
          <fieldset>
            <legend>Use this style for</legend>
            <div className="user-style-chip-list">
              {USER_STYLE_SUPPORTED_TASKS.map((task) => (
                <Button
                  variant="ghost"
                  key={task}
                  type="button"
                  aria-pressed={draft.supportedTasks.includes(task)}
                  onClick={() => toggleTask(task)}
                >
                  {taskLabel(task)}
                </Button>
              ))}
            </div>
          </fieldset>
        </>
      )}
      {section === 'dna' && (
        <>
          <h3>Define the visual language</h3>
          {pendingFields.length > 0 && <p>{t('promptWizard.report.styleEditor.intro')}</p>}
          {missingFields.length > 0 && canRequestFields && (
            <div className="user-style-chip-list">
              <Button
                variant="ghost"
                type="button"
                disabled={isRequesting || isSaving}
                onClick={() => void handleRequestFields()}
              >
                {isRequesting
                  ? t('promptWizard.report.styleEditor.asking')
                  : t('promptWizard.report.styleEditor.ask')}
              </Button>
            </div>
          )}
          {requestError && (
            <p role="alert" className="text-[color:var(--wb-danger)]">
              {t('promptWizard.report.styleEditor.askFailed', { reason: requestError })}
            </p>
          )}
          <div className="user-style-dna-fields">
            {USER_STYLE_DNA_FIELDS.map((field) => {
              const pending = pendingFields.includes(field.key);
              const missing = missingFields.includes(field.key);
              const suggested =
                suggestions[field.key] !== undefined &&
                draft.visualDna[field.key] === suggestions[field.key];
              return (
                <label key={field.key}>
                  <span>
                    {field.label}
                    {pending && (
                      <span
                        className={`ml-2 text-xs ${missing ? 'text-[color:var(--wb-warning)]' : 'text-[color:var(--wb-muted)]'}`}
                      >
                        {missing
                          ? t('promptWizard.report.styleEditor.pending')
                          : suggested
                            ? t('promptWizard.report.styleEditor.suggested')
                            : t('promptWizard.report.styleEditor.written')}
                      </span>
                    )}
                  </span>
                  <Textarea
                    value={draft.visualDna[field.key] ?? ''}
                    onChange={(event) => updateVisualDna(field.key, event.target.value)}
                    rows={3}
                    required={pending}
                    aria-invalid={missing || undefined}
                    placeholder={
                      pending ? t('promptWizard.report.styleEditor.placeholder') : undefined
                    }
                  />
                </label>
              );
            })}
          </div>
          <label>
            Avoid
            <Textarea
              value={avoidRulesText}
              onChange={(event) => setAvoidRulesText(event.target.value)}
              rows={3}
            />
          </label>
        </>
      )}
      {section === 'references' && (
        <>
          <h3>Collect visual references</h3>
          <label className="user-style-upload">
            <Upload width={24} height={24} />
            Add reference images
            <FileUploadInput
              accept="image/*"
              multiple
              aria-label="Add style reference images"
              onChange={(event) => {
                handleReferenceFiles(event.target.files);
                event.target.value = '';
              }}
            />
          </label>
          <p>
            {includedReferenceImages.length} of {MAX_REFERENCE_IMAGES} references included
          </p>
          <div className="user-style-reference-grid">
            {referenceImages.map((image) => (
              <article key={image.id}>
                <img src={image.previewUrl} alt={image.name} />
                <p>
                  {image.name}
                  {image.sizeBytes ? ` · ${formatBytes(image.sizeBytes)}` : ''}
                </p>
                <div className="user-style-chip-list">
                  <Button
                    variant="ghost"
                    type="button"
                    aria-pressed={image.included}
                    onClick={() => updateReferenceImage(image.id, { included: !image.included })}
                  >
                    {image.included ? 'Included' : 'Excluded'}
                  </Button>
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() =>
                      updateReferenceImage(image.id, {
                        role:
                          image.role === 'avoid_reference' ? 'style_reference' : 'avoid_reference',
                      })
                    }
                  >
                    {image.role === 'avoid_reference' ? 'Avoid' : 'Style reference'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    aria-label={`Remove ${image.name}`}
                    onClick={() => handleRemoveReferenceImage(image.id)}
                  >
                    <X width={14} height={14} />
                  </Button>
                </div>
                <label>
                  Reference notes
                  <Input
                    value={image.notes ?? ''}
                    onChange={(event) =>
                      updateReferenceImage(image.id, { notes: event.target.value })
                    }
                  />
                </label>
              </article>
            ))}
          </div>
        </>
      )}
      {section === 'assistant' && (
        <>
          <h3>Develop your style</h3>
          <Field>
            <FieldLabel className="block">Action</FieldLabel>
            <Select<string>
              modal={false}
              value={String(assistAction)}
              onValueChange={(nextValue: string | null) =>
                setAssistAction((nextValue ?? '') as UserStyleDraftAction)
              }
              items={[
                ...[
                  DRAFT_ACTIONS.map((action) => ({
                    value: String(action.id),
                    label: String(action.label),
                  })),
                ]
                  .flat()
                  .filter((item) => item != null && typeof item === 'object'),
              ]}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DRAFT_ACTIONS.map((action) => (
                  <SelectItem key={action.id} value={String(action.id)}>
                    {action.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <label>
            Instructions
            <Textarea
              aria-label="Style assistant instructions"
              value={assistPrompt}
              onChange={(event) => setAssistPrompt(event.target.value)}
              rows={6}
              placeholder="Describe the visual language you want to create or improve."
            />
          </label>
          <details>
            <summary>Fields the assistant can change</summary>
            <div className="user-style-chip-list">
              {DRAFT_FIELD_SWITCHES.map((field) => (
                <Button
                  variant="ghost"
                  key={field.id}
                  type="button"
                  aria-pressed={!disabledDraftFieldSet.has(field.id)}
                  onClick={() => toggleDraftField(field.id)}
                >
                  {field.label}
                </Button>
              ))}
            </div>
          </details>
          <Button
            variant="default"
            type="button"
            onClick={handleAssist}
            disabled={isAssisting || isSaving}
            className=""
          >
            <Sparkles width={16} height={16} />
            {isAssisting ? 'Working…' : 'Apply assistant draft'}
          </Button>
        </>
      )}
    </section>
  );
}
