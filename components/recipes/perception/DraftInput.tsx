// A text field for a value that is saved without its outer spaces. The field keeps the space the
// person just typed, so the next word can follow it.
import React, { useState } from 'react';
import { Input } from '@/components/ui/input';

export function DraftInput({
  value,
  label,
  placeholder,
  maxLength,
  onChange,
}: {
  value: string;
  label: string;
  placeholder: string;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const shown = draft.trim() === value ? draft : value;
  return (
    <Input
      size="sm"
      value={shown}
      maxLength={maxLength}
      aria-label={label}
      placeholder={placeholder}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(event.target.value.trim());
      }}
    />
  );
}
