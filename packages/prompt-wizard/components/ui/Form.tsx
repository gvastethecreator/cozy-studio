import React, { useId } from 'react';
import {
  Select as CozySelect,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select';

interface LabelProps {
  label: string;
  icon?: React.ReactNode;
  className?: string;
  htmlFor?: string;
}

export const Label: React.FC<LabelProps> = ({ label, icon, className = '', htmlFor }) => (
  <label
    htmlFor={htmlFor}
    className={`wizard-field-label mb-1 flex items-center gap-2 ${className}`}
  >
    {icon && <span className="text-app-accent">{icon}</span>}
    {label}
  </label>
);

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  icon?: React.ReactNode;
  containerClassName?: string;
}

export const Input: React.FC<InputProps> = ({
  label,
  icon,
  className = '',
  containerClassName = '',
  id,
  ...props
}) => {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className={containerClassName}>
      {label && <Label label={label} icon={icon} htmlFor={fieldId} />}
      <input id={fieldId} className={`studio-field w-full ${className}`} {...props} />
    </div>
  );
};

export interface SelectOption {
  label: string;
  value: string | number;
  disabled?: boolean;
}

export interface SelectOptionGroup {
  label: string;
  options: SelectOption[];
}

interface SelectProps {
  label?: string;
  icon?: React.ReactNode;
  /** Flat options, listed before any groups. */
  options?: SelectOption[];
  groups?: SelectOptionGroup[];
  value: string | number;
  onValueChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
  containerClassName?: string;
}

// Base UI keeps an empty string for "no value", so an empty option travels under a stand-in.
const EMPTY_VALUE = '__empty__';
const toItemValue = (value: string | number) => (value === '' ? EMPTY_VALUE : String(value));

/** Cozy's Select, with the Wizard's label. Empty-string options are allowed. */
export const Select: React.FC<SelectProps> = ({
  label,
  icon,
  options = [],
  groups = [],
  value,
  onValueChange,
  id,
  disabled,
  'aria-label': ariaLabel,
  className = '',
  containerClassName = '',
}) => {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const all = [...options, ...groups.flatMap((group) => group.options)];
  const items = all.map((option) => ({ value: toItemValue(option.value), label: option.label }));
  const renderOption = (option: SelectOption) => (
    <SelectItem key={option.value} value={toItemValue(option.value)} disabled={option.disabled}>
      {option.label}
    </SelectItem>
  );
  return (
    <div className={containerClassName}>
      {label && <Label label={label} icon={icon} htmlFor={fieldId} />}
      <CozySelect<string>
        modal={false}
        value={toItemValue(value)}
        items={items}
        disabled={disabled}
        onValueChange={(next: string | null) => {
          if (next !== null) onValueChange(next === EMPTY_VALUE ? '' : next);
        }}
      >
        <SelectTrigger
          id={fieldId}
          aria-label={ariaLabel}
          className={`w-full text-[15px] ${className}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start">
          {options.map(renderOption)}
          {groups.map((group) => (
            <SelectGroup key={group.label}>
              <SelectLabel>{group.label}</SelectLabel>
              {group.options.map(renderOption)}
            </SelectGroup>
          ))}
        </SelectContent>
      </CozySelect>
    </div>
  );
};

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  icon?: React.ReactNode;
  containerClassName?: string;
}

export const Textarea: React.FC<TextareaProps> = ({
  label,
  icon,
  className = '',
  containerClassName = '',
  id,
  ...props
}) => {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className={`flex flex-col ${containerClassName}`}>
      {label && <Label label={label} icon={icon} htmlFor={fieldId} />}
      <textarea id={fieldId} className={`studio-field w-full ${className}`} {...props} />
    </div>
  );
};

interface RangeProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  icon?: React.ReactNode;
  valueDisplay?: string | number;
}

export const Range: React.FC<RangeProps> = ({
  label,
  icon,
  valueDisplay,
  className = '',
  id,
  ...props
}) => {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {label && <Label label={label} icon={icon} htmlFor={fieldId} />}
        {valueDisplay != null && (
          <output className="font-mono text-app-muted">{valueDisplay}</output>
        )}
      </div>
      <input id={fieldId} type="range" className={`w-full ${className}`} {...props} />
    </div>
  );
};

interface SwitchProps {
  label: string;
  icon?: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  description?: string;
}

export const Switch: React.FC<SwitchProps> = ({ label, icon, checked, onChange, description }) => (
  <label className="wizard-toggle">
    <span className="min-w-0">
      <span className="wizard-field-label flex items-center gap-2">
        {icon}
        {label}
      </span>
      {description && <span className="mt-1 block text-app-muted">{description}</span>}
    </span>
    <input
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  </label>
);

interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({ label, checked, onChange, className = '' }) => (
  <label className={`flex cursor-pointer items-center gap-2 ${className}`}>
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span>{label}</span>
  </label>
);
