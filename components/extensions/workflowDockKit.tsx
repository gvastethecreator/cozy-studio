import { IconReplace, IconPencil } from '@tabler/icons-react';
import React, { useContext, useRef, useState } from 'react';
import type { ExtensionDockKit } from '../../packages/shared/src/extensionApi/api';
import { Button } from '@/components/ui/button';
import { focusFramePrompt } from '../recipes/useFrameSequence';
import { useT, useModuleMessagesReady } from '../../lib/i18n';
import { RecipeControls, RecipePrimaryAction } from '../recipes/RecipeWorkbenchContext';
import { WorkflowSlot } from './hostRuntime';
import { registerDockMessages } from '../recipes/dock/i18n/register';
import {
  AdvancedButton,
  AdvancedPanel,
  AdvancedGroup,
  AdvancedRow,
} from '../recipes/dock/AdvancedPanel';
import {
  DockGroup,
  DockRow,
  StagePicture,
  StageUpload,
  WorkflowDockLayout,
} from '../recipes/dock/WorkflowDockLayout';
import { ChoiceTiles, TextChoice, OptionList, RangeField } from '../recipes/dock/dockControls';

const messages = ['workflow-dock'];
type LayoutProps = Parameters<ExtensionDockKit['Layout']>[0];

function Layout(props: LayoutProps) {
  const ready = useModuleMessagesReady(messages, registerDockMessages);
  const slot = useContext(WorkflowSlot);
  if (!ready || !slot) return null;
  if (slot.dock !== ('rail' in props ? 'workflow' : 'studio'))
    throw new Error('Dock layout does not match composer.dock');
  if ('rail' in props) {
    const { title, stage, controls, rail, action } = props;
    return (
      <>
        <RecipeControls compact>{rail as React.ReactNode}</RecipeControls>
        {slot.reviewedAction ??
          (action && (
            <RecipePrimaryAction execute={action.execute} disabled={action.disabled}>
              {action.content as React.ReactNode}
            </RecipePrimaryAction>
          ))}
        {slot.reviewStatus && <RecipeControls compact>{slot.reviewStatus}</RecipeControls>}
        <WorkflowDockLayout
          title={title}
          icon={<IconPencil width={17} height={17} aria-hidden="true" />}
          stage={stage as React.ReactNode}
          dock={controls as React.ReactNode}
          showResults={!!slot.sourceSlots}
        />
      </>
    );
  }
  return <StudioDock {...props} />;
}

function StudioDock({
  title,
  icon,
  stage,
  stageActions,
  primary,
  controls,
  advanced,
  changed = false,
  onReset,
}: Extract<LayoutProps, { icon: unknown }>) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const settings = advanced != null ? onReset : undefined;
  return (
    <WorkflowDockLayout
      title={title}
      icon={icon as React.ReactNode}
      stage={stage as React.ReactNode}
      stageActions={stageActions as React.ReactNode}
      dock={
        <>
          {primary != null && <DockRow>{primary as React.ReactNode}</DockRow>}
          <DockRow
            end={
              settings ? (
                <AdvancedButton
                  ref={button}
                  open={open}
                  changed={changed}
                  onToggle={() => (open ? close() : setOpen(true))}
                />
              ) : null
            }
          >
            {controls as React.ReactNode}
          </DockRow>
        </>
      }
      advancedOpen={!!settings && open}
      advanced={
        settings ? (
          <AdvancedPanel open={open} changed={changed} onClose={close} onReset={settings}>
            {advanced as React.ReactNode}
          </AdvancedPanel>
        ) : null
      }
    />
  );
}

function Upload({ title }: { title: string }) {
  const slot = useContext(WorkflowSlot);
  return slot?.upload ? <StageUpload title={title} onFiles={slot.upload} /> : null;
}

function SourceStage({
  title,
  alt,
  allowPrompt,
}: Parameters<NonNullable<ExtensionDockKit['SourceStage']>>[0]) {
  const slot = useContext(WorkflowSlot);
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  if (!slot?.replaceSource) return null;
  const replace = (files: File[]) => {
    if (files.length && !slot.isGenerating) slot.replaceSource?.(files[0]);
  };
  if (slot.sourceImage)
    return (
      <StagePicture src={slot.sourceImage} label={alt} onReplace={replace}>
        <input
          type="file"
          accept="image/*"
          hidden
          ref={input}
          onChange={(event) => {
            replace(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = '';
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          className="absolute top-2 right-2"
          aria-label={t('dock.picture.replace')}
          data-tooltip={t('dock.picture.replace')}
          disabled={slot.isGenerating}
          onClick={() => input.current?.click()}
        >
          <IconReplace aria-hidden="true" size={16} />
        </Button>
      </StagePicture>
    );
  return (
    <div className="workflow-empty">
      <StageUpload title={title} onFiles={replace} />
      <div className="workflow-empty-actions">
        {allowPrompt && (
          <button type="button" className="workflow-empty-action" onClick={focusFramePrompt}>
            {t('dock.empty.prompt')}
          </button>
        )}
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

export const workflowDockKit = {
  SourceStage,
  RangeField,
  Layout,
  StageUpload: Upload,
  Group: DockGroup,
  ChoiceTiles,
  TextChoice,
  OptionList,
  AdvancedGroup,
  AdvancedRow,
} as unknown as ExtensionDockKit;
