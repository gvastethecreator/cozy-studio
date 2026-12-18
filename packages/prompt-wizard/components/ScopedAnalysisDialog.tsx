import { useId, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getLanguage, t as translate, useT } from '../../../lib/i18n';
import {
  AnalysisContractError,
  type AnalysisImageMimeType,
  type ScopedAnalysisResult,
} from '../domain/analysis/contracts';
import {
  analysisExchangeFiles,
  analysisExchangeInstructions,
  createAnalysisExchange,
  createExchangeZip,
  imageDigest,
  importScopedExchangeReport,
  type ManualAnalysisExchange,
} from '../domain/analysis/exchange';
import { analysisContractErrorText } from '../i18n/labels';
import { buildVisualAnalysisRequest } from '../services/ai/analysisRequest';
import type { ScopedAnalysisRun } from '../services/ai/scopedAnalysisRun';
import type { UploadedMedia } from '../types';
import { useModalDialog } from '../hooks/useModalDialog';
import { ensureBase64Data } from '../utils/imageUtils';
import { Button } from './ui/Button';

const MAX_ANSWER_BYTES = 2 * 1024 * 1024;
const CLIPBOARD_WAIT_MS = 3_000;

const SCOPE_TITLE = {
  element: 'promptWizard.scoped.title.element',
  transferable_style: 'promptWizard.scoped.title.style',
  comparison: 'promptWizard.scoped.title.comparison',
} as const;

/**
 * Manual exchange for a bounded analysis: a package for any agent, and the pasted answer checked
 * against it. It is transient (no `session.manualAnalysis`), so it never replaces a full report's
 * package. It mounts in its own root, so it outlives the page that asked (the style editor opens
 * over Styles while the Wizard is gone).
 */
