import { useState, type FormEvent } from 'react';
import { IconRefresh as RefreshCw } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
  ComfyConnectionReport,
  ComfyInstallCandidate,
  ComfyManualSettingsProblem,
} from '../../packages/shared/src/outputSources';
import { useT, type TranslationKey } from '../../lib/i18n';
import { updateComfyManualSettings } from '../../services/studio-api/outputSources';
import { StudioApiError } from '../../services/studio-api/http';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import { FolderPicker } from '../FolderPicker';
import { WidgetRow } from '../shell/widgetParts';
import { DetailFacts, type RowTone } from './RowDetails';
import { SettingsInfo, SettingsProblem } from './SettingsLayout';

const COMFY_FLAVOR_KEYS = {
  desktop: 'settings.comfy.flavor.desktop',
  'desktop-legacy': 'settings.comfy.flavor.desktop-legacy',
  portable: 'settings.comfy.flavor.portable',
  git: 'settings.comfy.flavor.git',
  manual: 'settings.comfy.flavor.manual',
  running: 'settings.comfy.flavor.running',
} as const satisfies Record<ComfyInstallCandidate['flavor'], TranslationKey>;

const COMFY_PROBLEM_KEYS = {
  folder_must_be_absolute: 'settings.comfy.problem.folder_must_be_absolute',
  folder_not_found: 'settings.comfy.problem.folder_not_found',
  folder_inside_studio_library: 'settings.comfy.problem.folder_inside_studio_library',
  folder_not_comfy: 'settings.comfy.problem.folder_not_comfy',
  url_invalid: 'settings.comfy.problem.url_invalid',
} as const satisfies Record<ComfyManualSettingsProblem, TranslationKey>;

function isComfyProblem(code: unknown): code is ComfyManualSettingsProblem {
  return typeof code === 'string' && code in COMFY_PROBLEM_KEYS;
}

/** What to say of ComfyUI beside its images, and whether the user has to fix something. */
export function useComfyConnectionState(
  report: ComfyConnectionReport | null,
  installs: readonly ComfyInstallCandidate[],
): { tone: RowTone; text: string; needsFix: boolean; found: boolean } {
  const { t } = useT();
  const server = report?.server ?? null;
  const found = installs.length > 0;
  if (!report || (!found && server?.state === 'not_checked'))
    return { tone: 'muted', text: t('settings.comfy.status.checking'), needsFix: false, found };
  if (report.folderProblem)
    return {
      tone: 'warning',
      text: t('settings.comfy.folderUnused', {
        reason: t(COMFY_PROBLEM_KEYS[report.folderProblem]),
      }),
      needsFix: true,
      found,
    };
  if (server?.state === 'not_found' && server.source === 'manual' && server.url)
    return {
      tone: 'warning',
      text: t('settings.comfy.status.urlNoAnswer', { url: server.url }),
      needsFix: true,
      found,
    };
  if (server?.state === 'running' && server.url)
    return {
      tone: 'ready',
      text: t('settings.comfy.status.running', { url: server.url }),
      needsFix: false,
      found,
    };
  if (found)
    return {
      tone: 'muted',
      text: t('settings.comfy.status.foundNotRunning', { name: installs[0]!.label }),
      needsFix: false,
      found,
    };
  return { tone: 'muted', text: t('settings.comfy.status.notFound'), needsFix: false, found };
}

/** Where this ComfyUI was found and answers, and the folder and address the user can set by hand. */
export function ComfyConnection({
  install,
  report,
  problem,
  askFolder,
  isDetecting,
  onDetect,
}: {
  install: ComfyInstallCandidate | null;
  report: ComfyConnectionReport | null;
  /** What the user has to fix, in words. */
  problem: string | null;
  /** Studio found no ComfyUI: the fields to say where it is are open. */
  askFolder: boolean;
  isDetecting: boolean;
  onDetect: () => void;
}) {
  const { t } = useT();
  const server = report?.server ?? null;
  const facts: Array<[TranslationKey, string | null | undefined]> = [
    ['settings.comfy.fact.kind', install && t(COMFY_FLAVOR_KEYS[install.flavor])],
    [
      'settings.comfy.fact.server',
      server?.state === 'running' && server.url
        ? [server.url, server.version && `v${server.version.replace(/^v/i, '')}`]
            .filter(Boolean)
            .join(' · ')
        : t(
            server?.state === 'not_checked'
              ? 'settings.comfy.fact.notChecked'
              : 'settings.comfy.fact.off',
          ),
    ],
    ['settings.comfy.fact.output', install && (install.outputDir ?? t('settings.comfy.noOutput'))],
    ['settings.comfy.fact.input', install?.inputDir],
    ['settings.comfy.fact.foundIn', install?.foundIn],
    [
      'settings.comfy.fact.checked',
      server?.state === 'running' ? null : server?.checkedUrls.join(', '),
    ],
  ];
  return (
    <div className="grid gap-(--space-3)">
      {problem ? <SettingsProblem>{problem}</SettingsProblem> : null}
      {report ? (
        <DetailFacts>
          {facts.map(([label, value]) =>
            value ? (
              <WidgetRow key={label} label={t(label)} className="[overflow-wrap:anywhere]">
                {value}
              </WidgetRow>
            ) : null,
          )}
        </DetailFacts>
      ) : null}
      <ComfyManualSettingsForm
        // The fields start from the saved values once the first report arrives.
        key={report ? 'loaded' : 'loading'}
        manual={report?.manual ?? null}
        defaultOpen={Boolean(problem) || askFolder}
        onSaved={onDetect}
      />
      <div className="flex flex-wrap items-center gap-(--space-2)">
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={isDetecting}
          data-tooltip={t('settings.comfy.detectAgainHint')}
          onClick={onDetect}
        >
          <RefreshCw aria-hidden="true" className={isDetecting ? 'animate-spin' : undefined} />
          {t('settings.comfy.detectAgain')}
        </Button>
        {install || !report ? null : (
          <a
            className="studio-help-link"
            href="https://comfy.org/download"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('settings.comfy.getDesktop')}
          </a>
        )}
      </div>
    </div>
  );
}

