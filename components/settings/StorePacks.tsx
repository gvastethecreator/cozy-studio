import { useId, useRef, useState, type ReactNode } from 'react';
import {
  IconArrowLeft as ArrowLeft,
  IconArrowUpRight as Outside,
  IconCircleCheckFilled as Check,
  IconGiftFilled as Gift,
  IconPackageFilled as Pack,
  IconShoppingBag as Bag,
  IconTicket as Ticket,
  IconX as X,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ProgressBar } from '@/components/ui/progress-bar';
import { TaskDialog, useTaskDialog } from '@/components/ui/task-dialog';
import { refreshPackStore, useStorePacks, type PackStore } from '../../hooks/usePackStore';
import { formatBytes, formatDate, formatPercent, t, useT } from '../../lib/i18n';
import { storeErrorText, storeFailureText } from '../../lib/storeCopy';
import { compareExtensionVersions } from '../../packages/shared/src/extensions';
import type {
  StoreCodePreview,
  StoreDevice,
  StoreGiftOffer,
  StorePack,
} from '../../packages/shared/src/store';
import {
  answerStoreGift,
  cancelStoreConnect,
  cancelStoreInstall,
  connectStore,
  getStoreAccount,
  installStorePack,
  listStoreDevices,
  previewStoreCode,
  redeemStoreCode,
  removeStoreDevice,
  signOutOfStore,
  storePictureUrl,
} from '../../services/studio-api/store';
import { ConfirmationModal } from '../ConfirmationModal';
import { SettingsListRow, SettingsProblem } from './SettingsLayout';

const dayText = (value: number) =>
  formatDate(value, { day: 'numeric', month: 'long', year: 'numeric' });

/** The store's own name of a pack, or its short code while the store does not send one. */
const offerTitle = (offer: { title: string | null; code: string }) =>
  offer.title ?? t('store.pack.code', { code: offer.code });

/** The way out to the store. A plain address: it says nothing about the person. */
export function StoreLink({
  href,
  children,
  variant = 'ghost',
}: {
  href: string;
  children: ReactNode;
  variant?: 'ghost' | 'secondary' | 'default';
}) {
  return (
    <Button variant={variant} size="sm" asChild>
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        <Outside aria-hidden="true" className="opacity-70" />
      </a>
    </Button>
  );
}

function PackPicture({ picture, gift = false }: { picture: string | null; gift?: boolean }) {
  const Fallback = gift ? Gift : Pack;
  return (
    <span className="settings-pack-thumb" data-shape="card">
      {picture ? (
        <img src={storePictureUrl(picture)} alt="" loading="lazy" />
      ) : (
        <Fallback width={18} height={18} aria-hidden="true" />
      )}
    </span>
  );
}

