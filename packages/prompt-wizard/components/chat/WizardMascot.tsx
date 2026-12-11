import { WizardHatIcon } from '../WizardHatIcon';

/** The mascot's states. Each maps to a signal the chat already has. */
export const WIZARD_MASCOT_STATES = [
  'idle',
  'listening',
  'thinking',
  'waiting',
  'answering',
  'done',
  'saved',
  'needs-you',
  'error',
  'cancelled',
  'offline',
] as const;
export type WizardMascotState = (typeof WIZARD_MASCOT_STATES)[number];

/**
 * The mascot hook: the cup wearing the folded-tip hat, one still frame per
 * state. That item replaces only the inside of this component with its art and animations; callers
 * keep passing `state` and `size`. With reduced motion each state stays one still frame.
 */
export function WizardMascot({
  state,
  size = 32,
  className = '',
}: {
  state: WizardMascotState;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`wizard-mascot relative inline-flex shrink-0 items-center justify-center ${className}`}
      data-state={state}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" width={size} height={size} fill="none">
        {/* The cup. */}
        <path
          d="M7 17h15v5a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6v-5z"
          fill="var(--wb-surface-2, currentColor)"
          stroke="currentColor"
          strokeWidth={1.5}
        />
        <path d="M22 19h1.5a2.5 2.5 0 0 1 0 5H22" stroke="currentColor" strokeWidth={1.5} />
        {/* Eyes: closed while it thinks or waits, open otherwise. */}
        {state === 'thinking' || state === 'waiting' || state === 'offline' ? (
          <path
            d="M11 22.5h2M16 22.5h2"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
          />
        ) : (
          <>
            <circle cx={12} cy={22.5} r={1} fill="currentColor" />
            <circle cx={17} cy={22.5} r={1} fill="currentColor" />
          </>
        )}
      </svg>
      <WizardHatIcon
        className="wizard-mascot-hat"
        width={size * 0.62}
        height={size * 0.62}
        filled
        style={{
          position: 'absolute',
          transform: `translate(${size * 0.02}px, -${size * 0.26}px)`,
        }}
      />
    </span>
  );
}
