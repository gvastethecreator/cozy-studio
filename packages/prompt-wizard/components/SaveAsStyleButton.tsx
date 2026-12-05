import { useState } from 'react';
import { useT } from '../../../lib/i18n';
import { offerStyleDraft } from '../../../lib/styleDraftHandoff';
import { createStyleDraft } from '../domain/analysis/styleDraft';
import { runScopedAnalysis } from '../services/ai/scopedAnalysisRun';
import { cozyGeneration } from '../services/cozyGeneration';
import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { Session } from '../types';
import type { UserStyleVisualDnaKey } from '../../shared/src/userStyles';
import type { TransferableStyleField } from '../services/ai/analysisRequest';
import { IconPalette } from './Icons';
import { Button } from './ui/Button';

/** The standalone page has no Styles view: Styles opens in a Cozy tab. */
function isStandalonePage() {
  return window.location.pathname.endsWith('/prompt-wizard.html');
}

/**
 * Turns the analysis into a Cozy style draft and opens Cozy's style editor with it, in
 * the header of the technical sheet. The analyzed image goes to Cozy's Library first (same bytes,
 * same path, no cost) and becomes the style's reference and card image. The agent's eight fields
 * arrive marked as suggested; a missing one can be asked for alone. Nothing is saved until the
 * user saves in the editor, and a button there goes back to the Wizard.
 */
export function SaveAsStyleButton({ session }: { session: Session }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const result = createStyleDraft({
    sessionName: session.name,
    transferableStyle: session.visualAnalysis?.transferableStyle,
    detectedTags: session.detectedTags,
  });

  if (!result) {
    return (
      <p className="text-sm text-app-muted" role="note">
        {t('promptWizard.report.style.oldReport')}
      </p>
    );
  }

  const open = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const media = session.media;
      let image: string | undefined;
      if (media?.mimeType.startsWith('image/')) image = await cozyGeneration.importReference(media);
      const standalone = isStandalonePage();
      // These are functions of this page: they cannot cross to another tab.
      const sameDocument = standalone
        ? {}
        : {
            requestFields: async (fields: UserStyleVisualDnaKey[]) => {
              const answer = await runScopedAnalysis({
                session,
                scope: 'transferable_style',
                input: { styleFields: fields as TransferableStyleField[] },
              });
              if (answer.scope !== 'transferable_style') throw new Error('scope_mismatch');
              const texts: Partial<Record<UserStyleVisualDnaKey, string>> = {};
              for (const key of fields) {
                const text = answer.transferableStyle[key];
                if (typeof text === 'string' && text.trim()) texts[key] = text.trim();
              }
              // The session keeps what was asked for, so the next draft starts complete.
              await useWorkspaceStore.getState().updateSessionById(session.id, (current) => ({
                ...current,
                visualAnalysis: current.visualAnalysis?.transferableStyle
                  ? {
                      ...current.visualAnalysis,
                      transferableStyle: { ...current.visualAnalysis.transferableStyle, ...texts },
                    }
                  : current.visualAnalysis,
              }));
              return texts;
            },
            returnTo: (() => {
              const place = readWizardNavigation();
              return {
                label: t('promptWizard.report.style.back'),
                run: () => {
                  navigateWizard(place);
                  window.location.hash = 'prompt-wizard';
                },
              };
            })(),
          };
      offerStyleDraft(
        {
          draft: result.draft,
          pendingFields: result.missingVisualDna,
          suggestedFields: result.suggestedFields,
          ...sameDocument,
          source: {
            kind: 'prompt_wizard',
            note: 'Saved from a Prompt Wizard analysis.',
            data: { sessionId: session.id, sessionName: session.name },
          },
          assets: image ? { referenceImage: image, previewImage: image } : {},
        },
        { crossDocument: standalone },
      );
      if (standalone) window.open('/#styles', '_blank', 'noopener');
      else window.location.hash = 'styles';
      setStatus({ text: t('promptWizard.report.style.opened') });
    } catch {
      setStatus({ text: t('promptWizard.report.style.failed'), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1 sm:max-w-xs">
      <Button
        variant="secondary"
        size="sm"
        className="w-full"
        onClick={() => void open()}
        disabled={busy}
        isLoading={busy}
        loadingText={t('promptWizard.report.style.preparing')}
        icon={<IconPalette className="size-4" />}
      >
        {t('promptWizard.report.style.save')}
      </Button>
      <p className="text-xs leading-relaxed text-app-muted">
        {result.missingVisualDna.length > 0
          ? t('promptWizard.report.style.hint', { count: result.missingVisualDna.length })
          : t('promptWizard.report.style.hintAll')}
      </p>
      {status && (
        <p
          role={status.error ? 'alert' : 'status'}
          className={`text-xs ${status.error ? 'text-app-danger' : 'text-app-muted'}`}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}
