import { providerGuides } from '../../../lib/providerSetup';
import { getProviderSecretStatus } from '../../../services/studio-api/providers';
import type { ProviderSecretStatus } from '../../../packages/shared/src/providerSecrets';
import { ProviderApiKeyControls } from '../../settings/ProviderApiKeyControls';
import { GoogleProviderAuthControls } from '../../settings/GoogleProviderAuthControls';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import { chatgptResetLabel } from '../../../lib/chatgptUsageCopy';
import { isComfyConnected } from '../../../packages/shared/src/onboardingContracts';
import type { ComfyManualSettingsProblem } from '../../../packages/shared/src/outputSources';
import { cancelSubscriptionAuth, startSubscriptionAuth } from '../../../services/studio-api/auth';
import { StudioApiError } from '../../../services/studio-api/http';
import {
  registerExternalOutputSource,
  updateComfyManualSettings,
} from '../../../services/studio-api/outputSources';
import { FolderPicker } from '../../FolderPicker';
import { ProviderBrandMark } from '../../ProviderBrandMark';
import { Disclosure, Note, Pill, Spinner, StepFrame, type Tone } from '../ui';

const COMFY_PROBLEMS: readonly string[] = [
  'folder_must_be_absolute',
  'folder_not_found',
  'folder_inside_studio_library',
  'folder_not_comfy',
  'url_invalid',
] satisfies ComfyManualSettingsProblem[];

function isComfyProblem(code: string | null): code is ComfyManualSettingsProblem {
  return code !== null && COMFY_PROBLEMS.includes(code);
}

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