/** The folder and URL the user sets by hand. Saved values win over detection. */
function ComfyManualSettingsForm({
  manual,
  defaultOpen,
  onSaved,
}: {
  manual: ComfyConnectionReport['manual'] | null;
  defaultOpen: boolean;
  onSaved: () => void;
}) {
  const { t } = useT();
  const [folder, setFolder] = useState(manual?.folder ?? '');
  const [serverUrl, setServerUrl] = useState(manual?.serverUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hasSaved = Boolean(manual?.folder || manual?.serverUrl);

  const save = async (next: { folder: string | null; serverUrl: string | null }) => {
    setSaving(true);
    setProblem(null);
    setNotice(null);
    try {
      const saved = await updateComfyManualSettings(next);
      setFolder(saved.folder ?? '');
      setServerUrl(saved.serverUrl ?? '');
      setNotice(
        next.folder || next.serverUrl
          ? t('settings.comfy.manual.saved')
          : t('settings.comfy.manual.cleared'),
      );
      onSaved();
    } catch (cause) {
      const code = cause instanceof StudioApiError ? cause.code : null;
      setProblem(
        isComfyProblem(code) ? t(COMFY_PROBLEM_KEYS[code]) : t('settings.comfy.manual.saveFailed'),
      );
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save({ folder: folder.trim() || null, serverUrl: serverUrl.trim() || null });
  };

  return (
    <details className="settings-disclosure" open={defaultOpen || undefined}>
      <summary>{t('settings.comfy.manual.title')}</summary>
      <form className="grid gap-(--space-3) pt-(--space-2)" onSubmit={submit}>
        <div className="grid min-w-0 gap-1">
          <span className="flex items-center gap-1 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-ink)]">
            {t('settings.comfy.manual.folder')}
            <SettingsInfo
              label={t('settings.comfy.manual.folder')}
              text={t('settings.comfy.manual.folderHint')}
            />
          </span>
          <Input
            size="sm"
            aria-label={t('settings.comfy.manual.folder')}
            value={folder}
            spellCheck={false}
            autoComplete="off"
            placeholder="C:\ComfyUI"
            className="font-mono"
            onChange={(event) => setFolder(event.target.value)}
          />
        </div>
        <FolderPicker purpose="comfy" allowTyping={false} value={folder} onPick={setFolder} />
        <div className="grid min-w-0 gap-1">
          <span className="flex items-center gap-1 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-ink)]">
            {t('settings.comfy.manual.url')}
            <SettingsInfo
              label={t('settings.comfy.manual.url')}
              text={t('settings.comfy.manual.urlHint')}
            />
          </span>
          <Input
            size="sm"
            aria-label={t('settings.comfy.manual.url')}
            value={serverUrl}
            spellCheck={false}
            autoComplete="off"
            inputMode="url"
            placeholder="http://127.0.0.1:8188"
            className="font-mono"
            onChange={(event) => setServerUrl(event.target.value)}
          />
        </div>
        {problem ? (
          <p role="alert" className="text-[length:var(--wbp-label)] text-[color:var(--wb-warning)]">
            {problem}
          </p>
        ) : notice ? (
          <p role="status" className="text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
            {notice}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-(--space-2)">
          <Button variant="default" size="sm" type="submit" disabled={saving}>
            {saving ? <LoaderCircle size={14} className="animate-spin" /> : null}
            {t('settings.comfy.manual.save')}
          </Button>
          {hasSaved ? (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={saving}
              onClick={() => void save({ folder: null, serverUrl: null })}
            >
              {t('settings.comfy.manual.clear')}
            </Button>
          ) : null}
        </div>
      </form>
    </details>
  );
}