export function askManualScopedAnswer(
  run: ScopedAnalysisRun & { media: UploadedMedia; providerId: 'manual' },
): Promise<ScopedAnalysisResult> {
  return new Promise<ScopedAnalysisResult>((resolve, reject) => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    let settled = false;
    const abort = () => settle(null);
    const close = () => {
      run.signal?.removeEventListener('abort', abort);
      root.unmount();
      host.remove();
    };
    function settle(result: ScopedAnalysisResult | null) {
      if (settled) return;
      settled = true;
      close();
      if (result === null) reject(new DOMException('Analysis cancelled.', 'AbortError'));
      else resolve(result);
    }
    if (run.signal?.aborted) {
      close();
      reject(new DOMException('Analysis cancelled.', 'AbortError'));
      return;
    }
    run.signal?.addEventListener('abort', abort, { once: true });
    root.render(
      <ScopedAnalysisDialog
        run={run}
        onResult={(result) => settle(result)}
        onCancel={() => settle(null)}
      />,
    );
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function ScopedAnalysisDialog({
  run,
  onResult,
  onCancel,
}: {
  run: ScopedAnalysisRun & { media: UploadedMedia };
  onResult: (result: ScopedAnalysisResult) => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const titleId = useId();
  const dialogRef = useModalDialog<HTMLDialogElement>(true, onCancel);
  const fileRef = useRef<HTMLInputElement>(null);
  const [exchange, setExchange] = useState<ManualAnalysisExchange | null>(null);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  const guard = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setNotice({
        error: true,
        text:
          error instanceof AnalysisContractError
            ? analysisContractErrorText(error, t)
            : error instanceof Error
              ? error.message
              : t('promptWizard.exchange.error.generic'),
      });
    } finally {
      setBusy(false);
    }
  };

  /** The package for this scope. Built once; the same one takes the answer. */
  const prepare = async () => {
    const base64 = await ensureBase64Data(run.media);
    // A comparison sends the result first and the reference second.
    const { referenceMedia, ...input } = run.input;
    const referenceBase64 = referenceMedia ? await ensureBase64Data(referenceMedia) : undefined;
    const request = buildVisualAnalysisRequest({
      ...input,
      scope: run.scope,
      language: getLanguage(),
      providerId: 'manual',
      image: { mimeType: run.media.mimeType as AnalysisImageMimeType, base64 },
      ...(referenceMedia && referenceBase64
        ? {
            referenceImage: {
              mimeType: referenceMedia.mimeType as AnalysisImageMimeType,
              base64: referenceBase64,
            },
          }
        : {}),
    });
    const prepared =
      exchange ??
      (await createAnalysisExchange(run.session.id, request, {
        providerId: 'manual',
      }));
    setExchange(prepared);
    return { prepared, base64, referenceBase64 };
  };
  const downloadPackage = () =>
    guard(async () => {
      const { prepared, base64, referenceBase64 } = await prepare();
      const files = await analysisExchangeFiles(prepared, base64, translate, referenceBase64);
      download(createExchangeZip(files), `prompt-wizard-${prepared.requestId}.zip`);
      setNotice({ text: t('promptWizard.exchange.prepared') });
    });
  const copyInstructions = () =>
    guard(async () => {
      const { prepared } = await prepare();
      // Without page focus the browser may never settle the write: stop waiting and say so.
      const copied = await Promise.race([
        navigator.clipboard.writeText(analysisExchangeInstructions(prepared, translate)).then(
          () => true,
          () => false,
        ),
        new Promise<boolean>((resolve) => setTimeout(resolve, CLIPBOARD_WAIT_MS, false)),
      ]);
      setNotice({
        text: t(copied ? 'promptWizard.exchange.copied' : 'promptWizard.exchange.copyFailed'),
        error: !copied,
      });
    });
  const importAnswer = (text: string) =>
    guard(async () => {
      if (!exchange) throw new Error(t('promptWizard.exchange.error.noPackage'));
      if (new TextEncoder().encode(text).byteLength > MAX_ANSWER_BYTES)
        throw new Error(t('promptWizard.exchange.error.tooBig'));
      const digest = await imageDigest(await ensureBase64Data(run.media));
      onResult(importScopedExchangeReport(text, exchange, digest));
    });

  return (
    <div className="fixed inset-0 z-[400] grid place-items-center p-4">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('promptWizard.scoped.cancel')}
        onClick={onCancel}
        className="fixed inset-0 cursor-default studio-scrim"
      />
      <dialog
        open
        ref={dialogRef}
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="studio-dialog relative z-10 m-0 w-full max-w-lg space-y-4 p-6"
      >
        <div className="space-y-1">
          <h2 id={titleId} className="wizard-section-title">
            {t(SCOPE_TITLE[run.scope as keyof typeof SCOPE_TITLE])}
          </h2>
          <p className="text-xs leading-relaxed text-app-muted">{t('promptWizard.scoped.intro')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void downloadPackage()}
          >
            {t('promptWizard.exchange.prepare')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void copyInstructions()}>
            {t('promptWizard.exchange.copy')}
          </Button>
        </div>
        <div className={`space-y-2 ${exchange ? '' : 'opacity-60'}`}>
          <textarea
            aria-label={t('promptWizard.exchange.paste.label')}
            placeholder={t('promptWizard.exchange.paste.placeholder')}
            value={pasted}
            rows={5}
            disabled={!exchange}
            spellCheck={false}
            onChange={(event) => setPasted(event.target.value)}
            className="studio-field w-full font-mono text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy || !exchange || !pasted.trim()}
              onClick={() => void importAnswer(pasted)}
            >
              {t('promptWizard.exchange.paste.import')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !exchange}
              onClick={() => fileRef.current?.click()}
            >
              {t('promptWizard.exchange.upload')}
            </Button>
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label={t('promptWizard.exchange.upload.aria')}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            if (file.size > MAX_ANSWER_BYTES) {
              setNotice({ error: true, text: t('promptWizard.exchange.error.tooBig') });
              return;
            }
            try {
              await importAnswer(await file.text());
            } catch {
              setNotice({ error: true, text: t('promptWizard.exchange.error.generic') });
            }
          }}
        />
        {notice && (
          <p
            role={notice.error ? 'alert' : 'status'}
            className={`text-xs ${notice.error ? 'text-app-danger' : 'text-app-muted'}`}
          >
            {notice.text}
          </p>
        )}
        <div className="flex justify-end">
          <Button variant="ghost" data-autofocus onClick={onCancel}>
            {t('promptWizard.scoped.cancel')}
          </Button>
        </div>
      </dialog>
    </div>
  );
}
