import React, { useEffect } from 'react';
import { IconSparklesFilled } from '@tabler/icons-react';
import type { RecipeComposerLayout } from '../../../lib/recipeModules/types';
import type { Job } from '../../../packages/shared/src/types';
import { useModuleMessagesReady, useT } from '../../../lib/i18n';
import { focusFramePrompt } from '../useFrameSequence';
import { registerDockMessages } from './i18n/register';
import { useWorkflowRun } from './useWorkflowRun';
import { WorkflowRunAction, type RunNeed } from './WorkflowRunAction';

const MESSAGES = ['workflow-dock'];

export default function TrackedBatchAction({
  labels,
  count,
  provider,
  need,
  draftKey,
  onGenerate,
}: {
  labels: NonNullable<RecipeComposerLayout['trackedAction']>;
  count: number;
  provider: string;
  need: RunNeed | null;
  draftKey: string;
  onGenerate: (run: { count: number; onJobCreated: (job: Job) => void }) => void;
}) {
  const { t } = useT();
  const ready = useModuleMessagesReady(MESSAGES, registerDockMessages);
  const state = useWorkflowRun(t(labels.title));
  const { clear } = state;
  useEffect(() => clear(), [clear, draftKey]);
  if (!ready) return null;
  return (
    <WorkflowRunAction
      label={t(count === 1 ? labels.single : labels.many)}
      icon={<IconSparklesFilled size={16} aria-hidden="true" />}
      cost={count}
      provider={provider}
      need={need && { ...need, fix: { label: t(labels.edit), onClick: focusFramePrompt } }}
      state={state}
      onRun={(total) => {
        state.begin(total);
        onGenerate({ count: total, onJobCreated: state.onJobCreated });
      }}
    />
  );
}
