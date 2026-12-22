import { useState } from 'react';
import { IconCheck as Check, IconShieldCheckFilled as Shield } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useT, type TranslationKey } from '../../lib/i18n';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import { enableReviewedExtension, refreshCodeExtensions } from '../../lib/codeExtensionState';
import { WidgetNotice, WidgetRow, WidgetRows } from '../shell/widgetParts';
import { ActiveExtensionKey, type ExtensionKeyState } from './ExtensionProviderKeys';
import { PERMISSION_KEYS } from './permissionKeys';

// The consent of a code extension (ADR 0016 → Trust and signing): who publishes it, what it runs,
// every permission in words and the sandbox warning, which stays in view above the buttons.

const ACCESS_KEYS: Record<string, TranslationKey> = {
  read: 'settings.agents.access.read',
  organize: 'settings.agents.access.organize',
  write: 'settings.agents.access.write',
};

function accessLabel(access: string, t: ReturnType<typeof useT>['t']) {
  return ACCESS_KEYS[access] ? t(ACCESS_KEYS[access]) : access;
}

/** The most any of the tools may do; an access Studio does not know counts as the most. */
function highestAccess(tools: CodeExtensionListItem['tools']) {
  const order = ['read', 'organize', 'write'];
  const rank = (access: string) => (order.includes(access) ? order.indexOf(access) : order.length);
  return tools.reduce((top, tool) => (rank(tool.access) > rank(top) ? tool.access : top), 'read');
}

export function extensionOrigin(
  extension: Pick<CodeExtensionListItem, 'origin' | 'official' | 'sourceLabel'>,
  t: ReturnType<typeof useT>['t'],
) {
  if (extension.official) return t('extensions.origin.official');
  return [
    extension.origin === 'dev'
      ? t('extensions.origin.devFolder', { folder: extension.sourceLabel })
      : t('extensions.origin.installed'),
    t('extensions.origin.notOfficial'),
  ].join(' · ');
}

