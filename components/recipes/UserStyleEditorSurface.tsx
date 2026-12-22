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
import { ConfirmationModal } from '../ConfirmationModal';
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
import { formatBytes, useT, type TranslationKey, t } from '../../lib/i18n';
import type { MessageKey } from '../../lib/i18n/en';
import { useLatestRef } from '../../hooks/useLatestRef';

type UserStyleEditorMode = 'create' | 'edit';

interface UserStyleEditorSurfaceProps {
  sessionId: number;
  mode: UserStyleEditorMode;
  initialDraft: UserStylePresetDraft;
  initialSource: UserStylePresetSource | null;
  /** Saved with a new style, such as the analyzed image of an extension draft. */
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

const DRAFT_ACTIONS: Array<{ id: UserStyleDraftAction; labelKey: TranslationKey }> = [
  { id: 'draft_from_description', labelKey: 'styleEditor.action.draft' },
  { id: 'improve_draft', labelKey: 'styleEditor.action.improve' },
  { id: 'make_transferable', labelKey: 'styleEditor.action.transfer' },
  { id: 'audit_style_quality', labelKey: 'styleEditor.action.audit' },
];

const MAX_REFERENCE_IMAGES = 12;
const NO_PENDING_FIELDS: UserStyleVisualDnaKey[] = [];
const DEFAULT_REFERENCE_ASSIST_PROMPT =
  'Distill these references into a transferable style preset. Extract visual DNA only; avoid source pose, exact composition, readable text, logos, or character likeness.';

const DRAFT_FIELD_SWITCHES: Array<{ id: UserStyleDraftFieldId; labelKey: TranslationKey }> = [
  { id: 'name', labelKey: 'styleEditor.field.name' },
  { id: 'category', labelKey: 'styleEditor.field.category' },
  { id: 'tags', labelKey: 'styleEditor.field.tags' },
  { id: 'supportedTasks', labelKey: 'styleEditor.field.tasks' },
  { id: 'creative_brief', labelKey: 'styleEditor.field.brief' },
  ...USER_STYLE_DNA_FIELDS.map((field) => ({ id: field.key, labelKey: field.labelKey })),
  { id: 'avoidRules', labelKey: 'styleEditor.field.avoid' },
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
  return error instanceof Error ? error.message : t('styleEditor.actionFailed');
}

/** Names of the stored task ids. */
const TASK_LABEL_KEYS: Record<UserStylePresetTask, MessageKey> = {
  image_generate: 'styleEditor.task.imageGenerate',
  image_edit: 'styleEditor.task.imageEdit',
  style_preset_card: 'styleEditor.task.styleCard',
  sprite_sheet: 'styleEditor.task.spriteSheet',
  texture_generate: 'styleEditor.task.texture',
};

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

type UserStyleEditorOperation =
  | 'idle'
  | 'assisting'
  | 'requesting'
  | 'saving'
  | 'archiving'
  | 'duplicating';

function sameTextList(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function changedUserStyleDraftFields(
  base: UserStylePresetDraft,
  current: UserStylePresetDraft,
): UserStyleDraftFieldId[] {
  const changed: UserStyleDraftFieldId[] = [];
  if (base.name !== current.name) changed.push('name');
  if (base.category !== current.category) changed.push('category');
  if (!sameTextList(base.tags, current.tags)) changed.push('tags');
  if (!sameTextList(base.supportedTasks, current.supportedTasks)) changed.push('supportedTasks');
  if (!sameTextList(base.avoidRules, current.avoidRules)) changed.push('avoidRules');
  for (const field of USER_STYLE_DNA_FIELDS) {
    if ((base.visualDna[field.key] ?? '') !== (current.visualDna[field.key] ?? ''))
      changed.push(field.key);
  }
  if ((base.visualDna.creative_brief ?? '') !== (current.visualDna.creative_brief ?? ''))
    changed.push('creative_brief');
  return changed;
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
  const [requestError, setRequestError] = useState<string | null>(null);
  const [referenceImages, setReferenceImages] = useState<ReferenceImageItem[]>([]);
  const [disabledDraftFields, setDisabledDraftFields] = useState<UserStyleDraftFieldId[]>([]);
  const [tagsText, setTagsText] = useState(() => initialDraft.tags.join(', '));
  const [avoidRulesText, setAvoidRulesText] = useState(() => initialDraft.avoidRules.join('\n'));
  const [assistPrompt, setAssistPrompt] = useState('');
  const [assistAction, setAssistAction] = useState<UserStyleDraftAction>('draft_from_description');
  const [assistWarnings, setAssistWarnings] = useState<string[]>(initialDraft.warnings);
  const [operation, setOperation] = useState<UserStyleEditorOperation>('idle');
  const operationRef = useRef<UserStyleEditorOperation>('idle');
  const [error, setError] = useState<string | null>(null);
  const referenceImageUrlsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const closeDialog = () => setDialogOpen(false);
  const startOperation = (next: Exclude<UserStyleEditorOperation, 'idle'>) => {
    if (operationRef.current !== 'idle') return false;
    operationRef.current = next;
    setOperation(next);
    return true;
  };
  const finishOperation = (next: Exclude<UserStyleEditorOperation, 'idle'>) => {
    if (operationRef.current !== next) return;
    operationRef.current = 'idle';
    setOperation('idle');
  };
  const busy = operation !== 'idle';
  const isRequesting = operation === 'requesting';
  const isAssisting = operation === 'assisting';
  const isSaving =
    operation === 'saving' || operation === 'archiving' || operation === 'duplicating';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const url of referenceImageUrlsRef.current) URL.revokeObjectURL(url);
      referenceImageUrlsRef.current = [];
    };
  }, []);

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
  const normalizedDraftRef = useLatestRef(normalizedDraft);
  const tagsTextRef = useLatestRef(tagsText);
  const avoidRulesTextRef = useLatestRef(avoidRulesText);
  const disabledDraftFieldsRef = useLatestRef(disabledDraftFields);

  const canSave = normalizedDraft.name.trim().length > 0 && missingFields.length === 0 && !busy;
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
      setAssistWarnings((current) => uniqueTextList([...current, t('styleEditor.onlyImages')]));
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
    if (referenceImages.length === 0 && !normalizedDraft.name.trim()) {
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
    if (!startOperation('assisting')) return;
    setError(null);
    const requestDraft = normalizedDraft;
    const requestTagsText = tagsText;
    const requestAvoidRulesText = avoidRulesText;
    try {
      const description = [assistPrompt.trim(), referenceSummary].filter(Boolean).join('\n\n');
      const response = await draftUserStylePreset({
        action: assistAction,
        description,
        draft: requestDraft,
        selectedStyleLayers,
        referenceImages: includedReferenceImages,
        disabledFields: disabledDraftFields,
      });
      if (!mountedRef.current) return;
      const currentDraft = normalizedDraftRef.current;
      const tagsEdited = tagsTextRef.current !== requestTagsText;
      const avoidRulesEdited = avoidRulesTextRef.current !== requestAvoidRulesText;
      const preservedFields = [
        ...new Set<UserStyleDraftFieldId>([
          ...disabledDraftFields,
          ...disabledDraftFieldsRef.current,
          ...changedUserStyleDraftFields(requestDraft, currentDraft),
          ...(tagsEdited ? (['tags'] as const) : []),
          ...(avoidRulesEdited ? (['avoidRules'] as const) : []),
        ]),
      ];
      const nextDraft = mergeUserStyleDraftWithDisabledFields(
        currentDraft,
        response.draft,
        preservedFields,
      );
      setDraft(nextDraft);
      if (!tagsEdited) setTagsText(nextDraft.tags.join(', '));
      if (!avoidRulesEdited) setAvoidRulesText(nextDraft.avoidRules.join('\n'));
      setAssistWarnings(uniqueTextList([...nextDraft.warnings, ...response.warnings]));
      const assistData = {
        action: assistAction,
        source: response.source,
        referenceImages: includedReferenceImages,
        disabledDraftFields,
      };
      // An extension draft keeps its origin and session; the assist is recorded beside it.
      sourceRef.current =
        sourceRef.current?.kind === 'extension'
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
      if (mountedRef.current) setError(getErrorMessage(assistError));
    } finally {
      finishOperation('assisting');
    }
  };

  const handleSave = async () => {
    if (!startOperation('saving')) return;
    setError(null);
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
      if (mountedRef.current) setError(getErrorMessage(saveError));
    } finally {
      finishOperation('saving');
    }
  };

  const handleArchive = async () => {
    if (!editingStyleId || !startOperation('archiving')) return;
    setError(null);
    try {
      const archived = await archiveUserStylePreset(editingStyleId);
      onArchived(archived);
    } catch (archiveError) {
      if (mountedRef.current) setError(getErrorMessage(archiveError));
    } finally {
      finishOperation('archiving');
    }
  };

  const handleDuplicate = async () => {
    if (!editingStyleId || !startOperation('duplicating')) return;
    setError(null);
    try {
      const duplicate = await duplicateUserStylePreset(editingStyleId);
      onSaved(duplicate);
    } catch (duplicateError) {
      if (mountedRef.current) setError(getErrorMessage(duplicateError));
    } finally {
      finishOperation('duplicating');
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
    basics: t('styleEditor.section.basics'),
    dna: t('styleDetail.visualDna'),
    references: t('composer.ui.refs'),
    assistant: t('inspector.transcript.assistant'),
  };

  return {
    savedName: initialDraft.name,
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
    busy,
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
      if (!requestFields || missingFields.length === 0 || !startOperation('requesting')) return;
      setRequestError(null);
      try {
        const answer = await requestFields(missingFields);
        const filled = missingFields.filter((key) => answer[key]?.trim());
        if (filled.length === 0) throw new Error(t('styleDraft.askEmpty'));
        if (!mountedRef.current) return;
        const currentDraft = normalizedDraftRef.current;
        const applied: Partial<Record<UserStyleVisualDnaKey, string>> = {};
        for (const key of filled) {
          if (String(currentDraft.visualDna[key] ?? '').trim()) continue;
          applied[key] = answer[key]!.trim();
        }
        setDraft((current) => ({
          ...current,
          visualDna: { ...current.visualDna, ...applied },
        }));
        setSuggestions((current) => ({ ...current, ...applied }));
      } catch (failure) {
        // The agent failed: no other agent is tried and the fields stay empty.
        if (mountedRef.current)
          setRequestError(failure instanceof Error ? failure.message : String(failure));
      } finally {
        finishOperation('requesting');
      }
    },
    previewImage: initialAssets?.previewImage
      ? toStudioAssetUrl(initialAssets.previewImage, { variant: 'thumb', maxEdge: 160 })
      : undefined,
  };
}

