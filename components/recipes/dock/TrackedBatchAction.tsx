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
  const { t, language } = useT();
  const ready = useModuleMessagesReady(MESSAGES, registerDockMessages);
  const text =
    'en' in labels
      ? ((language === 'es' ? labels.es : undefined) ?? labels.en)
      : {
          title: t(labels.title),
          single: t(labels.single),
          many: t(labels.many),
          edit: t(labels.edit),
        };
  const state = useWorkflowRun(text.title);
  const { clear } = state;
  useEffect(() => clear(), [clear, draftKey]);
  if (!ready) return null;
  return (
    <WorkflowRunAction
      label={count === 1 ? text.single : text.many}
      icon={<IconSparklesFilled size={16} aria-hidden="true" />}
      cost={count}
      provider={provider}
      need={need && { ...need, fix: { label: text.edit, onClick: focusFramePrompt } }}
      state={state}
      onRun={(total) => {
        state.begin(total);
        onGenerate({ count: total, onJobCreated: state.onJobCreated });
      }}
    />
  );
}
