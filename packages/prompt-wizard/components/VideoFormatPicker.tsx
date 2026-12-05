import { useId, useState } from 'react';
import { useT } from '../../../lib/i18n';
import type { WizardMessageKey as MessageKey } from '../i18n';
import { TargetFamily } from '../prompting/dsl/types';
import {
  MAX_VIDEO_DURATION_SECONDS,
  VIDEO_FAMILIES,
  isVideoGeneratorId,
  resolveVideoTarget,
  videoGeneratorsOfFamily,
} from '../domain/video/generators';
import type { VideoFamily, VideoTargetSettings } from '../types';

const FAMILY_LABELS: Record<VideoFamily, MessageKey> = {
  [TargetFamily.VIDEO_PROSE]: 'promptWizard.report.video.family.prose',
  [TargetFamily.VIDEO_SHOTLIST]: 'promptWizard.report.video.family.shotlist',
  [TargetFamily.VIDEO_MOTION_LINE]: 'promptWizard.report.video.family.motionLine',
};

/**
 * Video format picker. The generator fixes the family (no second selector). Duration is a separate value
 * that never goes into the prompt text. Camera tags exist only for MiniMax-H3.
 */
export function VideoFormatPicker({
  value,
  onChange,
}: {
  value?: VideoTargetSettings;
  onChange: (next: VideoTargetSettings) => void;
}) {
  const { t } = useT();
  const id = useId();
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const target = resolveVideoTarget(value);
  const { generator } = target;
  const steps = generator.durationSeconds?.steps;
  const minDuration = generator.durationSeconds?.min ?? 1;
  const maxDuration = generator.durationSeconds?.max ?? MAX_VIDEO_DURATION_SECONDS;
  const update = (patch: Partial<VideoTargetSettings>) =>
    onChange({
      generatorId: generator.id,
      ...(target.durationSeconds === undefined ? {} : { durationSeconds: target.durationSeconds }),
      ...(generator.cameraTags ? { cameraTags: target.cameraTags } : {}),
      ...patch,
    });

  return (
    <fieldset className="space-y-3 rounded-lg border border-app-line p-3">
      <legend className="px-1 text-xs font-semibold text-app-text">
        {t('promptWizard.report.video.title')}
      </legend>

      <div className="space-y-1">
        <label htmlFor={`${id}-generator`} className="wizard-field-label">
          {t('promptWizard.report.video.generator')}
        </label>
        <select
          id={`${id}-generator`}
          className="studio-field w-full"
          value={generator.id}
          onChange={(event) => {
            const next = event.target.value;
            if (!isVideoGeneratorId(next)) return;
            // A new generator keeps no duration or tags from the old one: its limits differ.
            onChange({ generatorId: next });
          }}
        >
          {VIDEO_FAMILIES.map((family) => (
            <optgroup key={family} label={t(FAMILY_LABELS[family])}>
              {videoGeneratorsOfFamily(family).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <p className="text-xs text-app-muted">
          {t('promptWizard.report.video.familyLine', {
            family: t(FAMILY_LABELS[generator.family]),
          })}
          {generator.guidance === 'recommendation' &&
            ` ${t('promptWizard.report.video.recommendation')}`}
        </p>
      </div>

      <div className="space-y-1">
        <label htmlFor={`${id}-duration`} className="wizard-field-label">
          {t('promptWizard.report.video.duration')}
        </label>
        {steps ? (
          <select
            id={`${id}-duration`}
            className="studio-field w-full"
            value={target.durationSeconds ?? ''}
            onChange={(event) =>
              update({
                durationSeconds: event.target.value ? Number(event.target.value) : undefined,
              })
            }
          >
            <option value="">{t('promptWizard.report.video.durationAny')}</option>
            {steps.map((seconds) => (
              <option key={seconds} value={seconds}>
                {t('promptWizard.report.video.seconds', { count: seconds })}
              </option>
            ))}
          </select>
        ) : (
          <input
            id={`${id}-duration`}
            type="number"
            inputMode="numeric"
            className="studio-field w-full"
            min={minDuration}
            max={maxDuration}
            step={1}
            placeholder={t('promptWizard.report.video.durationAny')}
            value={durationDraft ?? target.durationSeconds ?? ''}
            // The typed text stays as is until blur: a half-typed or out-of-range number is kept
            // and then clamped, not dropped.
            onChange={(event) => setDurationDraft(event.target.value)}
            onBlur={() => {
              if (durationDraft === null) return;
              setDurationDraft(null);
              const seconds = Number(durationDraft);
              update({
                durationSeconds:
                  durationDraft.trim() && Number.isFinite(seconds)
                    ? Math.min(maxDuration, Math.max(minDuration, Math.round(seconds)))
                    : undefined,
              });
            }}
          />
        )}
        <p className="text-xs text-app-muted">
          {t('promptWizard.report.video.durationHint', { min: minDuration, max: maxDuration })}
        </p>
      </div>

      {generator.cameraTags && (
        <label className="flex items-start gap-2 text-sm text-app-text">
          <input
            type="checkbox"
            className="mt-1"
            checked={target.cameraTags}
            onChange={(event) => update({ cameraTags: event.target.checked })}
          />
          <span>
            {t('promptWizard.report.video.cameraTags')}
            <span className="block text-xs text-app-muted">
              {t('promptWizard.report.video.cameraTagsHint')}
            </span>
          </span>
        </label>
      )}
    </fieldset>
  );
}
