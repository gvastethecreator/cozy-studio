import React from 'react';

type BadgeVariant = 'brand' | 'indigo' | 'emerald' | 'amber' | 'red' | 'zinc';

interface BadgeProps {
  label: string;
  icon?: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
  onClick?: () => void;
}

export const Badge: React.FC<BadgeProps> = ({
  label,
  icon,
  variant = 'zinc',
  className = '',
  onClick,
}) => {
  const styles = {
    brand: 'bg-brand-500/10 text-app-accent border-brand-500/20',
    indigo: 'bg-[var(--accent-tint)] text-[color:var(--wb-ink)] border-transparent',
    emerald: 'bg-app-success/10 text-app-success border-app-success/20',
    amber: 'bg-app-warning/10 text-app-warning border-app-warning/20',
    red: 'bg-app-danger/10 text-app-danger border-app-danger/20',
    zinc: 'bg-app-inset text-app-muted border-app-line',
  };

  const Component = onClick ? 'button' : 'div';

  return (
    <Component
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold uppercase tracking-wide transition-all ${styles[variant]} ${onClick ? 'hover:bg-opacity-20 active:scale-95 cursor-pointer' : ''} ${className}`}
    >
      {icon && <span className="w-3 h-3 flex items-center justify-center">{icon}</span>}
      {label}
    </Component>
  );
};
