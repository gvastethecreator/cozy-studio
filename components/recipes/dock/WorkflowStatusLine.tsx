// The line under a workflow's main button: one state in a few words, the rest in its tooltip, and
// the fix beside it. Every workflow dock uses it, so a block reads the same as in the composer.
import React, { useContext } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '../../../lib/i18n';
import { openStudioSettings } from '../../../lib/studioSettingsDomains';
import { RecipeWorkbenchContext } from '../recipeWorkbenchContextState';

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

export type RunLine = {
  tone: 'is-ready' | 'is-busy' | 'is-waiting' | 'is-warning' | 'is-failed' | 'is-off';
  text: string;
  detail?: string;
  fix?: RunNeed['fix'];
};

/** The provider block of the composer as a run need: its short reason and its Settings fix. */
export function useProviderRunNeed(): RunNeed | null {
  const { t } = useT();
  const { generateBlock, generateBlockFix } = useContext(RecipeWorkbenchContext);
  if (!generateBlock) return null;
  const action = generateBlockFix?.action;
  return {
    text: generateBlockFix?.short ?? generateBlock,
    detail: generateBlock,
    fix: action
      ? {
          label: t(FIX_LABELS[action]),
          onClick: () => openStudioSettings('providers', 'modelSettings'),
        }
      : undefined,
  };
}

/** A need as a status line: a warning, or busy when Studio is already on it. */
export function needLine(need: RunNeed): RunLine {
  return {
    tone: need.busy ? 'is-busy' : 'is-warning',
    text: need.text,
    detail: need.detail,
    fix: need.fix,
  };
}

export function WorkflowStatusLine({ line, id }: { line: RunLine; id?: string }) {
  return (
    <div className="create-footer-meta">
      <span
        className={`create-local-status ${line.tone}`}
        data-tooltip={line.detail ?? line.text}
        data-tooltip-title={line.text}
        tabIndex={line.detail ? 0 : undefined}
      >
        <span className="create-status-dot" aria-hidden="true" />
        <span id={id} role="status" className="workflow-run-text">
          {line.text}
        </span>
      </span>
      {line.fix ? (
        <Button type="button" variant="secondary" size="sm" onClick={line.fix.onClick}>
          {line.fix.label}
        </Button>
      ) : null}
    </div>
  );
}

/** The provider block line, or nothing while the provider is ready. */
export function ProviderNeedLine() {
  const need = useProviderRunNeed();
  return need ? <WorkflowStatusLine line={needLine(need)} /> : null;
}
