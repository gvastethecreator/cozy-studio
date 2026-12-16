import React, { useRef, useState } from 'react';
import { useCurrentSession } from '../store/currentSession';
import { useSettingsStore } from '../store/settingsStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { MediaType, type PromptFormat, type PromptStyle } from '../types';
import type { AnalysisImageMimeType } from '../domain/analysis/contracts';
import {
  createAnalysisExchange,
  analysisExchangeFiles,
  analysisExchangeInstructions,
  createExchangeZip,
  imageDigest,
  importAnalysisExchangeReport,
  isImportableExchange,
} from '../domain/analysis/exchange';
import { buildVisualAnalysisRequest, getExpectedPromptCount } from '../services/ai/analysisRequest';
import { useSessionProviderId } from '../store';
import { useUIStore } from '../store/uiStore';
import { AnalysisContractError } from '../domain/analysis/contracts';
import { analysisContractErrorText } from '../i18n/labels';
import { getLanguage, useT } from '../../../lib/i18n';
import { analysisProviderName } from '../store/providerName';
import { useProviderCapabilities } from './AnalysisClientsSettings';
import { applyAnalysisResult } from '../domain/analysis/applyResult';
import { ensureBase64Data } from '../utils/imageUtils';
import { Button } from './ui/Button';

/** How long Copy waits for the clipboard before it says the copy failed. */
const CLIPBOARD_WAIT_MS = 3_000;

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