type UserStyleEditorSessionViewModel = ReturnType<typeof useUserStyleEditorSessionController>;

function UserStyleEditorSessionView({ model }: { model: UserStyleEditorSessionViewModel }) {
  const [confirmArchive, setConfirmArchive] = useState(false);
  const {
    savedName,
    dialogOpen,
    closeDialog,
    mode,
    draft,
    onClose,
    sections,
    section,
    setSection,
    sectionLabels,
    busy,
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
    (field) => t(field.labelKey),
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
        initialFocus="[data-style-editor-close]"
        data-user-style-editor
        aria-label={t('styleEditor.title')}
        className="studio-style-editor inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none p-0 gap-0"
      >
        <header className="user-style-header">
          {previewImage && (
            <img
              src={previewImage}
              alt={t('styleDraft.imageAlt')}
              className="size-12 shrink-0 rounded-thumb object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <p>
              {mode === 'edit' ? t('styleEditor.customStyle') : t('styleEditor.newCustomStyle')}
            </p>
            <h2>{draft.name || t('styleEditor.untitled')}</h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            aria-label={t('styleEditor.close')}
            data-icon-action=""
            data-style-editor-close
            onClick={closeDialog}
          >
            <X width={18} height={18} />
          </Button>
        </header>
        <div className="user-style-workspace">
          <nav
            className="user-style-navigation"
            role="tablist"
            aria-label={t('styleEditor.sections')}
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
          <aside className="user-style-preview" aria-label={t('styleEditor.draftPreview')}>
            <h3>{t('styleEditor.promptPreview')}</h3>
            <p>{normalizedDraft.category || t('styleEditor.uncategorized')}</p>
            <pre>{previewPrompt}</pre>
            {normalizedDraft.avoidRules.length > 0 && (
              <>
                <h4>{t('styleEditor.avoid')}</h4>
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
                <Button variant="ghost" type="button" onClick={handleDuplicate} disabled={busy}>
                  <Copy width={14} height={14} />
                  {t('settings.styles.duplicate')}
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setConfirmArchive(true)}
                  disabled={busy}
                >
                  <Trash2 width={14} height={14} />
                  {t('settings.styles.archive')}
                </Button>
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="text-[color:var(--wb-danger)]">
              {error}
            </p>
          )}
          {!draft.name.trim() && (
            <p role="status" className="text-[color:var(--wb-muted)]">
              {t('styleEditor.needsName')}
            </p>
          )}
          {missingLabels.length > 0 && (
            <p role="status" className="text-[color:var(--wb-warning)]">
              {t('styleDraft.missing', {
                count: missingLabels.length,
                fields: missingLabels.join(', '),
              })}
            </p>
          )}
          <Button
            variant="default"
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            className=""
          >
            <Save width={16} height={16} />
            {isSaving ? t('settings.chrome.saving') : t('styleEditor.save')}
          </Button>
        </footer>
        <ConfirmationModal
          isOpen={confirmArchive}
          title={t('settings.styles.archiveTitle', { name: savedName })}
          description={t('settings.styles.archiveDescription')}
          confirmLabel={t('settings.styles.archive')}
          tone="warning"
          onClose={() => setConfirmArchive(false)}
          onConfirm={() => {
            setConfirmArchive(false);
            void handleArchive();
          }}
        />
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

type UserStyleEditorFormModel = Pick<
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
  | 'busy'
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

function UserStyleEditorForm({ model }: { model: UserStyleEditorFormModel }) {
  const { section } = model;
  return (
    <section
      className="user-style-form"
      role="tabpanel"
      id={`style-editor-${section}`}
      aria-labelledby={`style-editor-tab-${section}`}
    >
      {section === 'basics' && <UserStyleBasicsTab model={model} />}
      {section === 'dna' && <UserStyleDnaTab model={model} />}
      {section === 'references' && <UserStyleReferencesTab model={model} />}
      {section === 'assistant' && <UserStyleAssistantTab model={model} />}
    </section>
  );
}

function UserStyleBasicsTab({ model }: { model: UserStyleEditorFormModel }) {
  const { t } = useT();
  const { draft, updateDraft, tagsText, setTagsText, updateVisualDna, toggleTask } = model;
  return (
    <>
      <h3>{t('styleEditor.identity')}</h3>
      <label>
        {t('library.row.name')}
        <Input
          value={draft.name}
          onChange={(event) => updateDraft('name', event.target.value)}
          placeholder={t('styleEditor.nameHint')}
          maxLength={160}
        />
      </label>
      <label>
        {t('styleEditor.category')}
        <Input
          value={draft.category}
          onChange={(event) => updateDraft('category', event.target.value)}
          placeholder={t('styleEditor.categoryHint')}
        />
      </label>
      <label>
        {t('library.organize.tags')}
        <Input
          value={tagsText}
          onChange={(event) => setTagsText(event.target.value)}
          placeholder={t('styleEditor.tagsHint')}
        />
      </label>
      <label>
        {t('styleEditor.brief')}
        <Textarea
          value={draft.visualDna.creative_brief ?? ''}
          onChange={(event) => updateVisualDna('creative_brief', event.target.value)}
          placeholder={t('styleEditor.briefHint')}
          rows={4}
        />
      </label>
      <fieldset>
        <legend>{t('styleEditor.useFor')}</legend>
        <div className="user-style-chip-list">
          {USER_STYLE_SUPPORTED_TASKS.map((task) => (
            <Button
              variant="ghost"
              key={task}
              type="button"
              aria-pressed={draft.supportedTasks.includes(task)}
              onClick={() => toggleTask(task)}
            >
              {t(TASK_LABEL_KEYS[task])}
            </Button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

function UserStyleDnaTab({ model }: { model: UserStyleEditorFormModel }) {
  const { t } = useT();
  const {
    draft,
    updateVisualDna,
    avoidRulesText,
    setAvoidRulesText,
    busy,
    missingFields,
    pendingFields,
    suggestions,
    canRequestFields,
    isRequesting,
    requestError,
    handleRequestFields,
  } = model;
  return (
    <>
      <h3>{t('styleEditor.defineLanguage')}</h3>
      <p>{t(pendingFields.length > 0 ? 'styleDraft.intro' : 'styleEditor.dna.intro')}</p>
      {missingFields.length > 0 && canRequestFields && (
        <div className="user-style-chip-list">
          <Button
            variant="ghost"
            type="button"
            disabled={busy}
            onClick={() => void handleRequestFields()}
          >
            {isRequesting ? t('styleDraft.asking') : t('styleDraft.ask')}
          </Button>
        </div>
      )}
      {requestError && (
        <p role="alert" className="text-[color:var(--wb-danger)]">
          {t('styleDraft.askFailed', { reason: requestError })}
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
                {t(field.labelKey)}
                {pending && (
                  <span
                    className={`ml-2 text-xs ${missing ? 'text-[color:var(--wb-warning)]' : 'text-[color:var(--wb-muted)]'}`}
                  >
                    {missing
                      ? t('styleDraft.pending')
                      : suggested
                        ? t('styleDraft.suggested')
                        : t('styleDraft.written')}
                  </span>
                )}
              </span>
              <Textarea
                value={draft.visualDna[field.key] ?? ''}
                onChange={(event) => updateVisualDna(field.key, event.target.value)}
                rows={3}
                required={pending}
                aria-invalid={missing || undefined}
                placeholder={pending ? t('styleDraft.placeholder') : t(field.hintKey)}
              />
            </label>
          );
        })}
      </div>
      <label>
        {t('styleEditor.avoid')}
        <Textarea
          value={avoidRulesText}
          onChange={(event) => setAvoidRulesText(event.target.value)}
          rows={3}
        />
      </label>
    </>
  );
}

function UserStyleReferencesTab({ model }: { model: UserStyleEditorFormModel }) {
  const { t } = useT();
  const {
    handleReferenceFiles,
    includedReferenceImages,
    referenceImages,
    updateReferenceImage,
    handleRemoveReferenceImage,
  } = model;
  return (
    <>
      <h3>{t('styleEditor.collectReferences')}</h3>
      <label className="user-style-upload">
        <Upload width={24} height={24} />
        {t('styleEditor.addReferences')}
        <FileUploadInput
          accept="image/*"
          multiple
          aria-label={t('styleEditor.addStyleReferences')}
          onChange={(event) => {
            handleReferenceFiles(event.target.files);
            event.target.value = '';
          }}
        />
      </label>
      <p>
        {t('styleEditor.referencesIncluded', {
          count: includedReferenceImages.length,
          max: MAX_REFERENCE_IMAGES,
        })}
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
                {image.included ? t('styleEditor.included') : t('styleEditor.excluded')}
              </Button>
              <Button
                variant="ghost"
                type="button"
                onClick={() =>
                  updateReferenceImage(image.id, {
                    role: image.role === 'avoid_reference' ? 'style_reference' : 'avoid_reference',
                  })
                }
              >
                {image.role === 'avoid_reference'
                  ? t('styleEditor.avoid')
                  : t('styleEditor.reference')}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('styleEditor.removeReference', { name: image.name })}
                onClick={() => handleRemoveReferenceImage(image.id)}
              >
                <X width={14} height={14} />
              </Button>
            </div>
            <label>
              {t('styleEditor.referenceNotes')}
              <Input
                value={image.notes ?? ''}
                onChange={(event) => updateReferenceImage(image.id, { notes: event.target.value })}
              />
            </label>
          </article>
        ))}
      </div>
    </>
  );
}

function UserStyleAssistantTab({ model }: { model: UserStyleEditorFormModel }) {
  const { t } = useT();
  const {
    assistAction,
    setAssistAction,
    assistPrompt,
    setAssistPrompt,
    disabledDraftFieldSet,
    toggleDraftField,
    handleAssist,
    busy,
    isAssisting,
  } = model;
  return (
    <>
      <h3>{t('styleEditor.develop')}</h3>
      <Field>
        <FieldLabel className="block">{t('styleEditor.actionLabel')}</FieldLabel>
        <Select<string>
          modal={false}
          value={String(assistAction)}
          onValueChange={(nextValue: string | null) =>
            setAssistAction((nextValue ?? '') as UserStyleDraftAction)
          }
          items={DRAFT_ACTIONS.map((action) => ({
            value: String(action.id),
            label: t(action.labelKey),
          }))}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DRAFT_ACTIONS.map((action) => (
              <SelectItem key={action.id} value={String(action.id)}>
                {t(action.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <label>
        {t('styleEditor.instructions')}
        <Textarea
          aria-label={t('styleEditor.assistantInstructions')}
          value={assistPrompt}
          onChange={(event) => setAssistPrompt(event.target.value)}
          rows={6}
          placeholder={t('styleEditor.assistantPlaceholder')}
        />
      </label>
      <details>
        <summary>{t('styleEditor.assistantFields')}</summary>
        <div className="user-style-chip-list">
          {DRAFT_FIELD_SWITCHES.map((field) => (
            <Button
              variant="ghost"
              key={field.id}
              type="button"
              aria-pressed={!disabledDraftFieldSet.has(field.id)}
              onClick={() => toggleDraftField(field.id)}
            >
              {t(field.labelKey)}
            </Button>
          ))}
        </div>
      </details>
      <Button variant="default" type="button" onClick={handleAssist} disabled={busy} className="">
        <Sparkles width={16} height={16} />
        {isAssisting ? t('styleEditor.working') : t('styleEditor.applyDraft')}
      </Button>
    </>
  );
}
