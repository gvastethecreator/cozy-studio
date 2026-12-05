import { useMemo, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { promptFormatLabel } from '../i18n/labels';
import { isVideoGenerationPrompt } from '../domain/analysis/promptPresentation';
import type { BatchTarget } from '../domain/generation/batch';
import { COZY_ASPECT_RATIOS } from '../domain/integrations/cozy';
import { toCozyGenerationError } from '../services/cozyGeneration';
import { navigateWizard } from '../store/navigation';
import { useCozyStore } from '../store/cozyStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { SessionMode, type PromptArchiveKind, type Session } from '../types';
import { IconSearch } from './Icons';
import { PromptArchiveCard } from './PromptArchiveCard';
import { Button } from './ui/Button';

interface ArchiveRow {
  id: string;
  kind: PromptArchiveKind;
  title: string;
  text: string;
  tags: string[];
  format?: string;
  isFavorite: boolean;
  createdAt: number;
  sessionId: string;
  sessionName: string;
  /** Where its images go when generated here. Absent when the card or piece no longer exists. */
  target?: BatchTarget;
  /** What the row is, so a change goes to the right place. */
  origin: { type: 'result'; resultId: string } | { type: 'entry'; entryId: string };
  aspectRatio?: string;
  thumbnail?: string;
}

const KINDS: readonly PromptArchiveKind[] = ['prompt', 'element', 'video'];

function rowsOf(session: Session): ArchiveRow[] {
  const ratio = session.media?.aspectRatio;
  const aspectRatio =
    ratio && (COZY_ASPECT_RATIOS as readonly string[]).includes(ratio) ? ratio : undefined;
  const base = {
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
  const [status, setStatus] = useState<Record<string, string>>({});

  const rows = useMemo(() => {
    if (!workspace) return [];
    const hidden = new Set(workspace.deletedSessionIds);
    return workspace.sessions
      .filter((session) => !session.isDeleted && !hidden.has(session.id))
      .flatMap(rowsOf)
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [workspace]);

  const formats = useMemo(
    () => [...new Set(rows.flatMap((row) => (row.format ? [row.format] : [])))].sort(),
    [rows],
  );
  const sessions = useMemo(
    () => [...new Map(rows.map((row) => [row.sessionId, row.sessionName])).entries()],
    [rows],
  );
  const tags = useMemo(() => [...new Set(rows.flatMap((row) => row.tags))].sort(), [rows]);

  const needle = search.trim().toLowerCase();
  const shown = rows.filter(
    (row) =>
      (!onlyFavorites || row.isFavorite) &&
      (!kind || row.kind === kind) &&
      (!sessionFilter || row.sessionId === sessionFilter) &&
      (!format || row.format === format) &&
      (!tag || row.tags.includes(tag)) &&
      (!needle ||
        `${row.title} ${row.text} ${row.sessionName} ${row.tags.join(' ')}`
          .toLowerCase()
          .includes(needle)),
  );

  const say = (id: string, message: string) =>
    setStatus((current) => ({ ...current, [id]: message }));

  /** One change in the row's session: its card or its saved entry. */
  const change = async (row: ArchiveRow, patch: { isFavorite?: boolean; tags?: string[] }) => {
    try {
      await useWorkspaceStore.getState().updateSessionById(
        row.sessionId,
        (session) => ({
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
        }),
        true,
      );
    } catch {
      say(row.id, t('promptWizard.archive.changeFailed'));
    }
  };

  const open = (row: ArchiveRow) =>
    navigateWizard({
      project: workspace?.id ?? null,
      session: row.sessionId,
      view: SessionMode.ANALYZER,
    });

  const generate = async (row: ArchiveRow) => {
    if (!row.target) return;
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
    'min-h-11 rounded-lg border border-app-line bg-app-inset px-2 text-sm text-app-text';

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
        {sessions.length > 1 && (
          <label className="text-xs text-app-muted">
            {t('promptWizard.archive.sessionFilter')}
            <select
              value={sessionFilter}
              onChange={(event) => setSessionFilter(event.target.value)}
              className={`${fieldClass} mt-1 block max-w-56`}
            >
              <option value="">{t('promptWizard.archive.allSessions')}</option>
              {sessions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {formats.length > 0 && (
          <label className="text-xs text-app-muted">
            {t('promptWizard.archive.format')}
            <select
              value={format}
              onChange={(event) => setFormat(event.target.value)}
              className={`${fieldClass} mt-1 block`}
            >
              <option value="">{t('promptWizard.archive.allFormats')}</option>
              {formats.map((item) => (
                <option key={item} value={item}>
                  {promptFormatLabel(item, t)}
                </option>
              ))}
            </select>
          </label>
        )}
        {tags.length > 0 && (
          <label className="text-xs text-app-muted">
            {t('promptWizard.archive.tag')}
            <select
              value={tag}
              onChange={(event) => setTag(event.target.value)}
              className={`${fieldClass} mt-1 block`}
            >
              <option value="">{t('promptWizard.archive.allTags')}</option>
              {tags.map((item) => (
                <option key={item} value={item}>
                  {promptFormatLabel(item, t)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex min-h-11 items-center gap-2 text-xs text-app-text">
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
      {rows.length === 0 ? (
        <p className="text-sm text-app-muted">{t('promptWizard.archive.empty')}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-app-muted">{t('promptWizard.archive.noMatch')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {shown.map((row) => (
            <PromptArchiveCard
              key={row.id}
              thumbnail={row.thumbnail}
              title={row.title}
              content={row.text}
              badge={`${t(`promptWizard.archive.kind.${row.kind}`)}${row.format ? ` · ${promptFormatLabel(row.format, t)}` : ''}`}
              meta={t('promptWizard.archive.session', { name: row.sessionName })}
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
                  <Button type="button" size="sm" variant="secondary" onClick={() => open(row)}>
                    {t('promptWizard.archive.open')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!row.target}
                    title={row.target ? undefined : t('promptWizard.archive.generateNeedsTarget')}
                    onClick={() => void generate(row)}
                  >
                    {t('promptWizard.archive.generate')}
                  </Button>
                </>
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