/** Starts the sign-in, or shows how far it is. The browser does the rest. */
export function StoreConnectRow({
  store,
  expired = false,
  showLink,
}: {
  store: PackStore;
  /** The store no longer knows this Studio: the same row, with that reason. */
  expired?: boolean;
  showLink: boolean;
}) {
  const { t, language } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { connecting, connectError } = store;

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refreshPackStore();
    } catch (reason) {
      setError(storeFailureText(reason));
    } finally {
      setBusy(false);
    }
  };
  const signIn = () => {
    // Opened by the click itself, so the browser does not block it while the server prepares.
    const page = window.open('', '_blank');
    void act(async () => {
      try {
        const { url } = await connectStore(language);
        if (page) {
          page.opener = null;
          page.location.href = url;
        }
      } catch (reason) {
        page?.close();
        throw reason;
      }
    });
  };
  const problem =
    error ??
    (connectError && connectError !== 'cancelled'
      ? t(connectError === 'denied' ? 'store.connect.refused' : 'store.connect.failed', {
          reason: storeErrorText(connectError),
        })
      : null);

  return (
    <div className="grid gap-(--space-2)" role="group" aria-label={t('store.name')}>
      {problem ? <SettingsProblem>{problem}</SettingsProblem> : null}
      <ul className="settings-list">
        {connecting ? (
          <SettingsListRow
            mark={<Bag width={18} height={18} aria-hidden="true" />}
            name={t('store.connect.waiting')}
            detail={
              <span role="status">
                {t('store.connect.check')}{' '}
                <b className="font-mono font-semibold text-[color:var(--wb-ink)]">
                  {connecting.visual}
                </b>
                {'. '}
                {t('store.connect.continues')}
              </span>
            }
            action={
              <>
                <StoreLink href={connecting.url} variant="secondary">
                  {t('store.connect.again')}
                </StoreLink>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void act(cancelStoreConnect)}
                >
                  {t('confirm.cancel')}
                </Button>
              </>
            }
          />
        ) : (
          <SettingsListRow
            mark={<Bag width={18} height={18} aria-hidden="true" />}
            name={t(expired ? 'store.expired.title' : 'store.door.title')}
            detail={t(expired ? 'store.expired.detail' : 'store.door.detail')}
            action={
              <>
                <Button
                  type="button"
                  variant={expired ? 'default' : 'secondary'}
                  size="sm"
                  disabled={busy}
                  onClick={signIn}
                >
                  {t(expired ? 'store.signInAgain' : 'store.signIn')}
                </Button>
                {showLink ? <StoreLink href={store.url}>{t('store.open')}</StoreLink> : null}
              </>
            }
          />
        )}
      </ul>
    </div>
  );
}

/** The end of Discover for a person who already signed in. */
export function StoreDoorRow({ href }: { href: string }) {
  const { t } = useT();
  return (
    <ul className="settings-list">
      <SettingsListRow
        mark={<Bag width={18} height={18} aria-hidden="true" />}
        name={t('store.door.title')}
        action={<StoreLink href={href}>{t('store.open')}</StoreLink>}
      />
    </ul>
  );
}

const isCurrent = ({ installedVersion, version }: StorePack) =>
  installedVersion !== null && compareExtensionVersions(version, installedVersion) <= 0;

function packDetail(pack: StorePack) {
  if (pack.install) {
    const { phase, received, total } = pack.install;
    if (phase === 'waiting') return t('store.pack.waiting');
    if (phase === 'installing') return t('store.pack.installing');
    return t('store.pack.downloading', {
      received: formatBytes(received),
      total: formatBytes(total),
    });
  }
  if (pack.error) return storeErrorText(pack.error);
  if (isCurrent(pack))
    return t('store.pack.version', { version: pack.installedVersion ?? pack.version });
  if (pack.partial > 0) return t('store.pack.stopped');
  if (pack.installedVersion) return t('store.pack.newVersion', { version: pack.version });
  return t('store.pack.added', { date: dayText(pack.granted) });
}

