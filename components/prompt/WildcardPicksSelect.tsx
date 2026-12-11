// How the wildcard tokens of the Create prompt pick for this run (ADR 0021): each image on its own,
// one pick for the whole batch, or one job per combination. Shown only while the prompt has
// wildcard syntax. The choice lasts for the open Create view; Settings keeps the default.
import { IconDice as Dice } from '@tabler/icons-react';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { useT } from '../../lib/i18n';
import type { WildcardMode } from '../../packages/shared/src/wildcards/types';
import Tooltip from '../StudioTooltip';

const MODES: WildcardMode[] = ['perImage', 'perBatch', 'everyCombination'];

export function WildcardPicksSelect({
  mode,
  defaultMode,
  onChange,
  className = '',
}: {
  /** The mode this run uses; null follows the Settings default. */
  mode: WildcardMode | null;
  defaultMode: WildcardMode;
  onChange: (mode: WildcardMode) => void;
  className?: string;
}) {
  const { t } = useT();
  const current = mode ?? defaultMode;
  return (
    <Tooltip content={t(`wildcards.picks.${current}Tip`)}>
      <div className={`create-wildcard-picks ${className}`}>
        <Select<string>
          modal={false}
          value={current}
          items={MODES.map((value) => ({ value, label: t(`wildcards.picks.${value}`) }))}
          onValueChange={(value: string | null) => {
            const next = MODES.find((candidate) => candidate === value);
            if (next) onChange(next);
          }}
        >
          <SelectTrigger
            aria-label={t('wildcards.picks.label', { mode: t(`wildcards.picks.${current}`) })}
            className="create-wildcard-picks-trigger"
          >
            <Dice width={14} height={14} aria-hidden="true" />
            <span>{t(`wildcards.picks.${current}`)}</span>
          </SelectTrigger>
          <SelectContent align="start">
            {MODES.map((value) => (
              <SelectItem key={value} value={value}>
                {t(`wildcards.picks.${value}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Tooltip>
  );
}
