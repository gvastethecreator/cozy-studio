/** @vitest-environment jsdom */
import type { FC } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { registerDockMessages } from '../recipes/dock/i18n/register';
import { WorkflowSlot } from './hostRuntime';
import { workflowDockKit } from './workflowDockKit';

afterEach(cleanup);

it('lets a workflow replace a source that failed to load', async () => {
  await registerDockMessages();
  const replaceSource = vi.fn();
  const SourceStage = workflowDockKit.SourceStage as FC<{ title: string; alt: string }>;
  const source = { id: 'example.source', name: 'source.png', dataUrl: 'broken.png', strength: 1 };
  render(
    <WorkflowSlot.Provider
      value={{
        attachments: [source],
        sourceImage: source.dataUrl,
        updateConfig: vi.fn(),
        isGenerating: false,
        replaceSource,
      }}
    >
      <SourceStage title="Choose a picture" alt="Source" />
    </WorkflowSlot.Provider>,
  );
  fireEvent.error(screen.getByAltText('Source'));
  const replacement = new File(['picture'], 'new.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Replace image'), { target: { files: [replacement] } });
  expect(replaceSource).toHaveBeenCalledWith(replacement);
});
