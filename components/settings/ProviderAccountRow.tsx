import type { ComponentProps } from 'react';
import { IconExternalLink, IconRefresh } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { GenerationProviderId } from '../../packages/shared/src/generationContracts';
import { getProviderFacts } from '../../packages/shared/src/providerCapabilities';
import {
  subscriptionProviderIdForGeneration,
  type SubscriptionProviderId,
} from '../../packages/shared/src/subscriptionAuth';
import { startSubscriptionAuth } from '../../services/studio-api/auth';
import { useT, type TranslationKey } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { localizedDiagnostics, localizedServerText } from '../../lib/serverText';
import {
  providerReadyLabel,
  providerRuntimeLabel,
  providerSecretLabel,
} from '../../lib/subscriptionAuthUi';
import { ComfyStartButton } from '../ComfyStartButton';
import { ProviderUntestedBadge } from '../ProviderBrandMark';
import { WidgetRow } from '../shell/widgetParts';
import {
  ProviderAccountAuthControls,
  type ProviderAccountProps as ProviderAccount,
  type ProviderCapability,
  type ProviderPreflight,
} from './ProviderAccountAuthControls';
import { DetailFacts } from './RowDetails';
import {
  ComfyOffState,
  ProviderRow,
  type ProviderInUse,
  type ProviderRowState,
} from './ProviderRow';
import { useSubscriptionAuth, type SubscriptionAuth } from './SubscriptionAuthControls';

type Translate = ReturnType<typeof useT>['t'];
/** How each provider connects, in a few words: the line of one that is not set up. */
const HOW_TO_CONNECT: Partial<Record<GenerationProviderId, TranslationKey>> = {
  chatgpt: 'settings.providers.how.chatgpt',
  codex: 'settings.providers.how.codex',
  google: 'settings.providers.how.google',
  grok: 'settings.providers.how.grok',
  antigravity: 'settings.providers.how.antigravity',
  neon: 'settings.providers.how.neon',
  comfy: 'settings.providers.how.comfy',
  replicate: 'settings.providers.how.token',
};
const INSTALL_GUIDES: Partial<Record<GenerationProviderId, string>> = {
  codex: 'https://github.com/openai/codex',
};
/** These run through their own program, so a missing one is not installed yet. */
const usesLocalProgram = (id: GenerationProviderId) => id === 'codex' || id === 'antigravity';

interface ProviderAccountProps extends ProviderAccount {
  /** Set for the provider in use: its model sits in the row. */
  inUse?: ProviderInUse;
  /** Set when it can become the provider in use. */
  onUse?: () => void;
  /** Opens the ready ComfyUI models: ComfyUI runs after one is added. */
  onChooseModels?: () => void;
}

/** One state in one line: what works, what is wrong, or how to connect. */
function providerRowState(
  { provider, preflight, apiKey }: ProviderAccountProps,
  signIn: SubscriptionAuth | undefined,
  t: Translate,
): ProviderRowState {
  const { providerId, status, canExecute } = provider;
  const locked =
    preflight?.neonCatalog?.source === 'branch' &&
    !preflight.neonCatalog.images.some((model) => !model.locked);
  if (locked) return { tone: 'warning', text: t('neon.locked') };
  if (status === 'off') return { tone: 'muted', text: <ComfyOffState /> };
  if (canExecute)
    return {
      tone: status === 'incomplete' ? 'warning' : 'ready',
      text:
        providerId === 'chatgpt' ? t('diag.connected') : providerReadyLabel({ canExecute, status }),
    };
  const session = signIn?.status?.status;
  if (session === 'pending') return { tone: 'busy', text: t('settings.account.status.pending') };
  if (session === 'refresh_failed' || provider.subscriptionAuthState === 'refresh_failed')
    return { tone: 'warning', text: t('settings.account.status.expired') };
  if (status === 'incomplete')
    return { tone: 'warning', text: providerReadyLabel({ canExecute, status }) };
  if (usesLocalProgram(providerId) && preflight?.localRuntimeState === 'missing')
    return {
      tone: 'muted',
      text: t('settings.providers.missing'),
      spoken: t('settings.providers.notConfigured'),
    };
  if (usesLocalProgram(providerId) && preflight?.localRuntimeState === 'invalid')
    return { tone: 'warning', text: t('settings.providers.cli.invalid') };
  // Half way: one of the two values is there.
  if (apiKey?.address && apiKey.configured !== Boolean(apiKey.address.hint))
    return { tone: 'warning', text: t('settings.providers.needsSetup') };
  return {
    tone: 'muted',
    text: t(HOW_TO_CONNECT[providerId] ?? 'settings.providers.how.key'),
    spoken: t('settings.providers.notConfigured'),
  };
}

