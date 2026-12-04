// Central export point for the type system
import type { Session } from './types/session';

export * from './types/core';
export * from './types/ai';
export * from './types/session';
export * from './types/system';

export type SessionUpdate = Session | ((previous: Session) => Session);

// NOTE: Specific interfaces like ColorSwatch, AestheticTopology, etc.,
// are now managed within 'types/session.ts' inside the VisualAnalysis structures
// to maintain a single source of truth.
