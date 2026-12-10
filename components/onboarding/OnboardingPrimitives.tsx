import type React from 'react';

export type OnboardingPillTone = 'ready' | 'warning' | 'error' | 'info' | 'checking' | 'muted';

const PILL_TONE_VAR: Record<OnboardingPillTone, string> = {
  ready: 'var(--wb-success)',
  warning: 'var(--wb-warning)',
  error: 'var(--wb-danger)',
  info: 'var(--wb-info)',
  checking: 'var(--wb-muted)',
  muted: 'var(--wb-muted)',
};

const PILL_DOT_CLASS: Record<OnboardingPillTone, string> = {
  ready: 'bg-emerald-400',
  warning: 'bg-amber-400',
  error: 'bg-rose-400',
  info: 'bg-sky-400',
  checking: 'bg-amber-400 animate-pulse',
  muted: 'bg-zinc-400',
};

/** Compact, theme-aware status pill for onboarding cards and provider rows. */
export function OnboardingStatusPill({
  tone,
  label,
  showDot = true,
  className = '',
}: {
  tone: OnboardingPillTone;
  label: string;
  showDot?: boolean;
  className?: string;
}) {
  const toneVar = PILL_TONE_VAR[tone];
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[var(--wb-radius)] border px-2 text-xs font-semibold whitespace-nowrap ${className}`}
      style={{
        color: toneVar,
        borderColor: `color-mix(in srgb, ${toneVar} 28%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${toneVar} 12%, transparent)`,
      }}
    >
      {showDot ? (
        <span aria-hidden="true" className={`size-1.5 rounded-full ${PILL_DOT_CLASS[tone]}`} />
      ) : null}
      {label}
    </span>
  );
}

/** Structured section card for the onboarding setup checklist hierarchy. */
export function OnboardingSectionCard({
  step,
  icon,
  title,
  subtitle,
  status,
  headerAction,
  children,
}: {
  step: number;
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  status?: { tone: OnboardingPillTone; label: string };
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="relative grid size-10 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-ink)]">
            {icon}
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -left-1.5 grid size-5 place-items-center rounded-full border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] text-[11px] font-bold text-[color:var(--wb-ink)]"
            >
              {step}
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold leading-snug text-[color:var(--wb-ink)]">
                {title}
              </h3>
              {status ? <OnboardingStatusPill tone={status.tone} label={status.label} /> : null}
            </div>
            {subtitle ? (
              <p className="mt-0.5 text-sm leading-5 text-[color:var(--wb-muted)]">{subtitle}</p>
            ) : null}
          </div>
        </div>
        {headerAction ? (
          <div className="flex shrink-0 items-center gap-2">{headerAction}</div>
        ) : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}