/** One sentence for each permission. */
export function PermissionList({
  permissions,
  added = [],
}: {
  permissions: CodeExtensionListItem['permissions'];
  /** Permissions the user has not approved yet. */
  added?: CodeExtensionListItem['permissions'];
}) {
  const { t } = useT();
  if (!permissions.length)
    return <p className="text-[color:var(--wb-muted)]">{t('extensions.trust.noPermissions')}</p>;
  return (
    <ul className="grid gap-1.5">
      {permissions.map((permission) => (
        <li
          key={permission}
          data-extension-permission={permission}
          className="flex items-start gap-2 text-[color:var(--wb-ink)]"
        >
          <Check
            width={14}
            height={14}
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-[color:var(--wb-muted)]"
          />
          <span className="min-w-0">{t(PERMISSION_KEYS[permission])}</span>
          {added.includes(permission) ? (
            <Badge className="shrink-0">{t('extensions.trust.newPermission')}</Badge>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** The manifest's own names behind the words, on demand. */
function TechnicalNames({
  extension,
  showTools,
}: {
  extension: CodeExtensionListItem;
  showTools: boolean;
}) {
  const { t } = useT();
  const tools = showTools ? extension.tools : [];
  if (!tools.length && !extension.permissions.length) return null;
  return (
    <details className="studio-disclosure -my-1 min-w-0 text-[color:var(--wb-muted)]">
      <summary className="w-fit">{t('extensions.trust.technicalNames')}</summary>
      <dl className="grid gap-1 pb-1 text-[11px] [overflow-wrap:anywhere]">
        {extension.permissions.length ? (
          <>
            <dt>{t('extensions.row.permissions')}</dt>
            <dd className="mb-2">
              <code className="text-[color:var(--wb-ink)]">{extension.permissions.join(', ')}</code>
            </dd>
          </>
        ) : null}
        {tools.length ? <dt>{t('extensions.trust.tools')}</dt> : null}
        {tools.map((tool) => (
          <dd key={tool.name} className="flex justify-between gap-3">
            <code className="text-[color:var(--wb-ink)]">{tool.name}</code>
            <span className="shrink-0">{accessLabel(tool.access, t)}</span>
          </dd>
        ))}
      </dl>
    </details>
  );
}

export function ProviderDestinations({
  review,
  keys,
}: {
  review: Extract<NonNullable<CodeExtensionListItem['providerReview']>, { status: 'review' }>;
  keys?: ExtensionKeyState;
}) {
  const { t } = useT();
  return (
    <section className="grid min-w-0 gap-(--space-2) text-xs text-[color:var(--wb-ink)]">
      <h3 className="font-semibold">
        {t(keys ? 'extensions.provider.approved' : 'extensions.provider.destinations')}
      </h3>
      {review.providers.map(({ descriptor, credentials }) => (
        <div
          key={descriptor.id}
          className="grid min-w-0 gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-(--space-3) [overflow-wrap:anywhere]"
        >
          <p>
            <strong>{descriptor.label}</strong>{' '}
            <code className="text-[color:var(--wb-muted)]">{descriptor.id}</code>
          </p>
          {credentials.map(({ slot, hosts, pathPrefixes, methods, inject }) => (
            <div
              key={slot}
              className="grid gap-1.5 border-t border-[color:var(--wb-line)] pt-(--space-2)"
            >
              <p>
                {t('extensions.provider.slot')} <code className="font-semibold">{slot}</code>
              </p>
              <ul className="grid gap-1">
                {hosts.map((host) => (
                  <li key={host}>
                    <code>
                      {methods.join(' · ')} https://{host}
                    </code>
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-(--space-3) gap-y-1">
                <dt className="text-[color:var(--wb-muted)]">{t('extensions.provider.paths')}</dt>
                <dd>
                  {pathPrefixes.map((path) => (
                    <code className="block" key={path}>
                      {path}
                    </code>
                  ))}
                </dd>
                <dt className="text-[color:var(--wb-muted)]">{t('extensions.provider.header')}</dt>
                <dd>
                  <code>
                    {inject.header}
                    {inject.header === 'Authorization' ? ' · Bearer' : ''}
                  </code>
                </dd>
              </dl>
              {keys && (
                <ActiveExtensionKey
                  state={keys}
                  providerId={descriptor.id}
                  slot={slot}
                  approvalId={review.approvalId}
                />
              )}
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

export function ExtensionTrustDialog({
  extension,
  onClose,
  onEnabled,
  onStale,
}: {
  extension: CodeExtensionListItem;
  onClose: () => void;
  onEnabled: () => void;
  onStale: () => void;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const review = extension.providerReview;
  const canEnable =
    !review ||
    (extension.official &&
      review.status === 'review' &&
      Boolean(review.approvalId) &&
      (extension.state === 'disabled' || extension.state === 'needs_approval'));
  const title = t(review ? 'extensions.provider.review' : 'extensions.trust.title', {
    name: extension.title,
  });
  const confirm = async () => {
    if (!canEnable || busy) return;
    setBusy(true);
    setError(null);
    try {
      await enableReviewedExtension(
        extension,
        undefined,
        review?.status === 'review' ? review.approvalId : undefined,
      );
      onEnabled();
    } catch (reason) {
      if (review) onStale();
      else {
        setError(reason instanceof Error ? reason.message : String(reason));
        // The extension may have changed since this review opened: the next one shows it as it is.
        void refreshCodeExtensions();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-label={title}
        className={`max-h-[90svh] w-full ${review ? 'max-w-2xl sm:max-w-2xl' : 'max-w-lg'} grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0`}
        data-extension-trust-dialog={extension.id}
      >
        <div className="flex items-center gap-3 border-b border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-6 py-5">
          <span className="grid size-11 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-warning-text/10 text-[color:var(--wb-warning)]">
            <Shield width={20} height={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-sm font-semibold text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
              {title}
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs leading-relaxed text-[color:var(--wb-muted)]">
              {t(
                review
                  ? canEnable
                    ? 'extensions.provider.consent'
                    : 'extensions.provider.unavailable'
                  : 'extensions.trust.lead',
              )}
            </DialogDescription>
          </div>
        </div>
        <div className="grid min-h-0 content-start gap-(--space-4) overflow-y-auto px-6 py-5 text-xs leading-relaxed">
          {review?.status === 'review' && <ProviderDestinations review={review} />}
          <WidgetRows>
            <WidgetRow label={t('extensions.row.extension')} className="[overflow-wrap:anywhere]">
              <code>{extension.id}</code>
            </WidgetRow>
            <WidgetRow label={t('extensions.trust.publisher')} className="[overflow-wrap:anywhere]">
              {extension.publisher}
            </WidgetRow>
            <WidgetRow label={t('extensions.trust.version')}>{extension.version}</WidgetRow>
            <WidgetRow label={t('extensions.trust.source')} className="[overflow-wrap:anywhere]">
              {extensionOrigin(extension, t)}
            </WidgetRow>
            {review ? null : (
              <>
                <WidgetRow label={t('extensions.trust.runtime')}>
                  {extension.hasServer
                    ? t('extensions.trust.runtimeYes')
                    : extension.ui
                      ? t('extensions.trust.runtimeNo')
                      : t('extensions.trust.runtimeFiles')}
                </WidgetRow>
                <WidgetRow label={t('extensions.trust.tools')}>
                  {extension.tools.length
                    ? [
                        t('extensions.trust.toolCount', { count: extension.tools.length }),
                        accessLabel(highestAccess(extension.tools), t),
                      ].join(' · ')
                    : t('extensions.trust.noTools')}
                </WidgetRow>
              </>
            )}
          </WidgetRows>
          <section className="grid gap-(--space-2)">
            <h3 className="font-semibold text-[color:var(--wb-ink)]">
              {t(review ? 'extensions.row.permissions' : 'extensions.trust.permissions')}
            </h3>
            <PermissionList
              permissions={extension.permissions}
              added={extension.state === 'needs_approval' ? extension.newPermissions : []}
            />
            <TechnicalNames extension={extension} showTools={!review} />
          </section>
        </div>
        {/* The warning and the result sit outside the scroll, next to the choice they are about. */}
        <div className="grid gap-(--space-3) border-t border-[color:var(--wb-line)] px-6 py-4 text-xs leading-relaxed">
          {canEnable && <WidgetNotice tone="warning">{t('extensions.trust.warning')}</WidgetNotice>}
          {error ? (
            <WidgetNotice tone="danger" alert>
              {error}
            </WidgetNotice>
          ) : null}
          <div className="flex justify-end gap-(--space-2)">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              {t(canEnable ? 'extensions.trust.cancel' : 'extensions.provider.close')}
            </Button>
            {canEnable && (
              <Button type="button" size="sm" disabled={busy} onClick={() => void confirm()}>
                {t('extensions.trust.enable')}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