function StorePackRow({
  pack,
  connected,
  main,
  onInstall,
  onCancel,
}: {
  pack: StorePack;
  connected: boolean;
  /** The one install that the list asks for; the others stay quiet. */
  main: boolean;
  onInstall: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const { install, installedVersion, bytes, partial } = pack;
  const current = isCurrent(pack);
  const done = bytes ? Math.floor((partial / bytes) * 100) : 0;
  const label = partial
    ? 'store.pack.continue'
    : installedVersion
      ? 'settings.packs.update'
      : 'extensions.available.install';
  return (
    <SettingsListRow
      data-store-pack={pack.code}
      mark={<PackPicture picture={pack.picture} />}
      name={pack.title}
      detail={
        <span
          role={pack.error && !install ? 'alert' : undefined}
          className={pack.error && !install ? 'text-[color:var(--wb-danger)]' : undefined}
        >
          {packDetail(pack)}
        </span>
      }
      action={
        install ? (
          <>
            {install.phase === 'waiting' ? null : (
              <ProgressBar
                className="w-28"
                label={t('store.pack.progress', { name: pack.title })}
                value={
                  install.phase === 'downloading' && install.total
                    ? (install.received / install.total) * 100
                    : null
                }
              />
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('store.pack.stop', { name: pack.title })}
              data-tooltip={t('store.pack.stopHint')}
              disabled={install.phase === 'installing'}
              onClick={onCancel}
            >
              <X aria-hidden="true" />
            </Button>
          </>
        ) : current ? (
          <span className="flex items-center gap-1.5 text-[color:var(--wb-muted)]">
            <Check width={15} height={15} aria-hidden="true" />
            {t('settings.packs.installed')}
          </span>
        ) : (
          <>
            {bytes ? (
              <span className="font-mono text-[color:var(--wb-muted)]">
                {partial ? formatPercent(done) : formatBytes(bytes)}
              </span>
            ) : null}
            <Button
              type="button"
              variant={main ? 'default' : 'secondary'}
              size="sm"
              disabled={!connected}
              data-tooltip={connected ? undefined : t('store.pack.needsConnection')}
              aria-label={`${t(label)}: ${pack.title}`}
              onClick={onInstall}
            >
              {t(label)}
            </Button>
          </>
        )
      }
    />
  );
}

/** A pack somebody sent. The sender's name is what they typed, so it reads as a quote. */
function StoreGiftRow({
  offer,
  busy,
  onAnswer,
}: {
  offer: StoreGiftOffer;
  busy: boolean;
  onAnswer: (answer: 'accept' | 'refuse') => void;
}) {
  const { t } = useT();
  return (
    <SettingsListRow
      data-store-gift=""
      mark={<PackPicture picture={offer.picture} gift />}
      name={offerTitle(offer)}
      detail={t('store.gift.from', { sender: offer.sender, date: dayText(offer.until) })}
      action={
        <>
          <Button type="button" size="sm" disabled={busy} onClick={() => onAnswer('accept')}>
            {t('store.gift.accept')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => onAnswer('refuse')}
          >
            {t('store.gift.refuse')}
          </Button>
        </>
      }
    />
  );
}

/** Says what a code gives, and to whom, before it is used. */
function RedeemDialog({ onClosed, onRedeemed }: { onClosed: () => void; onRedeemed: () => void }) {
  const { t } = useT();
  const dialog = useTaskDialog(onClosed);
  const fieldId = useId();
  const errorId = useId();
  const [code, setCode] = useState('');
  /** What the store said about one exact code. Only that code can be used. */
  const [preview, setPreview] = useState<{ code: string; offer: StoreCodePreview } | null>(null);
  /** Grows with every change of the field, so an answer about an older text is thrown away. */
  const asked = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = code.trim().length >= 4;

  const submit = async () => {
    if (!ready || busy) return;
    const typed = code.trim();
    const mine = asked.current;
    setBusy(true);
    setError(null);
    try {
      if (preview?.code === typed) {
        await redeemStoreCode(preview.code);
        onRedeemed();
        dialog.close();
        return;
      }
      const offer = await previewStoreCode(typed);
      if (mine === asked.current) setPreview({ code: typed, offer });
    } catch (reason) {
      if (mine !== asked.current) return;
      setPreview(null);
      const text = storeFailureText(reason);
      setError(text === storeErrorText('missing') ? t('store.redeem.wrong') : text);
    } finally {
      if (mine === asked.current) setBusy(false);
    }
  };

  return (
    <TaskDialog
      dialog={dialog}
      title={t('store.redeem.title')}
      hint={t('store.redeem.hint')}
      busy={busy}
      onSubmit={() => void submit()}
      action={{
        label: t(preview ? 'store.redeem.add' : 'store.redeem.check'),
        disabled: !ready || busy,
      }}
    >
      <div className="grid gap-(--space-3)">
        <label htmlFor={fieldId} className="sr-only">
          {t('store.redeem.field')}
        </label>
        <Input
          id={fieldId}
          autoFocus
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={80}
          placeholder={t('store.redeem.example')}
          className="font-mono"
          value={code}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            // The code that is being added cannot change on the way.
            if (busy && preview) return;
            asked.current += 1;
            setCode(event.target.value);
            setPreview(null);
            setError(null);
            setBusy(false);
          }}
        />
        {error ? (
          <p id={errorId} role="alert" className="text-xs text-[color:var(--wb-danger)]">
            {error}
          </p>
        ) : null}
        {preview ? (
          <ul className="settings-list" role="status">
            <SettingsListRow
              mark={<PackPicture picture={preview.offer.picture} gift />}
              name={offerTitle(preview.offer)}
              detail={
                <>
                  {t('store.redeem.goesTo', { account: preview.offer.account })}
                  <br />
                  {t('store.redeem.until', { date: dayText(preview.offer.until) })}
                </>
              }
            />
          </ul>
        ) : null}
      </div>
    </TaskDialog>
  );
}

