import type { SVGProps } from 'react';

/**
 * The Wizard's static icon: a wizard hat with a folded tip, drawn on Tabler's 24 px
 * grid with a 2 px round stroke, so it sits next to Tabler icons. It never animates. No imports, so
 * Cozy's shell can show it without loading the Wizard.
 */
export function WizardHatIcon({
  filled = false,
  width = 24,
  height = 24,
  ...props
}: SVGProps<SVGSVGElement> & { filled?: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={width}
      height={height}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* Cone with the tip folded over to the right. */}
      <path
        d="M6.5 17.4 10.4 6.6a2.6 2.6 0 0 1 3.4-1.7l3.4 1.4c.5.2.7.8.4 1.3l-.5.8-3-1.1 3.4 10.1"
        fill={filled ? 'currentColor' : 'none'}
      />
      {/* Brim. */}
      <path d="M3 19c0-1.1 4-2 9-2s9 .9 9 2-4 2-9 2-9-.9-9-2z" />
      {/* Band: cut out of a filled hat in the page's own background, in light and dark. */}
      <path
        d="M7.8 14c2.7.8 5.7.8 8.4 0"
        stroke={filled ? 'var(--wizard-hat-band, var(--app-bg, white))' : undefined}
      />
    </svg>
  );
}
