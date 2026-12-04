// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { SessionMode, type Workspace } from '../types';
import { resolveWizardNavigation } from './navigation';
import { createDefaultSession } from './workspaceStore';

const project: Workspace = {
  id: 'project',
  name: 'Project',
  color: '#abcdef',
  description: '',
  createdAt: 0,
  updatedAt: 0,
  version: 1,
  sessions: [
    { ...createDefaultSession(), id: 'image' },
    { ...createDefaultSession(), id: 'deleted', isDeleted: true },
  ],
};

describe('Wizard navigation', () => {
  it('retains a valid linked tool and session, and returns stale links to the project', () => {
    const link = { project: project.id, session: 'image', view: SessionMode.EXTRACTOR };
    expect(resolveWizardNavigation([project], link)).toEqual(link);
    expect(resolveWizardNavigation([project], { ...link, session: 'deleted' })).toEqual({
      project: project.id,
      session: null,
      view: SessionMode.SESSIONS,
    });
    expect(resolveWizardNavigation([project], { ...link, project: 'other' })).toEqual({
      project: null,
      session: null,
      view: SessionMode.SESSIONS,
    });
  });
});