/** The Studios of this account, and the ways out. */
function StoreAccountSection({ onSignedOut }: { onSignedOut: (told: boolean) => void }) {
  const { t } = useT();
  const [email, setEmail] = useState('');
  const [devices, setDevices] = useState<StoreDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'here' | 'everywhere' | null>(null);

  const load = async () => {
    setError(null);
    try {
      const [account, list] = await Promise.all([getStoreAccount(), listStoreDevices()]);
      setEmail(account.email);
      setDevices(list);
    } catch (reason) {
      setError(storeFailureText(reason));
    }
  };
  const remove = async (id: string) => {
    setBusy(true);
    try {
      await removeStoreDevice(id);
      await load();
    } catch (reason) {
      setError(storeFailureText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details
      className="settings-disclosure"
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <summary>{t('store.account.title')}</summary>
      <div className="grid gap-(--space-3) pt-(--space-2)">
        {error ? <SettingsProblem onRetry={() => void load()}>{error}</SettingsProblem> : null}
        {email && !error ? <p className="settings-note wrap-anywhere">{email}</p> : null}
        {!devices && !error ? <p className="settings-note">{t('store.account.loading')}</p> : null}
        {devices ? (
          <ul className="settings-list" aria-label={t('store.account.title')}>
            {devices.map((device) => (
              <SettingsListRow
                key={device.id}
                name={t(device.current ? 'store.account.this' : 'store.account.other')}
                detail={t('store.account.since', { date: dayText(device.created) })}
                action={
                  device.current ? null : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void remove(device.id)}
                    >
                      {t('extensions.action.remove')}
                    </Button>
                  )
                }
              />
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-(--space-2)">
          <Button type="button" variant="secondary" size="sm" onClick={() => setAsking('here')}>
            {t('store.signOut')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setAsking('everywhere')}>
            {t('store.signOutAll')}
          </Button>
        </div>
      </div>
      <ConfirmationModal
        isOpen={asking !== null}
        tone="accent"
        title={t(asking === 'everywhere' ? 'store.signOutAll' : 'store.signOut')}
        description={t(
          asking === 'everywhere' ? 'store.signOut.allDetail' : 'store.signOut.detail',
        )}
        confirmLabel={t('store.signOut')}
        confirmStatus={busy ? 'pending' : undefined}
        onClose={() => setAsking(null)}
        onConfirm={async () => {
          setBusy(true);
          try {
            const { told } = await signOutOfStore(asking === 'everywhere');
            onSignedOut(told);
          } catch (reason) {
            setError(storeFailureText(reason));
          } finally {
            setBusy(false);
            setAsking(null);
          }
        }}
      />
    </details>
  );
}

/** What the person owns in the store, ready to install. Installed packs never need this page. */
export function StorePacksSection({
  store,
  showLink,
  onBack,
  onInstalled,
  onSignedOut,
}: {
  store: PackStore;
  showLink: boolean;
  onBack: () => void;
  onInstalled: () => void;
  onSignedOut: (told: boolean) => void;
}) {
  const { t } = useT();
  const { packs, gifts, stale, error, loading, refresh, show } = useStorePacks(onInstalled);
  const [actionError, setActionError] = useState<string | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  const [refusing, setRefusing] = useState<StoreGiftOffer | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  const expired = store.account === 'expired';
  const connected = store.account === 'connected' && !stale;

  const next =
    gifts.length === 0
      ? packs?.find((pack) => !pack.installedVersion && pack.error !== 'occupied')
      : undefined;

  const act = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (reason) {
      setActionError(storeFailureText(reason));
    }
  };
  const answer = async (offer: StoreGiftOffer, choice: 'accept' | 'refuse') => {
    setAnswering(offer.id);
    await act(() => answerStoreGift(offer.id, choice));
    await refresh();
    setAnswering(null);
  };

  return (
    <section className="grid gap-(--space-3)" aria-label={t('store.mine')}>
      <div className="flex flex-wrap items-center gap-(--space-2)">
        <Button variant="secondary" size="sm" type="button" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {t('settings.packs.back')}
        </Button>
        <span className="ml-auto flex flex-wrap items-center gap-(--space-2)">
          <StoreLink href={`${store.url}/collection`}>{t('store.collection')}</StoreLink>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!connected}
            data-tooltip={connected ? undefined : t('store.pack.needsConnection')}
            onClick={() => setRedeeming(true)}
          >
            <Ticket aria-hidden="true" />
            {t('store.redeem.title')}
          </Button>
        </span>
      </div>

      {expired ? <StoreConnectRow store={store} expired showLink={false} /> : null}
      {stale && !expired ? (
        <SettingsProblem onRetry={() => void refresh()} busy={loading}>
          {t('store.stale', { reason: storeErrorText(stale) })}
        </SettingsProblem>
      ) : null}
      {error ? (
        <SettingsProblem onRetry={() => void refresh()} busy={loading}>
          {error}
        </SettingsProblem>
      ) : null}
      {actionError ? <SettingsProblem>{actionError}</SettingsProblem> : null}

      {gifts.length > 0 ? (
        <section className="grid" aria-label={t('store.gift.waiting')}>
          <h4 className="flex items-center gap-(--space-2) text-xs font-semibold">
            <Gift width={14} height={14} aria-hidden="true" />
            {t('store.gift.waiting')}
          </h4>
          <ul className="settings-list">
            {gifts.map((offer) => (
              <StoreGiftRow
                key={offer.id}
                offer={offer}
                busy={answering !== null}
                onAnswer={(choice) =>
                  choice === 'refuse' ? setRefusing(offer) : void answer(offer, 'accept')
                }
              />
            ))}
          </ul>
        </section>
      ) : null}

      {packs === null && !error ? (
        <p role="status" className="settings-note">
          {t('store.loading')}
        </p>
      ) : null}
      {packs?.length === 0 && !stale ? (
        <div role="status" className="grid justify-items-start gap-(--space-2)">
          <p className="settings-note">{t('store.empty')}</p>
          {showLink ? (
            <StoreLink href={store.url} variant="secondary">
              {t('store.open')}
            </StoreLink>
          ) : null}
        </div>
      ) : null}
      {packs?.length ? (
        <ul className="settings-list">
          {packs.map((pack) => (
            <StorePackRow
              key={pack.grant}
              pack={pack}
              connected={connected}
              main={connected && pack === next}
              onInstall={() =>
                void act(async () => show((await installStorePack(pack.grant)).packs))
              }
              onCancel={() => void act(() => cancelStoreInstall(pack.grant))}
            />
          ))}
        </ul>
      ) : null}

      <StoreAccountSection onSignedOut={onSignedOut} />

      <ConfirmationModal
        isOpen={refusing !== null}
        title={t('store.gift.refuseTitle')}
        description={t('store.gift.refuseDetail')}
        confirmLabel={t('store.gift.refuse')}
        onClose={() => setRefusing(null)}
        onConfirm={() => {
          const offer = refusing;
          setRefusing(null);
          if (offer) void answer(offer, 'refuse');
        }}
      />
      {redeeming ? (
        <RedeemDialog onClosed={() => setRedeeming(false)} onRedeemed={() => void refresh()} />
      ) : null}
    </section>
  );
}
