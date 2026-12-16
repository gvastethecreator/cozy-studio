import { cn } from '@/lib/utils';

/** A thin accent bar. `value` is a percentage; null means it works with no known end. */
export function ProgressBar({
  value,
  label,
  className,
}: {
  value: number | null;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(value)}
      className={cn(
        'h-1.5 min-w-16 overflow-hidden rounded-full bg-[color:var(--wb-line)]',
        className,
      )}
    >
      <div
        className={cn(
          'h-full rounded-full bg-[color:var(--wb-accent)] transition-[width] duration-300 motion-reduce:transition-none',
          value === null && 'w-1/3 animate-pulse motion-reduce:animate-none',
        )}
        style={value === null ? undefined : { width: `${Math.max(2, value)}%` }}
      />
    </div>
  );
}