export function ProviderAccountRow(props: ProviderAccountProps) {
  const signInId = subscriptionProviderIdForGeneration(props.provider.providerId);
  // Google signs in behind its key controls, so its row starts with the key.
  return signInId && signInId !== 'google' ? (
    <SignInProviderRow {...props} signInId={signInId} />
  ) : (
    <AccountRow {...props} />
  );
}

function SignInProviderRow({
  signInId,
  ...props
}: ProviderAccountProps & { signInId: SubscriptionProviderId }) {
  return <AccountRow {...props} signIn={useSubscriptionAuth(signInId)} signInId={signInId} />;
}

/** A built-in provider: the one in use, one to choose, or one to connect with its next step. */
function AccountRow({
  signIn,
  signInId,
  ...props
}: ProviderAccountProps & { signIn?: SubscriptionAuth; signInId?: SubscriptionProviderId }) {
  const { t } = useT();
  const { provider, preflight, inUse, onUse, onRefreshProviders, onChooseModels } = props;
  const { providerId, canExecute, status } = provider;
  const off = status === 'off';
  // The provider in use cannot make images yet: its next step is the main action of the page.
  const lacksStep = Boolean(inUse) && !canExecute && !off;
  const stepVariant = lacksStep ? 'default' : 'secondary';
  const missing = usesLocalProgram(providerId) && preflight?.localRuntimeState === 'missing';
  const installGuide = missing ? INSTALL_GUIDES[providerId] : undefined;
  const chooseModels =
    providerId === 'comfy' && !canExecute && !off && onChooseModels ? (
      <Button type="button" variant={stepVariant} size="sm" onClick={onChooseModels}>
        {t('settings.providers.chooseModels')}
      </Button>
    ) : null;
  const hasKeyForm = providerId === 'google' || Boolean(props.apiKey);
  const checkAgain = onRefreshProviders ? (
    <Button type="button" variant="secondary" size="sm" onClick={() => void onRefreshProviders()}>
      <IconRefresh aria-hidden="true" />
      {t('settings.providers.checkAgain')}
    </Button>
  ) : null;
  const nextStep: ComponentProps<typeof ProviderRow>['action'] = ({ open, reveal }) => {
    if (off) return <ComfyStartButton short />;
    if (canExecute)
      return onUse ? <UseProviderButton providerId={providerId} onUse={onUse} /> : null;
    if (signIn && signInId) {
      if (signIn.status?.status === 'pending') return null;
      const unread = signIn.status === null && !signIn.isLoadingStatus;
      return (
        <Button
          type="button"
          variant={stepVariant}
          size="sm"
          disabled={unread ? signIn.busy : signIn.signInDisabled}
          onClick={() => {
            if (unread) return void signIn.loadStatus();
            reveal();
            void signIn.run(() => startSubscriptionAuth(signInId));
          }}
        >
          {t(unread ? 'settings.account.retryStatus' : 'settings.account.signIn')}
        </Button>
      );
    }
    if (installGuide)
      return (
        <Button variant={stepVariant} size="sm" asChild>
          <a href={installGuide} target="_blank" rel="noopener noreferrer">
            <IconExternalLink aria-hidden="true" />
            {t('settings.providers.howToInstall')}
          </a>
        </Button>
      );
    // The open details have the form; the button would say it twice.
    if (hasKeyForm || (providerId === 'antigravity' && !missing))
      return open ? null : (
        <Button type="button" variant={stepVariant} size="sm" onClick={reveal}>
          {t(
            hasKeyForm && providerId !== 'neon'
              ? 'settings.customProviders.row.addKey'
              : 'settings.providers.setUp',
          )}
        </Button>
      );
    return chooseModels ?? checkAgain;
  };
  return (
    <ProviderRow
      providerId={providerId}
      name={getProviderFacts(providerId)?.shortLabel ?? provider.label}
      // One to connect says how; whether it was tested matters once it can run.
      badge={canExecute ? <ProviderUntestedBadge providerId={providerId} /> : null}
      state={providerRowState(props, signIn, t)}
      action={
        inUse && !lacksStep ? (
          <>
            {off ? <ComfyStartButton short /> : null}
            {inUse.model}
          </>
        ) : (
          nextStep
        )
      }
      notice={inUse?.notice}
      inUse={Boolean(inUse)}
      // A sign-in starts from the row; a key or a program needs its details.
      startOpen={lacksStep && !signIn}
      details={
        <>
          {lacksStep ? null : inUse?.options}
          {canExecute || off || hasKeyForm || providerId === 'chatgpt' ? null : (
            <p className={chooseModels ? 'settings-google-meta' : 'settings-provider-attention'}>
              {providerId === 'grok'
                ? t('settings.providers.grokSetup')
                : chooseModels
                  ? t('settings.providers.comfySetup')
                  : localizedServerText(provider.detailText, provider.detail)}
            </p>
          )}
          <ProviderAccountAuthControls
            {...props}
            signIn={signIn}
            signInId={signInId}
            signInOutside={!canExecute}
          />
          {/* Its model waits for the connection, which comes first. */}
          {lacksStep ? (
            <>
              {inUse?.model}
              {inUse?.options}
            </>
          ) : null}
          {canExecute || (inUse && !hasKeyForm) ? (
            <ProviderConnection provider={provider} preflight={preflight} keyShown={hasKeyForm} />
          ) : null}
          {off && onUse ? (
            <div>
              <Button type="button" variant="secondary" size="sm" onClick={onUse}>
                {t('settings.providers.useNamed', { provider: providerBrandChipLabel(providerId) })}
              </Button>
            </div>
          ) : null}
          {installGuide ||
          chooseModels ||
          (inUse && !canExecute && !off && !signIn && !hasKeyForm) ? (
            <div>{checkAgain}</div>
          ) : null}
        </>
      }
    />
  );
}

