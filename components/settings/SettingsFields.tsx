import { useState, type ComponentProps, type KeyboardEvent } from 'react';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/Slider';

/** A slider that saves on release. While it moves it shows its value, and can preview it. */
export function SettingsSlider({
  value,
  format,
  onPreview,
  onSave,
  ...range
}: {
  'aria-label': string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (value: number) => string;
  onPreview?: (value: number) => void;
  onSave: (value: number) => void;
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? value;
  return (
    <>
      <Slider
        {...range}
        aria-valuetext={format(shown)}
        value={shown}
        onValueChange={(next) => {
          // Back at the start, nothing is saved, so the saved value shows again.
          setMoving(next === value ? null : next);
          onPreview?.(next);
        }}
        onValueCommit={(next) => {
          setMoving(null);
          onSave(Array.isArray(next) ? next[0] : (next as number));
        }}
      />
      <span className="settings-slider-value">{format(shown)}</span>
    </>
  );
}

/**
 * The text of a field while someone writes in it. It saves on Enter and on leaving the field, never
 * while it is not valid. Escape puts the saved text back.
 */
export function useFieldDraft(
  saved: string,
  onSave: (text: string) => void,
  isValid: (text: string) => boolean = () => true,
) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft === null || !isValid(draft)) return;
    setDraft(null);
    if (draft !== saved) onSave(draft);
  };
  return {
    text: draft ?? saved,
    discard: () => setDraft(null),
    field: {
      value: draft ?? saved,
      onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
      onBlur: save,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'Enter') save();
        if (event.key !== 'Escape' || draft === null || draft === saved) return;
        // Only the text goes back; the next Escape closes Settings.
        event.preventDefault();
        event.stopPropagation();
        setDraft(null);
      },
    },
  };
}

export function SettingsInput({
  value,
  onSave,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: string;
  onSave: (text: string) => void;
}) {
  const { field } = useFieldDraft(value, onSave);
  return <Input {...props} {...field} />;
}
