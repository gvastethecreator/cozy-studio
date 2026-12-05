/** Video generator families. Generators per family: `domain/video/generators.ts`. */
export enum TargetFamily {
  VIDEO_PROSE = 'video_prose', // cinematic prose
  VIDEO_SHOTLIST = 'video_shotlist', // ordered shots, no seconds
  VIDEO_MOTION_LINE = 'video_motion_line', // one motion sentence
}

/** What a stored prompt result says about how it was made. Shown by `ExplainTracePanel`. */
export interface OutputTrace {
  templateId: string;
  appliedMethods: string[];
  slotsFilled: string[];
  conflictsResolved: Array<{ field: string; winner: string; loser: string }>;
  tokenEstimate: number;
  sourceMap?: Record<string, string>; // slot -> source (context/preset)
}
