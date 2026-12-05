import { useState } from 'react';
import { useT } from '../../../lib/i18n';
import { offerStyleDraft } from '../../../lib/styleDraftHandoff';
import { createStyleDraft } from '../domain/analysis/styleDraft';
import { cozyGeneration } from '../services/cozyGeneration';
import type { Session } from '../types';
import { ensureBase64Data } from '../utils/imageUtils';
import { IconPalette } from './Icons';
import { Button } from './ui/Button';

/** The standalone page has no Styles view: Styles opens in a Cozy tab. */
function isStandalonePage() {
  return window.location.pathname.endsWith('/prompt-wizard.html');
}

/**
 * Turns the analysis into a Cozy style draft and opens Cozy's style editor with it. The
 * analyzed image goes to Cozy's Library first (same bytes, same path, no cost) and becomes the
 * style's reference and card image. Nothing is saved until the user saves in the editor.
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
      if (media?.mimeType.startsWith('image/')) {
        const base64 = await ensureBase64Data(media);
        image = await cozyGeneration.importReference({
          name: media.name || 'prompt-wizard-reference',
          dataUrl: `data:${media.mimeType};base64,${base64}`,
        });
      }
      const standalone = isStandalonePage();
      offerStyleDraft(
        {
          draft: result.draft,
          pendingFields: result.missingVisualDna,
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
    <div className="space-y-2">
      <Button
        variant="secondary"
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
        {t('promptWizard.report.style.hint', { count: result.missingVisualDna.length })}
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
