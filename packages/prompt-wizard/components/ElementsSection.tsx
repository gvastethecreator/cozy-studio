import { memo, useEffect, useId, useRef, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { toStudioAssetUrl } from '../../../services/studio-api/assetUrls';
import type { WizardMessageKey as MessageKey } from '../i18n';
import type { CozyGenerationLink, CozyResultImage } from '../domain/integrations/cozy';
import { runScopedAnalysis } from '../services/ai/scopedAnalysisRun';
import { cozyGeneration } from '../services/cozyGeneration';
import { useReportFocus } from '../store/reportFocus';
import { useWorkspaceStore } from '../store/workspaceStore';
import { ELEMENT_KINDS, type ElementKind, type PromptElement, type Session } from '../types';
import { IconCheck, IconCopy, IconPlus, IconSave, IconSparkles, IconTrash } from './Icons';
import { Button } from './ui/Button';
import { Select } from './ui/Form';

export interface ElementsSectionProps {
  session: Session;
}

const KIND_LABELS: Record<ElementKind, MessageKey> = {
  character: 'promptWizard.report.elements.kind.character',
  object: 'promptWizard.report.elements.kind.object',
  background: 'promptWizard.report.elements.kind.background',
  texture: 'promptWizard.report.elements.kind.texture',
};

const KIND_GROUPS: Record<ElementKind, MessageKey> = {
  character: 'promptWizard.report.elements.group.character',
  object: 'promptWizard.report.elements.group.object',
  background: 'promptWizard.report.elements.group.background',
  texture: 'promptWizard.report.elements.group.texture',
};

/** Archive tag per kind, so the Prompts view can filter element prompts by kind. */
const ARCHIVE_TAGS: Record<ElementKind, string> = {
  character: 'personaje',
  object: 'objeto',
  background: 'fondo',
  texture: 'textura',
};

/**
 * The session's own agent writes the prompt of a piece (`scope: 'element'`). A failed agent
 * is not replaced by another; the piece stays and the caller says why. The box and its confidence
 * are saved when the agent finds the piece in the image.
 */
async function askPiecePrompt(sessionId: string, elementId: string): Promise<void> {
  const store = useWorkspaceStore.getState();
  const session = store.workspaces.flatMap((w) => w.sessions).find((s) => s.id === sessionId);
  const piece = session?.elements?.find((element) => element.id === elementId);
  if (!session || !piece) return;
  const answer = await runScopedAnalysis({
    session,
    scope: 'element',
    input: { element: { kind: piece.kind, label: piece.label } },
  });
  if (answer.scope !== 'element') throw new Error('scope_mismatch');
  const { prompt, box_2d, confidence } = answer.element;
  await store.updateSessionById(sessionId, (current) => ({
    ...current,
    elements: current.elements?.map((element) =>
      element.id === elementId
        ? {
            ...element,
            prompt,
            ...(box_2d ? { box_2d } : {}),
            ...(confidence ? { confidence } : {}),
          }
        : element,
    ),
    updatedAt: Date.now(),
  }));
}

/** Calm text for a failed ask: a cancelled manual exchange says nothing. */
const askFailure = (error: unknown): string | null =>
  error instanceof DOMException && error.name === 'AbortError'
    ? null
    : error instanceof Error
      ? error.message
      : String(error);

/** Only the pieces matter here: a save of anything else leaves the section as it is. */
const sameElements = (previous: ElementsSectionProps, next: ElementsSectionProps) =>
  previous.session === next.session ||
  (previous.session.id === next.session.id && previous.session.elements === next.session.elements);

/**
 * The pieces of the reference, grouped by kind. Each one has a checkbox, an editable prompt,
 * copy, save to Prompts and remove. The checked pieces are generated from the batch bar at the
 * bottom of the view (`BatchGenerateBar`), which also follows their receipts; each image is linked
 * to its piece by catalog id. A piece pressed on the image overlay is highlighted here through
 * `reportFocus`.
 */
export const ElementsSection = memo(function ElementsSection({ session }: ElementsSectionProps) {
  const { t } = useT();
  const headingId = useId();
  const elements = session.elements;
  const sessionId = session.id;
  const allSelected = !!elements?.length && elements.every((element) => element.selected);
  const toggleAll = () => {
    for (const element of elements ?? [])
      if (element.selected === allSelected)
        void useWorkspaceStore
          .getState()
          .updateElement(sessionId, element.id, { selected: !allSelected });
  };

  return (
    <section aria-labelledby={headingId} className="mt-8 border-t border-app-line pt-6">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 id={headingId} className="text-sm font-semibold text-app-text">
          {t('promptWizard.report.elements.title')}
          {elements?.length ? (
            <span className="ml-2 font-normal text-app-muted">{elements.length}</span>
          ) : null}
        </h4>
        {elements?.length ? (
          <button type="button" className="studio-ghost-control text-xs" onClick={toggleAll}>
            {allSelected
              ? t('promptWizard.report.elements.selectNone')
              : t('promptWizard.report.elements.selectAll')}
          </button>
        ) : null}
      </header>

      {!elements ? (
        <p className="mb-4 text-sm text-app-muted">{t('promptWizard.report.elements.oldReport')}</p>
      ) : elements.length === 0 ? (
        <p className="mb-4 text-sm text-app-muted">{t('promptWizard.report.elements.none')}</p>
      ) : (
        <div className="space-y-5">
          {ELEMENT_KINDS.map((kind) => {
            const group = elements.filter((element) => element.kind === kind);
            if (group.length === 0) return null;
            return (
              <div key={kind}>
                <h5 className="mb-2 text-xs font-semibold uppercase tracking-wider text-app-muted">
                  {t(KIND_GROUPS[kind])}
                </h5>
                <ul className="space-y-2">
                  {group.map((element) => (
                    <PieceRow key={element.id} sessionId={sessionId} element={element} />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      <AddPieceForm sessionId={sessionId} />

      {elements?.length ? (
        <p className="mt-3 text-xs text-app-muted">
          {t('promptWizard.report.elements.useBatchBar')}
        </p>
      ) : null}
    </section>
  );
}, sameElements);

const PieceRow = memo(function PieceRow({
  sessionId,
  element,
}: {
  sessionId: string;
  element: PromptElement;
}) {
  const { t } = useT();
  const rowRef = useRef<HTMLLIElement>(null);
  const promptId = useId();
  const [draft, setDraft] = useState(element.prompt);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const savedPrompt = useRef(element.prompt);
  const focused = useReportFocus(
    (state) => state.sessionId === sessionId && state.elementId === element.id,
  );
  const fromOverlay = useReportFocus((state) => state.source === 'overlay');
  const store = useWorkspaceStore.getState;

  useEffect(() => {
    const previous = savedPrompt.current;
    setDraft((current) => (current === previous ? element.prompt : current));
    savedPrompt.current = element.prompt;
  }, [element.prompt]);

  // A box pressed on the image overlay brings its piece into view.
  useEffect(() => {
    if (focused && fromOverlay)
      rowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focused, fromOverlay]);

  const focusPiece = () => {
    if (!focused) useReportFocus.getState().focusElement(sessionId, element.id, 'elements');
  };
  const flash = (key: MessageKey) => {
    setNotice(key);
    window.setTimeout(() => setNotice((current) => (current === key ? null : current)), 2000);
  };
  const ask = () => {
    setAsking(true);
    setAskError(null);
    askPiecePrompt(sessionId, element.id)
      .catch((error) => setAskError(askFailure(error)))
      .finally(() => setAsking(false));
  };
  const savePrompt = () => {
    if (draft !== element.prompt)
      void store().updateElement(sessionId, element.id, { prompt: draft });
  };
  const archive = () => {
    savePrompt();
    void store()
      .saveToPromptArchive(
        {
          sessionId,
          kind: 'element',
          title: element.label,
          text: draft.trim(),
          source: { elementId: element.id },
        },
        [ARCHIVE_TAGS[element.kind]],
      )
      .then(
        () => flash('promptWizard.report.elements.archived'),
        () => flash('promptWizard.report.elements.archiveFailed'),
      );
  };

  return (
    <li
      ref={rowRef}
      data-element-id={element.id}
      data-focused={focused || undefined}
      onFocusCapture={focusPiece}
      onPointerDown={focusPiece}
      className={`rounded-lg border p-3 transition-colors ${focused ? 'border-app-accent bg-app-inset' : 'border-app-line'}`}
    >
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={element.selected}
          aria-label={t('promptWizard.report.elements.include', { name: element.label })}
          onChange={(event) =>
            void store().updateElement(sessionId, element.id, { selected: event.target.checked })
          }
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-app-text [overflow-wrap:anywhere]">
            {element.label}
            <span className="ml-2 text-xs font-normal text-app-muted">
              {t(KIND_LABELS[element.kind])}
              {element.origin === 'user' && ` · ${t('promptWizard.report.elements.added')}`}
            </span>
          </p>
          <label htmlFor={promptId} className="sr-only">
            {t('promptWizard.report.elements.promptLabel', { name: element.label })}
          </label>
          <textarea
            id={promptId}
            className="studio-field mt-2 w-full text-sm"
            rows={3}
            value={draft}
            placeholder={t('promptWizard.report.elements.promptPlaceholder')}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={savePrompt}
          />
          {!draft.trim() && (
            <button
              type="button"
              className="studio-ghost-control mt-2 text-xs"
              disabled={asking}
              onClick={ask}
            >
              <IconSparkles className="size-3.5" aria-hidden="true" />
              {asking
                ? t('promptWizard.report.elements.asking')
                : t('promptWizard.report.elements.ask')}
            </button>
          )}
          {askError && (
            <p role="alert" className="mt-1 text-xs text-app-danger">
              {t('promptWizard.report.elements.askFailed', { reason: askError })}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <button
              type="button"
              className="studio-ghost-control text-xs"
              disabled={!draft.trim()}
              onClick={() => {
                void navigator.clipboard.writeText(draft.trim());
                flash('promptWizard.report.copied');
              }}
            >
              <IconCopy className="size-3.5" aria-hidden="true" />
              {t('promptWizard.report.copy')}
            </button>
            <button
              type="button"
              className="studio-ghost-control text-xs"
              disabled={!draft.trim()}
              onClick={archive}
            >
              <IconSave className="size-3.5" aria-hidden="true" />
              {t('promptWizard.report.elements.archive')}
            </button>
            <button
              type="button"
              className="studio-ghost-control text-xs"
              aria-label={t('promptWizard.report.elements.removeLabel', { name: element.label })}
              onClick={() => void store().removeElement(sessionId, element.id)}
            >
              <IconTrash className="size-3.5" aria-hidden="true" />
              {t('promptWizard.report.elements.remove')}
            </button>
            {notice && (
              <span role="status" className="flex items-center gap-1 text-xs text-app-muted">
                <IconCheck className="size-3" aria-hidden="true" />
                {t(notice)}
              </span>
            )}
          </div>
          {element.generations.length > 0 && <PieceImages links={element.generations} />}
        </div>
      </div>
    </li>
  );
});

function PieceImages({ links }: { links: CozyGenerationLink[] }) {
  const { t } = useT();
  const ids = [...new Set(links.flatMap((link) => link.catalogImageIds))];
  const last = links[links.length - 1]!;
  return (
    <div className="mt-3 space-y-2">
      {ids.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {ids.slice(-8).map((id) => (
            <li key={id}>
              <PieceThumb id={id} />
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-app-muted">
        {t(`promptWizard.generate.status.${last.status}` as MessageKey)}
        {ids.length > 0 && ` · ${t('promptWizard.generate.results', { count: ids.length })}`}
      </p>
    </div>
  );
}

/** A Cozy Library image by catalog id. The Wizard keeps only the id. */
function PieceThumb({ id }: { id: string }) {
  const { t } = useT();
  const [image, setImage] = useState<CozyResultImage | 'missing' | null>(null);
  useEffect(() => {
    let live = true;
    cozyGeneration.image(id).then(
      (found) => {
        if (live) setImage(found);
      },
      () => {
        if (live) setImage('missing');
      },
    );
    return () => {
      live = false;
    };
  }, [id]);
  if (image === 'missing')
    return (
      <span className="grid size-16 place-items-center rounded-md border border-app-line p-1 text-center text-2xs text-app-muted">
        {t('promptWizard.generate.imageMissing')}
      </span>
    );
  return image ? (
    <img
      src={toStudioAssetUrl(image.thumbnailUrl ?? image.publicUrl)}
      alt={t('promptWizard.generate.imageAlt')}
      className="size-16 rounded-md border border-app-line object-cover"
      loading="lazy"
    />
  ) : (
    <span className="block size-16 animate-pulse rounded-md bg-app-inset" aria-hidden="true" />
  );
}

function AddPieceForm({ sessionId }: { sessionId: string }) {
  const { t } = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<ElementKind>('object');
  const [prompt, setPrompt] = useState('');
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const askAttempt = useRef(0);

  if (!open)
    return (
      <Button
        variant="secondary"
        className="mt-3 w-full"
        onClick={() => {
          askAttempt.current += 1;
          setAsking(false);
          setAskError(null);
          setFailed(false);
          setOpen(true);
        }}
        icon={<IconPlus className="size-4" />}
      >
        {t('promptWizard.report.elements.add')}
      </Button>
    );

  return (
    <form
      className="mt-3 space-y-2 rounded-lg border border-app-line p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!label.trim() || asking) return;
        setFailed(false);
        setAskError(null);
        const typed = prompt.trim();
        let elementId: string;
        try {
          elementId = await useWorkspaceStore
            .getState()
            .addElement(sessionId, { kind, label, prompt: typed });
        } catch {
          setFailed(true);
          return;
        }
        // No prompt typed, so the session's agent writes it. The piece stays either way.
        if (!typed) {
          const attempt = ++askAttempt.current;
          setAsking(true);
          try {
            await askPiecePrompt(sessionId, elementId);
          } catch (error) {
            const reason = askFailure(error);
            if (reason && attempt === askAttempt.current) {
              // The piece exists without a prompt: the form clears so it is not added twice.
              setLabel('');
              setAskError(reason);
              return;
            }
          } finally {
            if (attempt === askAttempt.current) setAsking(false);
          }
          if (attempt !== askAttempt.current) return;
        }
        setLabel('');
        setPrompt('');
        setOpen(false);
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <div className="space-y-1">
          <label htmlFor={`${id}-label`} className="wizard-field-label">
            {t('promptWizard.report.elements.name')}
          </label>
          <input
            id={`${id}-label`}
            className="studio-field w-full"
            value={label}
            required
            maxLength={120}
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-kind`} className="wizard-field-label">
            {t('promptWizard.report.elements.kindLabel')}
          </label>
          <Select
            id={`${id}-kind`}
            value={kind}
            onValueChange={(next) => setKind(next as ElementKind)}
            options={ELEMENT_KINDS.map((value) => ({ value, label: t(KIND_LABELS[value]) }))}
          />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-prompt`} className="wizard-field-label">
          {t('promptWizard.report.elements.newPrompt')}
        </label>
        <textarea
          id={`${id}-prompt`}
          className="studio-field w-full text-sm"
          rows={3}
          value={prompt}
          aria-describedby={`${id}-prompt-hint`}
          onChange={(event) => setPrompt(event.target.value)}
        />
        <p id={`${id}-prompt-hint`} className="text-xs text-app-muted">
          {t('promptWizard.report.elements.promptHint')}
        </p>
      </div>
      {asking && (
        <p role="status" className="text-xs text-app-muted">
          {t('promptWizard.report.elements.asking')}
        </p>
      )}
      {askError && (
        <p role="alert" className="text-xs text-app-danger">
          {t('promptWizard.report.elements.askFailed', { reason: askError })}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-xs text-app-danger">
          {t('promptWizard.report.elements.addFailed')}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          disabled={!label.trim() || asking}
          icon={<IconPlus className="size-4" />}
        >
          {t('promptWizard.report.elements.addConfirm')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            askAttempt.current += 1;
            setAsking(false);
            setAskError(null);
            setFailed(false);
            setOpen(false);
          }}
        >
          {t('promptWizard.report.elements.cancel')}
        </Button>
      </div>
    </form>
  );
}
