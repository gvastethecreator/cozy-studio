import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { EmptyState } from '../../../components/EmptyState';
import { openWizardChatPanel } from '../../../components/prompt-wizard/chatPanelState';
import { requestStudioOpen } from '../../../hooks/useStudioOpenRequest';
import { promptFormatLabel } from '../i18n/labels';
import { isVideoGenerationPrompt } from '../domain/analysis/promptPresentation';
import type { BatchTarget } from '../domain/generation/batch';
import { COZY_ASPECT_RATIOS } from '../domain/integrations/cozy';
import { toCozyGenerationError } from '../services/cozyGeneration';
import { callLibrary, onLibraryChanged } from '../services/storage';
import { onPromptSaved, parseChatStyleId } from '../store/chatStore';
import { navigateWizard } from '../store/navigation';
import { useCozyStore } from '../store/cozyStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { SessionMode, type PromptArchiveKind, type Session } from '../types';
import type { SavedPrompt, SavedPromptSourceKind } from '../types/chat';
import { IconSearch } from './Icons';
import { PromptArchiveCard } from './PromptArchiveCard';
import { Button } from './ui/Button';
import { Select } from './ui/Form';

interface ArchiveRow {
  id: string;
  kind: PromptArchiveKind;
  title: string;
  text: string;
  tags: string[];
  format?: string;
  isFavorite: boolean;
  createdAt: number;
  /** Where the prompt came from: a session's card or entry, or the shelf's own sources. */
  source: SavedPromptSourceKind;
  /** Absent for shelf prompts, which belong to no session. */
  sessionId?: string;
  sessionName?: string;
  /** Where its images go when generated here. Absent when the card or piece no longer exists. */
  target?: BatchTarget;
  /** What the row is, so a change goes to the right place. */
  origin:
    | { type: 'result'; resultId: string }
    | { type: 'entry'; entryId: string }
    | { type: 'saved'; promptId: string };
  aspectRatio?: string;
  thumbnail?: string;
  styleIds?: string[];
}

const KINDS: readonly PromptArchiveKind[] = ['prompt', 'element', 'video'];

/**
 * The shelf's prompts from the chat, the Library, workflows and by hand. A session's copy
 * (source `session`) is not listed again: its session row already shows it.
 */
function shelfRow(prompt: SavedPrompt): ArchiveRow {
  return {
    id: `saved:${prompt.id}`,
    kind: prompt.format === 'video' ? 'video' : 'prompt',
    title: prompt.title,
    text: prompt.text,
    tags: prompt.tags,
    ...(prompt.format === 'video' ? {} : { format: prompt.format }),
    isFavorite: prompt.isFavorite,
    createdAt: prompt.createdAt,
    source: prompt.source.kind,
    origin: { type: 'saved', promptId: prompt.id },
    styleIds: prompt.styleIds,
  };
}

function rowsOf(session: Session): ArchiveRow[] {
  const ratio = session.media?.aspectRatio;
  const aspectRatio =
    ratio && (COZY_ASPECT_RATIOS as readonly string[]).includes(ratio) ? ratio : undefined;
  const base = {
    source: 'session' as const,
    sessionId: session.id,
    sessionName: session.name,
    aspectRatio,
    thumbnail: session.media?.previewUrl || undefined,
  };
  const results = session.results
    .filter((result) => !isVideoGenerationPrompt(result))
    .map<ArchiveRow>((result) => ({
      ...base,
      id: `result:${result.id}`,
      kind: 'prompt',
      title: result.title,
      text: result.contentT2I || result.content,
      tags: result.tags ?? [],
      format: result.origin?.format,
      isFavorite: Boolean(result.isFavorite),
      createdAt: result.timestamp,
      target: { kind: 'result', resultId: result.id },
      origin: { type: 'result', resultId: result.id },
    }));
  const entries = (session.promptArchive ?? []).map<ArchiveRow>((entry) => {
    const { resultId, elementId } = entry.source;
    const target: BatchTarget | undefined =
      elementId && session.elements?.some((element) => element.id === elementId)
        ? { kind: 'element', elementId }
        : resultId &&
            session.results.some((result) => result.id === resultId) &&
            entry.kind !== 'video'
          ? { kind: 'result', resultId }
          : undefined;
    return {
      ...base,
      id: `entry:${entry.id}`,
      kind: entry.kind,
      title: entry.title,
      text: entry.text,
      tags: entry.tags,
      format: entry.format,
      isFavorite: Boolean(entry.isFavorite),
      createdAt: entry.createdAt,
      target,
      origin: { type: 'entry', entryId: entry.id },
    };
  });
  return [...results, ...entries];
}

