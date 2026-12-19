// The page of a workflow with a dock: the picture, the advanced panel beside it and the controls
// under it. Results take the picture's place; any control brings the picture back.
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { IconPhotoFilled as ResultsIcon } from '@tabler/icons-react';
import { FileUpload } from '@/components/ui/file-upload';
import '../../../styles/workflow-dock.css';
import { WorkflowCardArt } from '../../create/WorkflowCardArt';
import { useT } from '../../../lib/i18n';
import { RecipeResults } from '../RecipeWorkbenchContext';
import {
  RecipeWorkbenchContext,
  RecipeWorkbenchResultsContext,
} from '../recipeWorkbenchContextState';
import { focusFramePrompt } from '../useFrameSequence';
import { IconChoice } from './dockControls';

export function WorkflowDockLayout({
  title,
  icon,
  stage,
  stageActions,
  dock,
  advanced,
  advancedOpen = false,
  showResults = true,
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
  /** Some workflows display each result in the picture itself. */
  showResults?: boolean;
}) {
  const { t } = useT();
  const split = useContext(RecipeWorkbenchResultsContext);
  const legacy = useContext(RecipeWorkbenchContext);
  const latestResultId = showResults && (split ? split.latestResultId : legacy.latestResultId);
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
      {dock && (
        <div
          className="workflow-dock"
          role="group"
          aria-label={t('dock.label', { workflow: title })}
          onClickCapture={showEditor}
          onKeyDownCapture={(event) => {
            if (event.key.startsWith('Arrow')) showEditor();
          }}
        >
          {dock}
        </div>
      )}
    </div>
  );
}

/** Controls that belong together, with a thin line between groups. */
export function DockRow({
  children,
  end,
}: {
  children: React.ReactNode;
  /** Stays in reach while the other controls scroll. */
  end?: React.ReactNode;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // The edge that hides controls fades, so a cut control reads as more to scroll to.
  const mark = useCallback(() => {
    const element = scroll.current;
    if (!element) return;
    const left = element.scrollWidth - element.clientWidth - element.scrollLeft;
    element.toggleAttribute('data-more-before', element.scrollLeft > 1);
    element.toggleAttribute('data-more-after', left > 1);
  }, []);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(mark);
    for (const ref of [scroll, content]) if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [mark]);
  return (
    <div className="workflow-dock-row">
      <div ref={scroll} className="workflow-dock-scroll" onScroll={mark}>
        <div ref={content} className="workflow-dock-content">
          {children}
        </div>
      </div>
      {end ? <div className="workflow-dock-end">{end}</div> : null}
    </div>
  );
}

export function DockGroup({
  name,
  children,
}: {
  /** A short name over the group, for a row with more than one main choice. */
  name?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="workflow-dock-group" data-named={name ? '' : undefined}>
      {name ? (
        // The control inside already carries the name for screen readers.
        <span className="workflow-dock-group-name" aria-hidden="true">
          {name}
        </span>
      ) : null}
      {children}
    </div>
  );
}

/** The one card of an empty stage: what the workflow does, and how to give it a picture. */
export function StageEmpty({
  workflow,
  title,
  onFiles,
  allowPrompt = false,
}: {
  workflow: React.ComponentProps<typeof WorkflowCardArt>['id'];
  title: string;
  onFiles: (files: File[]) => void;
  allowPrompt?: boolean;
}) {
  const { t } = useT();
  return (
    <div className="workflow-empty">
      <div className="workflow-empty-art">
        <WorkflowCardArt id={workflow} />
      </div>
      <StageUpload title={title} onFiles={onFiles} />
      <div className="workflow-empty-actions">
        {allowPrompt ? (
          <button type="button" className="workflow-empty-action" onClick={focusFramePrompt}>
            {t('dock.empty.prompt')}
          </button>
        ) : null}
        <button
          type="button"
          className="workflow-empty-action"
          onClick={() => {
            window.location.hash = 'library';
          }}
        >
          {t('dock.empty.library')}
        </button>
      </div>
    </div>
  );
}

export function StageUpload({
  title,
  onFiles,
  replace = false,
}: {
  title: string;
  replace?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const { t } = useT();
  return (
    <FileUpload
      className="workflow-empty-drop"
      value={[]}
      multiple={false}
      maxFiles={1}
      accept="image/*"
      emptyTitle={title}
      emptyDescription={t('dock.empty.drop')}
      hint={null}
      dropzoneLabel={replace ? title : t('dock.empty.upload')}
      onValueChange={(files) => {
        if (files.length) onFiles(files);
      }}
      // This area takes the file, so the drop area of the whole page must not take it too.
      onDragOver={(event) => event.stopPropagation()}
      onDrop={(event) => event.stopPropagation()}
    />
  );
}

interface ImageReplacement {
  onReplace: (files: File[]) => void;
  replaceLabel?: string;
}

export function StageImageError({ onReplace, replaceLabel }: ImageReplacement) {
  const { t } = useT();
  return (
    <div className="workflow-empty">
      <p role="status">{t('dock.picture.error')}</p>
      <StageUpload replace title={replaceLabel ?? t('dock.picture.replace')} onFiles={onReplace} />
    </div>
  );
}

/** The person's own picture, as large as the stage allows. `children` lie exactly over it. */
export function StagePicture({
  src,
  label,
  onReplace,
  replaceLabel,
  children,
}: ImageReplacement & {
  src: string;
  label: string;
  children?: React.ReactNode;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  // The picture fills the stage in its own shape; the shape is known when it loads.
  const [ratio, setRatio] = useState(1);
  if (failed === src) return <StageImageError onReplace={onReplace} replaceLabel={replaceLabel} />;
  return (
    <div className="workflow-picture">
      <div
        className="workflow-picture-frame"
        style={{ '--picture-ratio': ratio } as React.CSSProperties}
      >
        <img
          src={src}
          alt={label}
          draggable={false}
          onLoad={({ currentTarget: image }) => {
            setFailed(null);
            setRatio(image.naturalWidth / image.naturalHeight || 1);
          }}
          onError={() => setFailed(src)}
        />
        {children}
      </div>
    </div>
  );
}
