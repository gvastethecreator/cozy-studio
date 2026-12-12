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

/** Each expression is complete before any motion, including its gaze and hat angle. */
const smile = 'M12.5 24q1.6 1.9 3.2 0';
const dot = 'M10 21.3v.5';
const pair = dot + 'M18 21.3v.5';
const faces: Record<WizardMascotState, [eyes: string, mouth: string, eyeWidth?: number]> = {
  idle: [pair, smile, 2.1],
  listening: ['M10.8 21v.7m7.6-.7v.7', 'M13.6 24q1.3 1 2.6 0', 2.1],
  thinking: ['M10.8 20.5v.3m7.6-.3v.3', 'M14.2 24.4h1.7', 2.1],
  waiting: ['M9 21.4q1 .9 2 0m6 0q1 .9 2 0', 'M13 24.5h2'],
  answering: [pair, 'M12.7 24q1.3 3 2.6 0Z', 2.1],
  done: ['M8.8 22q1.2-2 2.4 0m5.6 0q1.2-2 2.4 0', 'M12 23.8q2 3.2 4 0Z'],
  saved: [dot + 'M17 22l2-1.1', smile, 2.1],
  'needs-you': ['M10 20.8v1.2m8-1.2V22', 'M13.7 24.4a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0', 2.1],
  error: ['M9 22l2-1m6 0 2 1', 'M12.5 25q1.5-1.8 3 0'],
  cancelled: ['M9 21.1l2 .9m6 0 2-.9', 'M12.8 24.5h2.4'],
  offline: ['M9 22.5h2m6 0h2', 'M13.3 25h1.4'],
};

function Face({ state }: { state: WizardMascotState }) {
  const [eyes, mouth, eyeWidth = 1.45] = faces[state];
  return (
    <g stroke="#fff3dc" strokeLinecap="round" strokeLinejoin="round">
      <path className="wizard-eyes" d={eyes} strokeWidth={eyeWidth} />
      <path className="wizard-mouth" d={mouth} strokeWidth={1.3} />
    </g>
  );
}

function Gesture({ state }: { state: WizardMascotState }) {
  switch (state) {
    case 'listening':
      return <path d="M23 10q2 1.5 1.5 4M25 7q4 2.5 3 7" />;
    case 'thinking':
      return (
        <g fill="currentColor" stroke="none">
          <circle cx={22} cy={12} r={1} />
          <circle cx={25} cy={9} r={1.4} />
          <circle cx={28} cy={5} r={1.9} />
        </g>
      );
    case 'waiting':
      return (
        <path
          d="M23 6h5m-5 7h5M23.5 6q0 2.4 2 3.5 2-1 2-3.5M23.5 13q0-2.4 2-3.5 2 1 2 3.5"
          strokeWidth={1.2}
        />
      );
    case 'answering':
      return <path d="M24 8l1-2m.8 4.5 3-1.7m-2.5 4.5h2" />;
    case 'done':
      return (
        <path
          fill="currentColor"
          stroke="none"
          d="M25 3q.8 4.6 4.9 5.4Q25.8 9.2 25 14q-.8-4.8-4.9-5.6Q24.2 7.6 25 3ZM5 8q.5 3 3 3.5Q5.5 12 5 15q-.5-3-3-3.5Q4.5 11 5 8Z"
        />
      );
    case 'saved':
      return <path d="M22.3 9.8 25 12.5l4.3-6" strokeWidth={2.1} />;
    case 'needs-you':
      return <path d="M4 10 2.5 8m2 5H2m22-3 1.5-2m-2 5H26" />;
    case 'error':
      return <path d="M25 7q-2 3-2 4a2 2 0 0 0 4 0q0-1-2-4Z" />;
    case 'cancelled':
      return <path d="M23.5 8l4 4m0-4-4 4" strokeWidth={1.9} />;
    case 'offline':
      return <path d="M24 10h4" strokeWidth={2} />;
    default:
      return null;
  }
}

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
      className={`wizard-mascot inline-flex shrink-0 ${className}`}
      data-state={state}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 32 32"
        width={size}
        height={size}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <g className="wizard-cup">
          <path d="M22 18.4h1.6a3.7 3.7 0 0 1 0 7.4H21" stroke="currentColor" strokeWidth={2.3} />
          <path
            d="M5.5 16.5h17V21a8 8 0 0 1-8 8h-1a8 8 0 0 1-8-8Z"
            fill="#272725"
            stroke="currentColor"
            strokeWidth={1.3}
          />
          <path
            d="M8.6 24h1.2m8.4 0h1.2"
            stroke="#f2b974"
            strokeWidth={1.3}
            opacity={state === 'offline' ? 0 : 0.85}
          />
          <Face state={state} />
          <g className="wizard-hat">
            <WizardHatIcon x={3} y={-1.4} width={22} height={22} filled />
          </g>
        </g>
        <g className="wizard-gesture" stroke="currentColor" strokeWidth={1.55}>
          <Gesture state={state} />
        </g>
      </svg>
    </span>
  );
}
