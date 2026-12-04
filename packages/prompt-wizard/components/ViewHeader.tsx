import React from 'react';

interface ViewHeaderProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  colorClass?: string; // e.g. 'brand', 'indigo', 'emerald', 'purple', 'pink', 'red'
}

export const ViewHeader: React.FC<ViewHeaderProps> = ({
  icon,
  title,
  subtitle,
  actions,
  colorClass,
}) => {
  return (
    <header className="studio-bar wizard-view-header">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <div
          className={`wizard-action-icon ${colorClass === 'red' ? 'wizard-danger' : ''}`}
          aria-hidden="true"
        >
          {React.isValidElement(icon)
            ? React.cloneElement(icon as React.ReactElement<{ className?: string }>, {
                className: 'h-5 w-5',
              })
            : icon}
        </div>
        <div className="min-w-0">
          <h2 className="wizard-section-title">{title}</h2>
          {subtitle && (
            <div className="mt-1 flex items-center gap-1.5 text-xs text-app-muted">{subtitle}</div>
          )}
        </div>
      </div>

      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
};
