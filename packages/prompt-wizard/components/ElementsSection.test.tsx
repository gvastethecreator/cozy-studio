/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ElementsSection } from './ElementsSection';
import { registerPromptWizardMessages } from '../i18n/register';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { NewPromptElement, PromptElement, Session, Workspace } from '../types';

const runScopedAnalysis = vi.hoisted(() => vi.fn());
vi.mock('../services/ai/scopedAnalysisRun', () => ({ runScopedAnalysis }));

function element(prompt = ''): PromptElement {
  return {
    id: 'piece-1',
    kind: 'object',
    label: 'Cup',
    prompt,
    selected: false,
    origin: 'analysis',
    generations: [],
  };
}

function sessionWith(piece: PromptElement): Session {
  return {
    id: 'session-1',
    title: 'Session',
    mode: 'analyzer',
    createdAt: 1,
    updatedAt: 1,
    results: [],
    elements: [piece],
    isAnalyzed: true,
  } as unknown as Session;
}

function workspaceWith(session: Session): Workspace {
  return {
    id: 'workspace-1',
    name: 'Workspace',
    description: '',
    color: '#777777',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    sessions: [session],
  } as unknown as Workspace;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeAll(async () => {
  await registerPromptWizardMessages('elements-test');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ElementsSection piece prompts', () => {
  it('keeps an unsaved edit when the agent answer arrives during the same ask', async () => {
    const answer = deferred<{
      scope: 'element';
      element: { prompt: string; box_2d?: undefined; confidence?: undefined };
    }>();
    runScopedAnalysis.mockReturnValue(answer.promise);
    let current = sessionWith(element());
    const updateSessionById = vi.fn(
      async (_id: string, update: Session | ((prev: Session) => Session)) => {
        current = typeof update === 'function' ? update(current) : update;
      },
    );
    useWorkspaceStore.setState({
      workspaces: [workspaceWith(current)],
      updateSessionById,
    });

    const view = render(<ElementsSection session={current} />);
    const textarea = view.container.querySelector('textarea');
    expect(textarea).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /ask/i }));
    fireEvent.change(textarea as HTMLTextAreaElement, { target: { value: 'keep my words' } });

    await act(async () => {
      answer.resolve({ scope: 'element', element: { prompt: 'agent words' } });
      await answer.promise;
    });
    await waitFor(() => expect(updateSessionById).toHaveBeenCalled());
    act(() => {
      view.rerender(<ElementsSection session={current} />);
    });

    expect((textarea as HTMLTextAreaElement).value).toBe('keep my words');
  });

  it('does not let a superseded add-piece answer close a reopened form', async () => {
    const answer = deferred<{
      scope: 'element';
      element: { prompt: string; box_2d?: undefined; confidence?: undefined };
    }>();
    runScopedAnalysis.mockReturnValue(answer.promise);
    let current = { ...sessionWith(element()), elements: [] } as Session;
    const updateSessionById = vi.fn(
      async (_id: string, update: Session | ((prev: Session) => Session)) => {
        current = typeof update === 'function' ? update(current) : update;
        useWorkspaceStore.setState({ workspaces: [workspaceWith(current)] });
      },
    );
    const addElement = vi.fn(async (_sessionId: string, input: NewPromptElement) => {
      const piece: PromptElement = {
        id: 'added-piece',
        kind: input.kind,
        label: input.label,
        prompt: input.prompt ?? '',
        selected: true,
        origin: 'user',
        generations: [],
      };
      current = { ...current, elements: [piece] };
      useWorkspaceStore.setState({ workspaces: [workspaceWith(current)] });
      return piece.id;
    });
    useWorkspaceStore.setState({
      workspaces: [workspaceWith(current)],
      updateSessionById,
      addElement,
    });

    render(<ElementsSection session={current} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add piece' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'first piece' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('Asking the agent for the prompt…');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add piece' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'replacement draft' } });

    await act(async () => {
      answer.resolve({ scope: 'element', element: { prompt: 'agent words' } });
      await answer.promise;
    });
    await waitFor(() => expect(updateSessionById).toHaveBeenCalled());

    const reopened = screen.getByLabelText('Name') as HTMLInputElement;
    expect(reopened.value).toBe('replacement draft');
  });
});
