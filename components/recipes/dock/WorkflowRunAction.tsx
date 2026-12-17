// The one main button of a workflow and the line under it. The button names the next step and its
// cost; while work runs it shows the progress and stops the run.
import React, { useContext } from 'react';
import {
  IconPhotoFilled as ImageIcon,
  IconPlayerStopFilled as StopIcon,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { requestStudioOpen } from '../../../hooks/useStudioOpenRequest';
import { useT } from '../../../lib/i18n';
import { openStudioSettings } from '../../../lib/studioSettingsDomains';
import { CozyLoader as Loader } from '../../CozyMascot';
import { RecipePrimaryAction } from '../RecipeWorkbenchContext';
import { RecipeWorkbenchContext } from '../recipeWorkbenchContextState';
import type { useWorkflowRun } from './useWorkflowRun';

const FIX_LABELS = {
  signIn: 'settings.account.signIn',
  addKey: 'settings.customProviders.row.addKey',
  setUp: 'settings.providers.setUp',
} as const;

/** What stops the run, with the fix beside it. */
export interface RunNeed {
  text: string;
  detail?: string;
  /** Studio is already working on it; there is nothing to fix. */
  busy?: boolean;
  fix?: { label: string; onClick: () => void };
}

type RunLine = {
  tone: 'is-ready' | 'is-busy' | 'is-warning' | 'is-failed' | 'is-off';
  text: string;
  detail?: string;
  fix?: RunNeed['fix'];
};

export function WorkflowRunAction({
  label,
  icon,
  cost,
  costHint,
  need,
  state,
  onRun,
}: {
  label: string;
  icon: React.ReactNode;
  /** Images this press asks for. */
  cost: number;
  costHint: string;
  need: RunNeed | null;
  state: ReturnType<typeof useWorkflowRun>;
  /** Runs the workflow; after a failure it asks only for the images that are missing. */
  onRun: (count: number) => void;
}) {
  const { t } = useT();
  const { generateBlock, generateBlockFix } = useContext(RecipeWorkbenchContext);
  const { run, running, busyElsewhere, canStop, stop } = state;
  // Only what failed for certain: an image that needs review may already be paid.
  const missing = run?.phase === 'failed' ? Math.min(cost, run.failed) : cost;
  const review = run?.review
    ? {
        text: t('dock.run.toReview', { count: run.review }),
        fix: {
          label: t('dock.run.openReview'),
          onClick: () => void requestStudioOpen({ kind: 'review' }),
        },
      }
    : null;
  const failedBatchId = run?.batchId;
  const action = generateBlockFix?.action;
  // The provider comes first: without it nothing else can be tried.
  const blocked: RunNeed | null = generateBlock
    ? {
        text: generateBlockFix?.short ?? generateBlock,
        detail: generateBlock,
        fix: action
          ? {
              label: t(FIX_LABELS[action]),
              onClick: () => openStudioSettings('providers', 'modelSettings'),
            }
          : undefined,
      }
    : need;
  const disabled = !running && (busyElsewhere || Boolean(blocked));
  const execute = () => (running ? void stop() : onRun(missing));

  const line: RunLine = running
    ? {
        tone: 'is-busy',
        text: `${t(run?.phase === 'stopping' ? 'dock.run.stopping' : 'dock.run.running')} · ${t(
          'dock.run.progress',
          { done: run?.done ?? 0, total: run?.total ?? cost },
        )}`,
      }
    : blocked
      ? {
          tone: blocked.busy ? 'is-busy' : 'is-warning',
          text: blocked.text,
          detail: blocked.detail,
          fix: blocked.fix,
        }
      : busyElsewhere
        ? { tone: 'is-busy', text: t('dock.run.busy') }
        : run?.phase === 'failed'
          ? {
              tone: 'is-failed',
              text: review
                ? `${t('dock.run.failed', { count: run.failed })} · ${review.text}`
                : (run.message ?? t('dock.run.failed', { count: run.failed })),
              detail: run.message
                ? `${t('dock.run.failed', { count: run.failed })}. ${run.message}`
                : t('dock.run.review'),
              fix:
                review?.fix ??
                (failedBatchId
                  ? {
                      label: t('create.live.failedDetails'),
                      onClick: () =>
                        void requestStudioOpen({ kind: 'batch', batchId: failedBatchId }),
                    }
                  : undefined),
            }
          : run?.phase === 'review' && review
            ? {
                tone: 'is-warning',
                text: review.text,
                detail: t('dock.run.toReviewHint'),
                fix: review.fix,
              }
            : run?.phase === 'stopped'
              ? { tone: 'is-off', text: t('dock.run.stopped') }
              : { tone: 'is-ready', text: t(run ? 'dock.run.done' : 'dock.run.ready') };
  const total = run?.total ?? cost;
  const progress = running ? Math.max(0.06, ((run?.done ?? 0) + (run?.failed ?? 0)) / total) : 0;

  return (
    // The shortcut starts a run; only a press on the button stops one.
    <RecipePrimaryAction execute={execute} disabled={disabled || running}>
      <div className="workflow-run">
        <Button
          type="button"
          variant="default"
          className={`create-generate-button workflow-run-button${running ? ' is-busy' : ''}`}
          disabled={running ? !canStop : disabled}
          data-tooltip={running ? t('dock.run.stopHint') : costHint}
          onClick={execute}
        >
          {running ? (
            <>
              <span
                className="workflow-run-fill"
                style={{ transform: `scaleX(${progress})` }}
                aria-hidden="true"
              />
              {canStop ? (
                <StopIcon width={14} height={14} aria-hidden="true" />
              ) : (
                <Loader size={14} className="animate-spin" />
              )}
              <span>{t('dock.run.stop')}</span>
            </>
          ) : (
            <>
              {icon}
              <span>{run?.phase === 'failed' ? t('dock.run.retry') : label}</span>
              <span className="workflow-run-cost">
                <ImageIcon width={13} height={13} aria-hidden="true" />
                {missing}
              </span>
            </>
          )}
        </Button>
        <div className="create-footer-meta">
          <span className={`create-local-status ${line.tone}`} data-tooltip={line.detail}>
            <span className="create-status-dot" aria-hidden="true" />
            <span role="status" className="workflow-run-text">
              {line.text}
            </span>
          </span>
          {line.fix ? (
            <Button type="button" variant="secondary" size="sm" onClick={line.fix.onClick}>
              {line.fix.label}
            </Button>
          ) : null}
        </div>
      </div>
    </RecipePrimaryAction>
  );
}
