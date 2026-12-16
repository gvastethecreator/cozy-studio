import { formatPercent, useT } from '../../../lib/i18n';
import { MOTION_INTENSITIES, type MotionIntensity, type VideoPromptSet } from '../types';

interface VideoShotsTimelineProps {
  set: VideoPromptSet;
  active: MotionIntensity;
  onSelect: (intensity: MotionIntensity) => void;
}

const MIN_BAR = 6;
const MAX_BAR = 44;

/**
 * The shots of the three intensities, one lane each. The height of a bar is the energy of its
 * action and camera. There is no seconds axis: the prompt never carries time.
 */
export function VideoShotsTimeline({ set, active, onSelect }: VideoShotsTimelineProps) {
  const { t } = useT();
  return (
    <section aria-label={t('promptWizard.video.timeline')} className="space-y-2">
      <p className="text-xs text-app-muted">{t('promptWizard.video.timelineHelp')}</p>
      <div className="space-y-1.5">
        {MOTION_INTENSITIES.map((intensity) => {
          const shots = set.intensities[intensity].shots;
          const selected = intensity === active;
          return (
            <div key={intensity} className="flex min-w-0 items-end gap-3">
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(intensity)}
                className={`min-h-9 w-20 shrink-0 rounded-lg border px-2 text-left text-xs font-semibold ${selected ? 'border-app-accent text-app-accent' : 'border-app-line text-app-muted hover:text-app-text'}`}
              >
                {t(`promptWizard.video.intensity.${intensity}`)}
              </button>
              <ol
                className="flex h-12 min-w-0 flex-1 items-end gap-1 border-b border-app-line"
                aria-label={t(`promptWizard.video.intensity.${intensity}`)}
              >
                {shots.map((shot, index) => {
                  const energy = Math.min(1, Math.max(0, shot.energy));
                  const label = `${t('promptWizard.video.shot', { number: index + 1 })} · ${t('promptWizard.video.energy', { value: formatPercent(energy * 100) })}`;
                  return (
                    <li
                      key={shot.id}
                      className="min-w-0 max-w-12 flex-1"
                      title={`${label}\n${shot.action}\n${shot.camera}`}
                    >
                      <div
                        role="img"
                        aria-label={`${label}. ${shot.action}. ${shot.camera}`}
                        className={`w-full rounded-t ${selected ? 'bg-app-accent' : 'bg-app-muted/50'}`}
                        style={{ height: MIN_BAR + energy * (MAX_BAR - MIN_BAR) }}
                      />
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
    </section>
  );
}