function ChatgptCard({
  controller,
  onManage,
}: {
  controller: StudioOnboardingController;
  onManage: () => void;
}) {
  const { t } = useT();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const auth = controller.chatgptAuth;
  const status = auth.status?.status ?? null;
  const checkFailed = status === null && Boolean(auth.error) && !auth.isLoadingStatus;
  const usage = controller.chatgptUsage;
  const usedUp = usage?.state === 'credits' || usage?.state === 'exhausted';
  const reset = usage ? chatgptResetLabel(usage) : null;
  const signIn = () => void auth.run(() => startSubscriptionAuth('codex'));

  const pill: { tone: Tone; label: string } =
    status === 'logged_in'
      ? usedUp
        ? { tone: 'warn', label: t('onboarding.providers.status.used') }
        : { tone: 'ok', label: t('onboarding.providers.status.in') }
      : status === 'pending'
        ? { tone: 'info', label: t('onboarding.providers.status.wait') }
        : status === 'refresh_failed'
          ? { tone: 'warn', label: t('onboarding.providers.status.exp') }
          : status === null
            ? checkFailed
              ? { tone: 'warn', label: t('onboarding.providers.status.unknown') }
              : { tone: 'neutral', label: t('onboarding.providers.status.checking') }
            : { tone: 'neutral', label: t('onboarding.providers.status.out') };

  const signInButton = (label: string) => (
    <div className="ob-actions">
      <Button type="button" disabled={auth.busy || !online} onClick={signIn}>
        {label}
      </Button>
      {online ? null : <span className="ob-sub">{t('onboarding.providers.noNet')}</span>}
    </div>
  );

  return (
    <section className="ob-card ob-feature" aria-labelledby="ob-chatgpt">
      <div className="ob-row ob-wrap">
        <ProviderBrandMark providerId="chatgpt" size="md" />
        <div className="ob-grow">
          <h3 id="ob-chatgpt" className="ob-title">
            ChatGPT <Pill tone="info">{t('onboarding.providers.rec')}</Pill>
          </h3>
          <div className="ob-sub">{t('onboarding.providers.gptTag')}</div>
        </div>
        <span role="status" className={status === 'logged_in' ? 'ob-result' : undefined}>
          <Pill tone={pill.tone}>{pill.label}</Pill>
        </span>
      </div>

      {status === null ? (
        checkFailed ? (
          <Note tone="bad" role="alert">
            {t('onboarding.providers.statusError')}{' '}
            <Button type="button" variant="link" onClick={() => void auth.loadStatus()}>
              {t('onboarding.providers.retry')}
            </Button>
          </Note>
        ) : (
          <p className="ob-sub">
            <Spinner /> {t('onboarding.providers.checking')}
          </p>
        )
      ) : null}

      {status === 'logged_out' ? signInButton(t('onboarding.providers.signIn')) : null}

      {status === 'refresh_failed' ? (
        <>
          <Note tone="warn">{t('onboarding.providers.expired')}</Note>
          {signInButton(t('onboarding.providers.again'))}
        </>
      ) : null}

      {status === 'pending' ? (
        <div className="ob-pending">
          <p>
            {auth.status?.userCode
              ? t('onboarding.providers.pending')
              : t('onboarding.providers.pendingApprove')}
          </p>
          {auth.status?.userCode ? (
            <div className="ob-actions">
              <b className="ob-code" aria-label={auth.status.userCode.split('').join(' ')}>
                {auth.status.userCode}
              </b>
              <Button type="button" variant="outline" onClick={() => void auth.copyCode()}>
                {auth.copied ? t('onboarding.providers.copied') : t('onboarding.providers.copy')}
              </Button>
            </div>
          ) : null}
          <div className="ob-actions">
            {auth.browserUrl ? (
              <Button asChild>
                <a href={auth.browserUrl} target="_blank" rel="noreferrer">
                  {t('onboarding.providers.open')}
                </a>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              disabled={auth.busy}
              onClick={() => void auth.run(() => cancelSubscriptionAuth('codex'))}
            >
              {t('onboarding.providers.cancel')}
            </Button>
          </div>
          <p className="ob-sub" role="status">
            <Spinner /> {t('onboarding.providers.waiting')}
          </p>
        </div>
      ) : null}

      {status === 'logged_in' ? (
        <>
          <div className="ob-row">
            <p className="ob-grow">
              {auth.status?.accountLabel
                ? t('onboarding.providers.in', { account: auth.status.accountLabel })
                : t('onboarding.providers.inNoAccount')}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={onManage}>
              {t('onboarding.providers.manage')}
            </Button>
          </div>
          {usage?.state === 'window' && usage.windowPercentLeft !== null ? (
            <>
              <div className="ob-meter" aria-hidden="true">
                <i style={{ width: `${Math.round(usage.windowPercentLeft)}%` }} />
              </div>
              <p className="ob-sub">
                {reset
                  ? t('onboarding.providers.usage', {
                      percent: Math.round(usage.windowPercentLeft),
                      time: reset,
                    })
                  : t('onboarding.providers.usageNoReset', {
                      percent: Math.round(usage.windowPercentLeft),
                    })}
              </p>
            </>
          ) : null}
          {usedUp ? (
            <Note tone="warn">
              {t('onboarding.providers.used')}
              {reset ? ` ${t('onboarding.providers.resets', { h: reset })}` : ''}
            </Note>
          ) : null}
        </>
      ) : null}

      {auth.error && status !== null ? (
        <Note tone="bad" role="alert">
          {auth.error}
        </Note>
      ) : null}
      {status === 'logged_in' && controller.settings?.defaultProviderId === 'codex' ? (
        <Note>
          {t('onboarding.providers.codexDefault')}{' '}
          <Button
            type="button"
            variant="link"
            onClick={() => void controller.saveSettings({ defaultProviderId: 'chatgpt' })}
          >
            {t('onboarding.providers.useChatgpt')}
          </Button>
        </Note>
      ) : null}
    </section>
  );
}

function ComfyCard({ controller }: { controller: StudioOnboardingController }) {
  const { t } = useT();
  const { data, isChecking, refresh } = controller.comfy;
  const [manual, setManual] = useState<{ folder: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const installs = data?.comfyInstalls ?? [];
  const install = installs.find((entry) => entry.runningUrl) ?? installs[0] ?? null;
  const server = data?.comfy?.server;
  const runningUrl = install?.runningUrl ?? (server?.state === 'running' ? server.url : null);
  const connected = isComfyConnected(data);
  const found = Boolean(install || runningUrl);
  const outputDir = install?.outputDir ?? null;
  const imported = Boolean(data?.registry.sources.some((source) => source.providerId === 'comfy'));
  const name = install?.label ?? 'ComfyUI';

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await refresh(true);
      return true;
    } catch (cause) {
      const code = cause instanceof StudioApiError ? cause.code : null;
      setError(
        isComfyProblem(code)
          ? t(`settings.comfy.problem.${code}`)
          : cause instanceof Error
            ? cause.message
            : String(cause),
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    void act(() =>
      updateComfyManualSettings({
        ...(install?.root ? { folder: install.root } : {}),
        ...(runningUrl ? { serverUrl: runningUrl } : {}),
      }),
    );

  const saveManual = async () => {
    if (!manual) return;
    const saved = await act(() =>
      updateComfyManualSettings({
        folder: manual.folder.trim() || null,
        serverUrl: manual.url.trim() || null,
      }),
    );
    if (saved) setManual(null);
  };

  return (
    <section className="ob-card" aria-label="ComfyUI">
      <div className="ob-row ob-wrap" role="status" data-found={found || connected || undefined}>
        <ProviderBrandMark providerId="comfy" size="md" />
        <div className="ob-grow">
          <div className="ob-title">
            {connected
              ? 'ComfyUI'
              : found
                ? runningUrl
                  ? t('onboarding.providers.comfy.running', { name })
                  : t('onboarding.providers.comfy.installed', { name })
                : isChecking
                  ? t('onboarding.providers.comfy.checking')
                  : t('onboarding.providers.comfy.none')}
          </div>
          <div className={found || connected ? 'ob-path' : 'ob-sub'}>
            {found || connected
              ? [
                  runningUrl ?? data?.comfy?.manual.serverUrl,
                  outputDir ?? data?.comfy?.manual.folder,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : t('onboarding.providers.comfy.noneHint')}
          </div>
        </div>
        {isChecking ? <Spinner /> : null}
        {connected ? (
          <Pill tone="ok">{t('onboarding.providers.comfy.connected')}</Pill>
        ) : found ? (
          <Button type="button" disabled={busy} onClick={connect}>
            {t('onboarding.providers.comfy.connect')}
          </Button>
        ) : null}
      </div>

      {connected && outputDir ? (
        <label className="ob-check">
          <Checkbox
            checked={imported}
            disabled={imported || busy}
            onCheckedChange={() =>
              void act(() =>
                registerExternalOutputSource({
                  label: name,
                  path: outputDir,
                  providerId: 'comfy',
                }),
              )
            }
          />
          {imported
            ? t('onboarding.providers.comfy.imported')
            : t('onboarding.providers.comfy.import')}
        </label>
      ) : null}

      {!connected ? (
        <div className="ob-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isChecking || busy}
            onClick={() => void refresh(true)}
          >
            {t('onboarding.providers.comfy.check')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={manual !== null}
            onClick={() =>
              setManual((current) =>
                current
                  ? null
                  : {
                      folder: data?.comfy?.manual.folder ?? '',
                      url: data?.comfy?.manual.serverUrl ?? '',
                    },
              )
            }
          >
            {t('onboarding.providers.comfy.manual')}
          </Button>
        </div>
      ) : null}

      {manual && !connected ? (
        <form
          className="ob-manual"
          onSubmit={(event) => {
            event.preventDefault();
            void saveManual();
          }}
        >
          <label htmlFor="ob-comfy-folder">{t('onboarding.providers.comfy.folder')}</label>
          <Input
            id="ob-comfy-folder"
            value={manual.folder}
            onChange={(event) => setManual({ ...manual, folder: event.target.value })}
          />
          <FolderPicker
            purpose="comfy"
            allowTyping={false}
            value={manual.folder}
            onPick={(folder) => setManual({ ...manual, folder })}
          />
          <label htmlFor="ob-comfy-url">{t('onboarding.providers.comfy.url')}</label>
          <Input
            id="ob-comfy-url"
            value={manual.url}
            placeholder="http://127.0.0.1:8188"
            onChange={(event) => setManual({ ...manual, url: event.target.value })}
          />
          <Button
            type="submit"
            size="sm"
            disabled={busy || (!manual.folder.trim() && !manual.url.trim())}
          >
            {t('onboarding.providers.comfy.save')}
          </Button>
        </form>
      ) : null}
      {error ? (
        <Note tone="bad" role="alert">
          {error}
        </Note>
      ) : null}
    </section>
  );
}

export function ProvidersStep({
  controller,
  onOpenSettings,
}: {
  controller: StudioOnboardingController;
  onOpenSettings: () => void;
}) {
  const { t } = useT();
  const isDone = controller.model.steps.providers.state === 'done';
  const [selected, setSelected] = useState<string>();
  const [secrets, setSecrets] = useState<ProviderSecretStatus[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!selected || selected === 'google') return;
    let live = true;
    getProviderSecretStatus()
      .then((next) => {
        if (live) setSecrets(next.secrets);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [selected]);
  const others = [
    { id: 'neon', name: 'Neon AI Gateway', hint: t('settings.providers.how.neon') },
    { id: 'google', name: 'Google', hint: t('onboarding.providers.google') },
    { id: 'fal', name: 'fal', hint: t('onboarding.providers.apiKey') },
    { id: 'openai', name: 'OpenAI', hint: t('onboarding.providers.apiKey') },
    { id: 'replicate', name: 'Replicate', hint: t('onboarding.providers.apiKey') },
    { id: 'grok', name: 'Grok Imagine', hint: t('onboarding.providers.cli') },
    { id: 'antigravity', name: 'Antigravity', hint: t('onboarding.providers.cli') },
    {
      id: 'codex',
      name: t('onboarding.providers.codex'),
      hint: t('onboarding.providers.codexHint'),
    },
  ];

  return (
    <StepFrame
      controller={controller}
      title={t('onboarding.providers.title')}
      lede={t('onboarding.providers.lede')}
      canSkip={!isDone}
      primary={{
        label: t('onboarding.continue'),
        onClick: () => controller.advance('done'),
        disabled: !isDone,
      }}
    >
      <ChatgptCard controller={controller} onManage={onOpenSettings} />
      <h3 className="ob-section">{t('onboarding.providers.local')}</h3>
      <ComfyCard controller={controller} />
      <Disclosure label={t('onboarding.providers.more')}>
        <ul className="ob-providers">
          {others.map((provider) => {
            const ready =
              provider.id !== 'codex' &&
              controller.providers.some(
                (entry) => entry.providerId === provider.id && entry.canExecute,
              );
            const guided = !!providerGuides[provider.id] && (!ready || selected === provider.id);
            const status = secrets?.find((s) => s.providerId === provider.id);
            return (
              <li key={provider.id} className="flex-wrap">
                <ProviderBrandMark providerId={provider.id} size="sm" />
                <div className="ob-grow">
                  <div className="ob-title">{provider.name}</div>
                  <div className="ob-sub">{provider.hint}</div>
                </div>
                {ready ? <Pill tone="ok">{t('onboarding.providers.status.in')}</Pill> : null}
                {guided ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-expanded={selected === provider.id}
                    onClick={() => {
                      setFailed(false);
                      setSecrets(undefined);
                      setSelected(selected === provider.id ? undefined : provider.id);
                    }}
                  >
                    {t('settings.providers.setUp')}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
                    {t('onboarding.providers.inSettings')}
                  </Button>
                )}
                {guided && selected === provider.id && (
                  <div className="min-w-0 basis-full">
                    {provider.id === 'google' ? (
                      <GoogleProviderAuthControls onCredentialsChanged={controller.refresh} />
                    ) : status ? (
                      <ProviderApiKeyControls
                        status={status}
                        onChanged={(next) => {
                          setSecrets(next.secrets);
                          void controller.refresh();
                        }}
                        onChecked={controller.refresh}
                      />
                    ) : failed || secrets ? (
                      <Button type="button" variant="outline" size="sm" onClick={onOpenSettings}>
                        {t('onboarding.providers.inSettings')}
                      </Button>
                    ) : (
                      <Spinner />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Disclosure>
      {isDone ? null : <p className="ob-sub">{t('onboarding.providers.skipNote')}</p>}
    </StepFrame>
  );
}