/** Every prompt of the project, with search, favorites, tags and format. */
export function PromptArchiveView() {
  const { t } = useT();
  const workspace = useWorkspaceStore((state) =>
    state.workspaces.find((item) => item.id === state.activeWorkspaceId && !item.isDeleted),
  );
  const [search, setSearch] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [kind, setKind] = useState<PromptArchiveKind | ''>('');
  const [format, setFormat] = useState('');
  const [sessionFilter, setSessionFilter] = useState('');
  const [tag, setTag] = useState('');
  const [source, setSource] = useState<SavedPromptSourceKind | ''>('');
  const [scope, setScope] = useState<'project' | 'all'>('project');
  const [status, setStatus] = useState<Record<string, string>>({});
  const [shelf, setShelf] = useState<SavedPrompt[]>([]);
  const [shelfRevision, setShelfRevision] = useState(0);
  const reloadShelf = () => setShelfRevision((value) => value + 1);

  useEffect(() => {
    let live = true;
    void callLibrary<SavedPrompt[]>('prompt.list', {})
      .then((list) => live && setShelf(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [shelfRevision]);
  useEffect(() => {
    const offLibrary = onLibraryChanged(reloadShelf);
    const offSaved = onPromptSaved(reloadShelf);
    return () => {
      offLibrary();
      offSaved();
    };
  }, []);

  const rows = useMemo(() => {
    if (!workspace) return [];
    const hidden = new Set(workspace.deletedSessionIds);
    const saved = shelf
      .filter(
        (prompt) =>
          prompt.source.kind !== 'session' &&
          (scope === 'all' || prompt.workspaceId === workspace.id),
      )
      .map(shelfRow);
    return workspace.sessions
      .filter((session) => !session.isDeleted && !hidden.has(session.id))
      .flatMap(rowsOf)
      .concat(saved)
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [workspace, shelf, scope]);

  const formats = useMemo(
    () => [...new Set(rows.flatMap((row) => (row.format ? [row.format] : [])))].sort(),
    [rows],
  );
  const sessions = useMemo(
    () => [
      ...new Map(
        rows.flatMap((row) => (row.sessionId ? [[row.sessionId, row.sessionName ?? '']] : [])) as [
          string,
          string,
        ][],
      ).entries(),
    ],
    [rows],
  );
  const sources = useMemo(() => [...new Set(rows.map((row) => row.source))], [rows]);
  const tags = useMemo(() => [...new Set(rows.flatMap((row) => row.tags))].sort(), [rows]);

  const needle = search.trim().toLowerCase();
  const shown = rows.filter(
    (row) =>
      (!onlyFavorites || row.isFavorite) &&
      (!kind || row.kind === kind) &&
      (!source || row.source === source) &&
      (!sessionFilter || row.sessionId === sessionFilter) &&
      (!format || row.format === format) &&
      (!tag || row.tags.includes(tag)) &&
      (!needle ||
        `${row.title} ${row.text} ${row.sessionName ?? ''} ${row.tags.join(' ')}`
          .toLowerCase()
          .includes(needle)),
  );

  const say = (id: string, message: string) =>
    setStatus((current) => ({ ...current, [id]: message }));

  /** One change in the row's session: its card or its saved entry. */
  const change = async (row: ArchiveRow, patch: { isFavorite?: boolean; tags?: string[] }) => {
    try {
      if (row.origin.type === 'saved') {
        await callLibrary('prompt.patch', { id: row.origin.promptId, ...patch });
        reloadShelf();
        return;
      }
      if (!row.sessionId) return;
      await useWorkspaceStore.getState().updateSessionById(row.sessionId, (session) => ({
        ...session,
        updatedAt: Date.now(),
        results:
          row.origin.type === 'result'
            ? session.results.map((result) =>
                result.id === (row.origin as { resultId: string }).resultId
                  ? { ...result, ...patch }
                  : result,
              )
            : session.results,
        promptArchive:
          row.origin.type === 'entry'
            ? session.promptArchive?.map((entry) =>
                entry.id === (row.origin as { entryId: string }).entryId
                  ? { ...entry, ...patch }
                  : entry,
              )
            : session.promptArchive,
      }));
    } catch {
      say(row.id, t('promptWizard.archive.changeFailed'));
    }
  };

  const open = (row: ArchiveRow) =>
    row.sessionId &&
    navigateWizard({
      project: workspace?.id ?? null,
      session: row.sessionId,
      view: SessionMode.ANALYZER,
    });

  /** Create gets the prompt and its styles; a shelf prompt notes that it was used. */
  const openInCreate = (row: ArchiveRow) => {
    const taken = requestStudioOpen({
      kind: 'create',
      prompt: row.text,
      referenceIds: [],
      referenceUrls: [],
      mode: 'replace',
    });
    if (!taken) {
      say(row.id, t('promptWizard.chat.card.noCreate'));
      return;
    }
    for (const id of row.styleIds ?? []) {
      const style = parseChatStyleId(id);
      if (style) requestStudioOpen({ kind: 'style', ...style });
    }
    if (row.origin.type === 'saved')
      void callLibrary('prompt.patch', { id: row.origin.promptId, used: true }).catch(
        () => undefined,
      );
  };

  const sendToWizard = (row: ArchiveRow) =>
    openWizardChatPanel({
      context: { prompt: row.text, ...(workspace ? { workspaceId: workspace.id } : {}) },
      intent: 'prompts',
    });

  const remove = async (row: ArchiveRow) => {
    if (row.origin.type !== 'saved') return;
    try {
      await callLibrary('prompt.delete', { id: row.origin.promptId });
      reloadShelf();
    } catch {
      say(row.id, t('promptWizard.archive.changeFailed'));
    }
  };

  const generate = async (row: ArchiveRow) => {
    if (!row.target || !row.sessionId) return;
    say(row.id, t('promptWizard.archive.generating'));
    try {
      await useCozyStore.getState().generateBatch([
        {
          key: row.id,
          sessionId: row.sessionId,
          prompt: row.text,
          target: row.target,
          count: 1,
          aspectRatio: row.aspectRatio,
        },
      ]);
      say(row.id, t('promptWizard.archive.generated'));
    } catch (failure) {
      say(
        row.id,
        t(
          `promptWizard.generate.error.${toCozyGenerationError(failure).code}` as 'promptWizard.generate.error.http_error',
        ),
      );
    }
  };

  const fieldClass =
    'min-h-(--control-height) rounded-lg border border-app-line bg-app-inset px-2 text-sm text-app-text';

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-lg font-semibold text-app-text">{t('promptWizard.archive.title')}</h1>
        <p className="text-sm text-app-muted">
          {t('promptWizard.archive.count', { count: shown.length })}
        </p>
      </header>
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative min-w-56 flex-1 text-xs text-app-muted">
          {t('promptWizard.archive.search')}
          <IconSearch className="pointer-events-none absolute bottom-3 left-2.5 h-4 w-4" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('promptWizard.archive.searchPlaceholder')}
            className={`${fieldClass} mt-1 w-full pl-8`}
          />
        </label>
        <div className="text-xs text-app-muted" title={t('promptWizard.archive.scopeHint')}>
          {t('promptWizard.archive.scope')}
          <Select
            aria-label={t('promptWizard.archive.scope')}
            value={scope}
            onValueChange={(value) => setScope(value === 'all' ? 'all' : 'project')}
            containerClassName="mt-1"
            options={[
              { label: t('promptWizard.archive.scope.project'), value: 'project' },
              { label: t('promptWizard.archive.scope.all'), value: 'all' },
            ]}
          />
        </div>
        {sources.length > 1 && (
          <div className="text-xs text-app-muted">
            {t('promptWizard.archive.sourceFilter')}
            <Select
              aria-label={t('promptWizard.archive.sourceFilter')}
              value={source}
              onValueChange={(value) => setSource(value as SavedPromptSourceKind | '')}
              containerClassName="mt-1"
              options={[
                { label: t('promptWizard.archive.allSources'), value: '' },
                ...sources.map((item) => ({
                  label: t(`promptWizard.archive.source.${item}`),
                  value: item,
                })),
              ]}
            />
          </div>
        )}
        {sessions.length > 1 && (
          <div className="text-xs text-app-muted">
            {t('promptWizard.archive.sessionFilter')}
            <Select
              aria-label={t('promptWizard.archive.sessionFilter')}
              value={sessionFilter}
              onValueChange={setSessionFilter}
              containerClassName="mt-1 max-w-56"
              options={[
                { label: t('promptWizard.archive.allSessions'), value: '' },
                ...sessions.map(([id, name]) => ({ label: name, value: id })),
              ]}
            />
          </div>
        )}
        {formats.length > 0 && (
          <div className="text-xs text-app-muted">
            {t('promptWizard.archive.format')}
            <Select
              aria-label={t('promptWizard.archive.format')}
              value={format}
              onValueChange={setFormat}
              containerClassName="mt-1"
              options={[
                { label: t('promptWizard.archive.allFormats'), value: '' },
                ...formats.map((item) => ({ label: promptFormatLabel(item, t), value: item })),
              ]}
            />
          </div>
        )}
        {tags.length > 0 && (
          <div className="text-xs text-app-muted">
            {t('promptWizard.archive.tag')}
            <Select
              aria-label={t('promptWizard.archive.tag')}
              value={tag}
              onValueChange={setTag}
              containerClassName="mt-1"
              options={[
                { label: t('promptWizard.archive.allTags'), value: '' },
                ...tags.map((item) => ({ label: promptFormatLabel(item, t), value: item })),
              ]}
            />
          </div>
        )}
        <label className="flex min-h-(--control-height) items-center gap-2 text-xs text-app-text">
          <input
            type="checkbox"
            checked={onlyFavorites}
            onChange={(event) => setOnlyFavorites(event.target.checked)}
          />
          {t('promptWizard.archive.onlyFavorites')}
        </label>
      </div>
      <div
        role="tablist"
        aria-label={t('promptWizard.archive.kind')}
        className="flex flex-wrap gap-1"
      >
        {(['', ...KINDS] as const).map((item) => (
          <button
            key={item || 'all'}
            type="button"
            role="tab"
            aria-selected={kind === item}
            onClick={() => setKind(item)}
            className={`min-h-9 rounded-lg border px-3 text-sm ${
              kind === item
                ? 'border-app-accent bg-app-accent/10 text-app-text'
                : 'border-app-line text-app-muted hover:text-app-text'
            }`}
          >
            {item ? t(`promptWizard.archive.kind.${item}`) : t('promptWizard.archive.allKinds')}
          </button>
        ))}
      </div>
      {rows.length === 0 || shown.length === 0 ? (
        <EmptyState
          size="compact"
          className="rounded-[var(--wb-radius)]"
          title={
            rows.length === 0 ? t('promptWizard.archive.empty') : t('promptWizard.archive.noMatch')
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {shown.map((row) => (
            <PromptArchiveCard
              key={row.id}
              thumbnail={row.thumbnail}
              title={row.title}
              content={row.text}
              badge={`${t(`promptWizard.archive.kind.${row.kind}`)}${row.format ? ` · ${promptFormatLabel(row.format, t)}` : ''}`}
              meta={
                row.sessionName === undefined
                  ? t(`promptWizard.archive.source.${row.source}`)
                  : t('promptWizard.archive.session', { name: row.sessionName })
              }
              tags={row.tags}
              isFavorite={row.isFavorite}
              onToggleFavorite={() => void change(row, { isFavorite: !row.isFavorite })}
              onAddTag={(value) => {
                const next = value.trim().toLowerCase();
                if (next && !row.tags.includes(next))
                  void change(row, { tags: [...row.tags, next] });
              }}
              onRemoveTag={(value) =>
                void change(row, { tags: row.tags.filter((item) => item !== value) })
              }
              status={status[row.id]}
              actions={
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    title={t('promptWizard.chat.card.useInCreateHint')}
                    onClick={() => openInCreate(row)}
                  >
                    {t('promptWizard.chat.card.useInCreate')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    title={t('promptWizard.archive.sendToWizardHint')}
                    onClick={() => sendToWizard(row)}
                  >
                    {t('promptWizard.archive.sendToWizard')}
                  </Button>
                  {row.sessionId ? (
                    <>
                      <Button type="button" size="sm" variant="secondary" onClick={() => open(row)}>
                        {t('promptWizard.archive.open')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={!row.target}
                        title={
                          row.target ? undefined : t('promptWizard.archive.generateNeedsTarget')
                        }
                        onClick={() => void generate(row)}
                      >
                        {t('promptWizard.archive.generate')}
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      title={t('promptWizard.archive.deleteHint')}
                      onClick={() => void remove(row)}
                    >
                      {t('promptWizard.archive.delete')}
                    </Button>
                  )}
                </>
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
