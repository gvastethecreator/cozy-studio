// The page of a workflow with a dock: the picture, the advanced panel beside it and the controls
// under it. Results take the picture's place; any control brings the picture back.
import React, { useContext, useEffect, useRef, useState } from 'react';
import { IconPhotoFilled as ResultsIcon } from '@tabler/icons-react';
import '../../../styles/workflow-dock.css';
import { WorkflowCardArt } from '../../create/WorkflowCardArt';
import { useT } from '../../../lib/i18n';
import { RecipeResults } from '../RecipeWorkbenchContext';
import {
  RecipeWorkbenchContext,
  RecipeWorkbenchResultsContext,
} from '../recipeWorkbenchContextState';
import { IconChoice } from './dockControls';

export function WorkflowDockLayout({
  title,
  icon,
  stage,
  stageActions,
  dock,
  advanced,
  advancedOpen = false,
}: {
  title: string;
  icon: React.ReactNode;
  /** The picture, or the card that asks for one. */
  stage: React.ReactNode;
  /** Views of the picture, at the corner of the stage. */
  stageActions?: React.ReactNode;
  dock: React.ReactNode;
  advanced?: React.ReactNode;
  advancedOpen?: boolean;
}) {
  const { t } = useT();
  const split = useContext(RecipeWorkbenchResultsContext);
  const legacy = useContext(RecipeWorkbenchContext);
  const latestResultId = split ? split.latestResultId : legacy.latestResultId;
  const [view, setView] = useState<'editor' | 'results'>('editor');
  const previousResult = useRef(latestResultId);
  useEffect(() => {
    if (latestResultId && latestResultId !== previousResult.current) setView('results');
    previousResult.current = latestResultId;
  }, [latestResultId]);
  const showEditor = () => setView('editor');
  const results = view === 'results' && Boolean(latestResultId);

  return (
    <div className="workflow-dock-page" data-view={results ? 'results' : 'editor'}>
      <div className="workflow-dock-main" data-advanced={advancedOpen || undefined}>
        <div className="workflow-dock-stage">
          {latestResultId || (!results && stageActions) ? (
            <div className="workflow-dock-bar">
              {latestResultId ? (
                <IconChoice
                  label={t('dock.view.label')}
                  value={results ? 'results' : 'editor'}
                  choices={[
                    { id: 'editor', label: title, icon },
                    {
                      id: 'results',
                      label: t('dock.view.results'),
                      icon: <ResultsIcon width={17} height={17} aria-hidden="true" />,
                    },
                  ]}
                  onChange={setView}
                />
              ) : null}
              {results ? null : <div className="workflow-dock-bar-end">{stageActions}</div>}
            </div>
          ) : null}
          <div className="workflow-dock-picture" hidden={results}>
            {stage}
          </div>
          {results ? (
            <div className="workflow-dock-results">
              <RecipeResults />
            </div>
          ) : null}
        </div>
        {advanced ? (
          <div className="contents" onClickCapture={showEditor} onKeyDownCapture={showEditor}>
            {advanced}
          </div>
        ) : null}
      </div>
      <div
        className="workflow-dock"
        role="toolbar"
        aria-label={t('dock.label', { workflow: title })}
        onClickCapture={showEditor}
        onKeyDownCapture={(event) => {
          if (event.key.startsWith('Arrow')) showEditor();
        }}
      >
        {dock}
      </div>
    </div>
  );
}

/** Controls that belong together, with a thin line between groups. */
export function DockRow({ children }: { children: React.ReactNode }) {
  return <div className="workflow-dock-row">{children}</div>;
}

export function DockGroup({ children }: { children: React.ReactNode }) {
  return <div className="workflow-dock-group">{children}</div>;
}

/** The one card of an empty stage: what the workflow does, and how to give it a picture. */
export function StageEmpty({
  workflow,
  title,
  onFiles,
}: {
  workflow: React.ComponentProps<typeof WorkflowCardArt>['id'];
  title: string;
  onFiles: (files: File[]) => void;
}) {
  const { t } = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="workflow-empty">
      <div className="workflow-empty-art">
        <WorkflowCardArt id={workflow} />
      </div>
      <h3>{title}</h3>
      <div className="workflow-empty-actions">
        <button
          type="button"
          className="workflow-empty-action"
          onClick={() => {
            window.location.hash = 'library';
          }}
        >
          {t('dock.empty.library')}
        </button>
        <button
          type="button"
          className="workflow-empty-action is-main"
          onClick={() => inputRef.current?.click()}
        >
          {t('dock.empty.upload')}
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
