/**
 * Live Antigravity CLI quota, credits, model, and effort contracts.
 * Usage is read via zero-quota CLI commands (`agy usage --json` with fallback to
 * `agy -p "/usage" --output-format json`, plus `agy -p "/credits" --output-format json`).
 */
export const ANTIGRAVITY_REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AntigravityReasoningEffort = (typeof ANTIGRAVITY_REASONING_EFFORTS)[number];

export function isAntigravityReasoningEffort(value: unknown): value is AntigravityReasoningEffort {
  return (
    typeof value === 'string' &&
    (ANTIGRAVITY_REASONING_EFFORTS as readonly string[]).includes(value)
  );
}

export interface AntigravityModelOption {
  id: string;
  label: string;
}

export function formatAntigravityModelLabel(id: string, displayName?: string | null): string {
  const cleanLabel = displayName?.trim();
  if (cleanLabel) return cleanLabel;
  return id
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^xhigh$/i.test(part)) return 'XHigh';
      if (/^(?:gpt|cli|ai)$/i.test(part)) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

/** Compact model label for narrow Create chips so long family names do not clip mid-word. */
export function formatAntigravityModelShortLabel(id: string, displayName?: string | null): string {
  return formatAntigravityModelLabel(id, displayName)
    .replace(/^Gemini\s+/i, '')
    .replace(/\s*\((Low|Medium|High|XHigh)\)\s*$/i, (_match, effort: string) => {
      const normalized = effort.toLowerCase();
      const shortEffort =
        normalized === 'medium'
          ? 'Med'
          : normalized === 'xhigh'
            ? 'XHigh'
            : effort.charAt(0).toUpperCase() + effort.slice(1).toLowerCase();
      return ` · ${shortEffort}`;
    })
    .trim();
}

export interface AntigravityUsageBucket {
  id: string;
  label: string;
  window: string;
  remainingPercent: number;
  resetTime: string | null;
}

export interface AntigravityUsageGroup {
  name: string;
  description: string | null;
  buckets: AntigravityUsageBucket[];
}

export interface AntigravityUsageStatus {
  available: boolean;
  checkedAt: string;
  /** Lowest remaining percentage across active Gemini buckets, or null when unavailable. */
  tightestPercentLeft: number | null;
  tightestWindowLabel: string | null;
  resetsAt: number | null;
  buckets: AntigravityUsageBucket[];
  /** All quota groups reported by Antigravity (e.g. Gemini Models, Claude and GPT models). */
  groups?: AntigravityUsageGroup[];
  remainingCredits: number | null;
  upgradeUri: string | null;
  error: string | null;
}

export const UNKNOWN_ANTIGRAVITY_USAGE: AntigravityUsageStatus = {
  available: false,
  checkedAt: new Date(0).toISOString(),
  tightestPercentLeft: null,
  tightestWindowLabel: null,
  resetsAt: null,
  buckets: [],
  groups: [],
  remainingCredits: null,
  upgradeUri: null,
  error: null,
};

export function formatAntigravityWindowLabel(window: string | null | undefined) {
  if (!window) return 'Quota';
  if (window === '5h') return '5h';
  if (window === 'weekly') return 'Weekly';
  return window;
}
