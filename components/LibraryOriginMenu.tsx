import React, { useState } from 'react';
import {
  IconArrowBarToDown as Input,
  IconCheck as Check,
  IconCube as Cube,
  IconPhotoFilled as Photo,
  IconStack2Filled as Stack,
  IconTagOff as TagOff,
} from '@tabler/icons-react';
import Tooltip from './StudioTooltip';
import { LibraryFilterMenu, type LibraryFilterResult } from './LibraryFilterMenu';
import { useLibraryViewCounts, type LibraryViewCounts } from './LibraryActiveFilters';
import type { LibraryFilters, LibraryOriginFilter } from '../hooks/useLibraryUrlState';
import { formatNumber, useT } from '../lib/i18n';
import type { MessageKey } from '../lib/i18n/en';

const ORIGINS = [
  {
    value: 'outputs',
    label: 'library.origin.outputs',
    tip: 'library.origin.outputsTip',
    Icon: Photo,
  },
  { value: 'input', label: 'library.origin.input', tip: 'library.origin.inputTip', Icon: Input },
  { value: 'all', label: 'library.origin.all', tip: 'library.origin.allTip', Icon: Stack },
] as const satisfies ReadonlyArray<{
  value: LibraryOriginFilter;
  label: MessageKey;
  tip: MessageKey;
  Icon: React.ElementType;
}>;

interface OriginMenuProps {
  /** The open scope: a workspace id or `@all`. */
  scopeKey: string;
  origin: LibraryOriginFilter;
  unorganized: boolean;
  models: boolean;
  /** Changes when the Library does. */
  revision: string;
  counts: LibraryViewCounts | null;
  result: LibraryFilterResult;
  onChange: (filters: Partial<LibraryFilters>) => void;
}

/** Which images the Library shows: outputs, inputs or both, and the two "only" filters. */
export function LibraryOriginMenu(props: OriginMenuProps) {
  const { origin, unorganized, models, result, onChange } = props;
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const current = ORIGINS.find((option) => option.value === origin) ?? ORIGINS[0];
  return (
    <LibraryFilterMenu
      title={t('library.origin.menu')}
      value={t(current.label)}
      icon={<current.Icon size={18} />}
      tip={t(current.tip)}
      // All hides nothing, so the key stays quiet.
      active={origin === 'input' || unorganized || models}
      open={open}
      onOpenChange={setOpen}
      result={result}
      onClear={() => onChange({ origin: 'outputs', unorganized: false, models: false })}
    >
      <OriginOptions {...props} />
    </LibraryFilterMenu>
  );
}

function OriginOptions({
  scopeKey,
  origin,
  unorganized,
  models,
  revision,
  counts: known,
  onChange,
}: OriginMenuProps) {
  const { t } = useT();
  const counts = useLibraryViewCounts(scopeKey, true, revision, known);
  const total: Record<LibraryOriginFilter, number | null> = {
    outputs: counts && counts.outputs,
    input: counts && Math.max(0, counts.all - counts.outputs),
    all: counts && counts.all,
  };
  return (
    <>
      <div role="group" aria-label={t('library.origin.label')} className="library-filter-group">
        {ORIGINS.map(({ value, label, tip, Icon }) => (
          <Tooltip key={value} content={t(tip)} position="right">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={origin === value}
              onClick={() => onChange({ origin: value })}
            >
              <Icon size={16} aria-hidden="true" />
              <span className="min-w-0 flex-1">{t(label)}</span>
              {total[value] !== null && (
                <span className="library-filter-count">{formatNumber(total[value])}</span>
              )}
            </button>
          </Tooltip>
        ))}
      </div>
      <div className="organization-menu-separator" />
      <div role="group" aria-label={t('library.origin.only')} className="library-filter-group">
        <OnlyOption
          label={t('library.unorganized')}
          tip={t('library.unorganizedTip')}
          icon={<TagOff size={16} aria-hidden="true" />}
          checked={unorganized}
          onChange={(next) => onChange({ unorganized: next })}
        />
        <OnlyOption
          label={t('library.models')}
          tip={t('library.modelsHint')}
          icon={<Cube size={16} aria-hidden="true" />}
          checked={models}
          onChange={(next) => onChange({ models: next })}
        />
      </div>
    </>
  );
}

function OnlyOption({
  label,
  tip,
  icon,
  checked,
  onChange,
}: {
  label: string;
  tip: string;
  icon: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Tooltip content={tip} position="right">
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
      >
        {icon}
        <span className="min-w-0 flex-1">{label}</span>
        {checked && <Check size={16} aria-hidden="true" />}
      </button>
    </Tooltip>
  );
}
