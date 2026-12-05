import { useState } from 'react';
import { useT } from '../../../lib/i18n';
import { VIDEO_GENERATORS } from '../domain/video/generators';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { MotionIntensity, PromptResult, UploadedMedia } from '../types';
import { ensureBase64Data } from '../utils/imageUtils';
import { Button } from './ui/Button';
import { VideoShotsTimeline } from './VideoShotsTimeline';

interface VideoPromptTabProps {
  result: PromptResult;
  sessionId?: string | null;
  media?: UploadedMedia | null;
  onToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

function slug(text: string) {
  return (
    text
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase()
      .slice(0, 48) || 'video'
  );
}

function extension(media: UploadedMedia) {
  const kind = media.mimeType.split('/')[1]?.split(';')[0]?.replace('jpeg', 'jpg');
  return kind && /^[a-z0-9]+$/.test(kind) ? kind : 'png';
}

/** The three intensities of the video prompt, the shot timeline and its three actions. */
export function VideoPromptTab({ result, sessionId, media, onToast }: VideoPromptTabProps) {
  const { t } = useT();
  const set = result.contentVideo;
  const [active, setActive] = useState<MotionIntensity>('medium');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<'save' | 'download' | null>(null);

  if (!set)
    return (
      <p className="p-6 text-sm text-app-muted">
        {result.legacyVideoText ? t('promptWizard.video.legacy') : t('promptWizard.video.noVideo')}
      </p>
    );

  const take = set.intensities[active];
  const generator = VIDEO_GENERATORS.find((item) => item.id === set.generatorId);
  const compatible = set.compatibleGeneratorIds
    .filter((id) => id !== set.generatorId)
    .map((id) => VIDEO_GENERATORS.find((item) => item.id === id)?.label ?? id);

  const copy = async () => {
    await navigator.clipboard.writeText(take.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const save = async () => {
    if (!sessionId || busy) return;
    setBusy('save');
    try {
      await useWorkspaceStore.getState().saveToPromptArchive(
        {
          sessionId,
          kind: 'video',
          title: `${result.title} · ${t(`promptWizard.video.intensity.${active}`)}`,
          text: take.text,
          format: result.origin?.format,
          source: { resultId: result.id, intensity: active, generatorId: set.generatorId },
        },
        ['video'],
      );
      onToast?.(t('promptWizard.video.saved'), 'success');
    } catch {
      onToast?.(t('promptWizard.video.saveFailed'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    if (!media || busy) {
      if (!media) onToast?.(t('promptWizard.video.noImage'), 'error');
      return;
    }
    setBusy('download');
    try {
      const [{ default: JSZip }, base64] = await Promise.all([
        import('jszip'),
        ensureBase64Data(media),
      ]);
      const name = slug(result.title);
      const zip = new JSZip();
      zip.file(`${name}.${extension(media)}`, base64, { base64: true });
      zip.file(`${name}.txt`, `${take.text}\n`);
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${name}-${active}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      onToast?.(t('promptWizard.video.downloadFailed'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4 p-6">
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-app-muted">
        <div className="flex gap-1">
          <dt>{t('promptWizard.video.generator')}:</dt>
          <dd className="font-semibold text-app-text">{generator?.label ?? set.generatorId}</dd>
        </div>
        <div>{t(`promptWizard.video.family.${set.family}`)}</div>
        {set.durationSeconds !== undefined && (
          <div>{t('promptWizard.video.duration', { seconds: set.durationSeconds })}</div>
        )}
        {set.cameraTags && <div>{t('promptWizard.video.cameraTags')}</div>}
        {compatible.length > 0 && (
          <div>{t('promptWizard.video.compatible', { names: compatible.join(', ') })}</div>
        )}
      </dl>
      <VideoShotsTimeline set={set} active={active} onSelect={setActive} />
      {take.anchor && (
        <p className="text-xs text-app-muted">
          <span className="font-semibold">{t('promptWizard.video.anchor')}:</span> {take.anchor}
        </p>
      )}
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-app-text">{take.text}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => void copy()}>
          {copied ? t('promptWizard.video.copied') : t('promptWizard.video.copy')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!sessionId || busy !== null}
          isLoading={busy === 'save'}
          onClick={() => void save()}
        >
          {t('promptWizard.video.save')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy !== null}
          isLoading={busy === 'download'}
          onClick={() => void download()}
        >
          {t('promptWizard.video.download')}
        </Button>
      </div>
    </div>
  );
}
