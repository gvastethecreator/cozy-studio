import React from 'react';
import { IconLoader } from '../Icons';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'indigo' | 'emerald';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  icon?: React.ReactNode;
  loadingText?: string;
  className?: string;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  isLoading = false,
  icon,
  loadingText,
  children,
  className = '',
  disabled,
  ...props
}) => {
  const variants = {
    primary: 'studio-primary-control',
    secondary: 'studio-ghost-control',
    ghost: 'studio-ghost-control bg-transparent',
    danger: 'studio-ghost-control wizard-danger',
    indigo: 'studio-primary-control',
    emerald: 'studio-primary-control',
  };

  return (
    <button
      className={`${variants[variant]} ${size === 'lg' ? 'wizard-button-large' : ''} ${className}`}
      disabled={isLoading || disabled}
      {...props}
    >
      {isLoading ? (
        <>
          <IconLoader className="size-4 animate-spin" />
          {loadingText || children}
        </>
      ) : (
        <>
          {icon && <span className="shrink-0">{icon}</span>}
          {children}
        </>
      )}
    </button>
  );
};