export function AnalysisExchangePanel() {
  const { t } = useT();
  const currentSession = useCurrentSession();
  const globalSettings = useSettingsStore((state) => state.globalSettings);
  const addToast = useUIStore((state) => state.addToast);
  const capabilities = useProviderCapabilities();
  const providerId = useSessionProviderId(currentSession?.id);
  const [busy, setBusy] = useState(false);
  const [pasted, setPasted] = useState('');
  const busyRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!currentSession?.media || currentSession.media.type !== MediaType.IMAGE) return null;
  const snapshot = currentSession;
  const exchange = snapshot.manualAnalysis;
  // A package prepared with the v1 report contract can no longer be imported (3·0); v2 still can.
  const outdated = exchange?.status === 'prepared' && !isImportableExchange(exchange);
  const waiting = exchange?.status === 'prepared' && !outdated;
  const run = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      addToast(
        error instanceof AnalysisContractError
          ? analysisContractErrorText(error, t)
          : error instanceof Error
            ? error.message
            : t('promptWizard.exchange.error.generic'),
        'error',
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  /** Builds the package and saves it on the session. Returns it, so Copy can use it at once. */
  const prepare = async (downloadFiles: boolean) => {
    const state = snapshot.inspectorState;
    if (!state || !snapshot.media) throw new Error(t('promptWizard.exchange.error.setup'));
    const base64 = await ensureBase64Data(snapshot.media);
    const expectedPromptCount = getExpectedPromptCount({
      count: state.promptCount,
      selectedVariants: state.selectedVariants,
      generateGeneralPrompts: state.generateGeneralPrompts,
    });
    const options = {
      providerId,
      language: getLanguage(),
      image: { mimeType: snapshot.media.mimeType as AnalysisImageMimeType, base64 },
      aspectRatio: snapshot.media.aspectRatio,
      preset: state.preset,
      customInstructions: state.customInstructions,
      count: state.promptCount,
      formats: state.formats as PromptFormat[],
      styles: state.styles as PromptStyle[],
      detailLevel: state.detailLevel,
      enableHighFidelity: globalSettings.enableHighFidelity,
      selectedVariants: state.selectedVariants,
      generateTechnicalReport: state.generateTechnicalReport,
      generateGeneralPrompts: state.generateGeneralPrompts,
      video: state.video,
    };
    const request = buildVisualAnalysisRequest(options);
    const prepared = await createAnalysisExchange(snapshot.id, request, {
      providerId,
      preset: state.preset,
      formats: options.formats,
      styles: options.styles,
      detailLevel: state.detailLevel,
      selectedVariants: state.selectedVariants,
      generateTechnicalReport: state.generateTechnicalReport,
      generateGeneralPrompts: state.generateGeneralPrompts,
      expectedPromptCount,
      ...(state.video ? { video: state.video } : {}),
    });
    const files = await analysisExchangeFiles(prepared, base64, t);
    await useWorkspaceStore.getState().updateSessionById(snapshot.id, (session) => {
      if (
        session.media?.data !== snapshot.media?.data ||
        session.media?.previewUrl !== snapshot.media?.previewUrl
      )
        throw new Error(t('promptWizard.exchange.error.imageChanged'));
      return { ...session, manualAnalysis: prepared, updatedAt: Date.now() };
    });
    if (downloadFiles) {
      download(createExchangeZip(files), `prompt-wizard-${prepared.requestId}.zip`);
      addToast(t('promptWizard.exchange.prepared'), 'success');
    }
    return prepared;
  };
  /** Instructions can be copied without downloading the package first. */
  const copyInstructions = async () => {
    const prepared = waiting && exchange ? exchange : await prepare(false);
    // Without page focus the browser may never settle the write; the package is saved anyway,
    // so the panel stops waiting after a moment and says what to do.
    const copied = await Promise.race([
      navigator.clipboard.writeText(analysisExchangeInstructions(prepared, t)).then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => setTimeout(resolve, CLIPBOARD_WAIT_MS, false)),
    ]);
    addToast(
      t(copied ? 'promptWizard.exchange.copied' : 'promptWizard.exchange.copyFailed'),
      copied ? 'success' : 'error',
    );
  };
  const importReport = async (text: string) => {
    if (!exchange || !snapshot.media) throw new Error(t('promptWizard.exchange.error.noPackage'));
    if (new TextEncoder().encode(text).byteLength > 2 * 1024 * 1024)
      throw new Error(t('promptWizard.exchange.error.tooBig'));
    const digest = await imageDigest(await ensureBase64Data(snapshot.media));
    const result = importAnalysisExchangeReport(text, exchange, digest);
    await useWorkspaceStore.getState().updateSessionById(exchange.sessionId, (session) => {
      if (
        session.manualAnalysis?.requestId !== exchange.requestId ||
        session.manualAnalysis.status !== 'prepared' ||
        session.media?.data !== snapshot.media?.data ||
        session.media?.previewUrl !== snapshot.media?.previewUrl
      ) {
        throw new Error(t('promptWizard.exchange.error.requestChanged'));
      }
      return {
        ...applyAnalysisResult(session, result),
        manualAnalysis: { ...exchange, status: 'imported', importedAt: Date.now() },
      };
    });
    setPasted('');
    // The report is the page now, so Options fold away.
    useUIStore.getState().setIsInspectorOpen(false);
    addToast(t('promptWizard.exchange.importedToast'), 'success');
  };
  return (
    <section
      aria-label={t('promptWizard.exchange.title')}
      className="space-y-4 rounded-xl border border-app-line bg-app-surface p-4"
    >
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-app-text">{t('promptWizard.exchange.title')}</h3>
        <p className="text-xs leading-relaxed text-app-muted">{t('promptWizard.exchange.intro')}</p>
      </div>
      {outdated && (
        <div role="alert" className="studio-list-row space-y-1 px-3 py-2 text-xs">
          <p className="font-semibold text-app-text">{t('promptWizard.exchange.old.title')}</p>
          <p className="leading-relaxed text-app-muted">{t('promptWizard.exchange.old.body')}</p>
        </div>
      )}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-app-text">
          {t('promptWizard.exchange.step1.title')}
        </h4>
        <p className="text-xs leading-relaxed text-app-muted">
          {t('promptWizard.exchange.step1.body')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={waiting ? 'ghost' : 'secondary'}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await prepare(true);
              })
            }
          >
            {exchange
              ? t('promptWizard.exchange.prepareAgain')
              : t('promptWizard.exchange.prepare')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(copyInstructions)}
          >
            {t('promptWizard.exchange.copy')}
          </Button>
        </div>
      </div>
      <div className={`space-y-4 ${waiting ? '' : 'opacity-60'}`} aria-disabled={!waiting}>
        {!waiting && (
          <p className="text-xs leading-relaxed text-app-muted">
            {t('promptWizard.flow.exchange.locked')}
          </p>
        )}
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-app-text">
            {t('promptWizard.exchange.step2.title')}
          </h4>
          <p className="text-xs leading-relaxed text-app-muted">
            {t('promptWizard.exchange.step2.body')}
          </p>
          <textarea
            aria-label={t('promptWizard.exchange.paste.label')}
            placeholder={t('promptWizard.exchange.paste.placeholder')}
            value={pasted}
            rows={4}
            disabled={!waiting}
            spellCheck={false}
            onChange={(event) => setPasted(event.target.value)}
            className="studio-field w-full font-mono text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy || !waiting || !pasted.trim()}
              onClick={() => void run(() => importReport(pasted))}
            >
              {t('promptWizard.exchange.paste.import')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy || !waiting}
              onClick={() => fileRef.current?.click()}
            >
              {t('promptWizard.exchange.upload')}
            </Button>
          </div>
        </div>
        <div className="space-y-1">
          <h4 className="text-xs font-semibold text-app-text">
            {t('promptWizard.exchange.step3.title')}
          </h4>
          <p className="text-xs leading-relaxed text-app-muted">
            {t('promptWizard.exchange.step3.body')}
          </p>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label={t('promptWizard.exchange.upload.aria')}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          void run(async () => {
            if (file.size > 2 * 1024 * 1024)
              throw new Error(t('promptWizard.exchange.error.tooBig'));
            await importReport(await file.text());
          });
        }}
      />
      {exchange && !outdated && (
        <p role="status" className="text-xs leading-relaxed text-app-muted">
          {exchange.status === 'prepared'
            ? `${t('promptWizard.exchange.waiting', {
                agent: analysisProviderName(exchange.providerId, capabilities),
              })} ${t('promptWizard.exchange.waitingHint')}`
            : t('promptWizard.exchange.imported')}
        </p>
      )}
    </section>
  );
}