/** Makes a ready provider the one in use. It saves with the other settings. */
export function UseProviderButton({
  providerId,
  onUse,
}: {
  providerId: GenerationProviderId;
  onUse: () => void;
}) {
  const { t } = useT();
  const label = t('settings.providers.useNamed', { provider: providerBrandChipLabel(providerId) });
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label={label}
      data-tooltip={label}
      onClick={onUse}
    >
      {t('settings.providers.use')}
    </Button>
  );
}

/** How a working provider connects: its key or program, and what its check said. */
function ProviderConnection({
  provider,
  preflight,
  keyShown,
}: {
  provider: ProviderCapability;
  preflight: ProviderPreflight | undefined;
  /** The key already has its own line above. */
  keyShown: boolean;
}) {
  const { t } = useT();
  const { providerId, canExecute, detail, detailText } = provider;
  const lines = [
    providerId === 'comfy'
      ? canExecute && t('settings.providers.comfyReady')
      : providerId === 'grok' || usesLocalProgram(providerId)
        ? providerRuntimeLabel(preflight?.localRuntimeState)
        : null,
    keyShown || subscriptionProviderIdForGeneration(providerId) || providerId === 'comfy'
      ? null
      : providerSecretLabel(preflight?.secretState, preflight?.secretSource),
    // One that cannot generate says why above, with its fix.
    canExecute && localizedServerText(detailText, detail),
    ...localizedDiagnostics(preflight, detail),
  ].filter((line): line is string => Boolean(line));
  if (lines.length === 0) return null;
  return (
    <DetailFacts>
      <WidgetRow label={t('settings.providers.connection')} className="grid gap-1">
        {lines.map((line) => (
          <span key={line} className="[overflow-wrap:anywhere]">
            {line}
          </span>
        ))}
      </WidgetRow>
    </DetailFacts>
  );
}
