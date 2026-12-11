import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CozyLoader as Loader2 } from '../CozyMascot';
import React, {
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  IconCheck as Check,
  IconChevronDown as ChevronDown,
  IconLockFilled as Lock,
  IconSearchFilled as Search,
  IconSparklesFilled as Sparkles,
  IconX as X,
} from '@tabler/icons-react';
import type { Attachment, ImageGenerationConfig } from '../../types';
import { useGenerationDraft } from '../../contexts/GenerationContext';
import { useWorkspaceState } from '../../contexts/WorkspaceContext';
import {
  buildCharacterLabParams,
  activateCharacterLabView,
  createCharacterLabViewDraft,
  getCharacterLabView,
  updateCharacterLabView,
  type CharacterLabViewDraft,
} from '../../lib/characterLabDraft';
import {
  CHARACTER_LAB_WORKFLOWS,
  getCharacterLabControls,
  resolveCharacterLabOutputBackground,
  type CharacterLabControl,
} from '../../lib/characterLabWorkflows';
import { buildCharacterLabPrompt } from '../../lib/recipeModules/characterLab';
import {
  characterLabActions,
  characterLabCategories,
  characterLabGlobalOptions,
  characterLabIconAtlas,
  characterLabIconAtlasSize,
  characterLabModes,
  characterLabOptionCounts,
  characterLabOptionIconAtlas,
  getCharacterLabIconFrame,
  getCharacterLabOptionIconFrame,
  getFirstReadyCharacterLabAction,
  type CharacterLabAction,
  type CharacterLabModeId,
} from '../../lib/characterLabView';
import { resolveRecipeAlias, type RecipeAliasId } from '../../lib/recipeAliases';
import { normalizeImageGenRatio, ratioOptions } from '../../utils/imageGenSizing';
import { RatioGlyph } from '../RatioGlyph';
import { RatioPicker } from '../RatioPicker';
import { readAsDataUrl } from '../../utils/fileUtils';
import {
  RecipeControls,
  useWorkflowPrompt,
  RecipePrimaryAction,
  RecipeOptionsPanel,
  RecipeResults,
} from './RecipeWorkbenchContext';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { RecipeLayout } from './RecipeLayout';
import { t, useT, type TranslationKey } from '../../lib/i18n';
import { recipeOptionLabel } from '../../lib/recipeOptionLabels';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select';

interface CharacterLabRecipeProps {
  recipeAliasId?: RecipeAliasId | null;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: {
      preventModal?: boolean;
      useCurrentAttachments?: boolean;
    },
  ) => void;
  isGenerating: boolean;
}

const MODE_ICON_IDS: Record<CharacterLabModeId, string> = {
  poses: 'poses:front',
  spritesheets: 'spritesheets:walk',
  motion: 'motion:motion_idle',
  scenes: 'scenes:char_home',
  special: 'special:turnaround_sheet',
  effects: 'effects:zoom_out_fill',
  profile: 'profile:basic-info',
};

const SELECTED_INPUT_PREVIEW_SLOT_IDS = [
  'source-preview',
  'reference-preview-1',
  'reference-preview-2',
  'reference-preview-3',
] as const;

const ACCENT_CLASSES: Record<string, { text: string; border: string; bg: string; soft: string }> = {
  amber: {
    text: 'text-[color:var(--wb-warning)] ',
    border: 'border-amber-500/35',
    bg: 'bg-amber-500',
    soft: 'bg-amber-500/10',
  },
  orange: {
    text: 'text-orange-300',
    border: 'border-orange-500/35',
    bg: 'bg-orange-500',
    soft: 'bg-orange-500/10',
  },
  blue: {
    text: 'text-blue-300',
    border: 'border-blue-500/35',
    bg: 'bg-blue-500',
    soft: 'bg-blue-500/10',
  },
  cyan: {
    text: 'text-cyan-300',
    border: 'border-cyan-500/35',
    bg: 'bg-cyan-500',
    soft: 'bg-cyan-500/10',
  },
  emerald: {
    text: 'text-[color:var(--wb-success)] ',
    border: 'border-emerald-500/35',
    bg: 'bg-emerald-500',
    soft: 'bg-emerald-500/10',
  },
  green: {
    text: 'text-green-300',
    border: 'border-green-500/35',
    bg: 'bg-green-500',
    soft: 'bg-green-500/10',
  },
  indigo: {
    text: 'text-indigo-300',
    border: 'border-indigo-500/35',
    bg: 'bg-indigo-500',
    soft: 'bg-indigo-500/10',
  },
  pink: {
    text: 'text-pink-300',
    border: 'border-pink-500/35',
    bg: 'bg-pink-500',
    soft: 'bg-pink-500/10',
  },
  purple: {
    text: 'text-purple-300',
    border: 'border-purple-500/35',
    bg: 'bg-purple-500',
    soft: 'bg-purple-500/10',
  },
  red: {
    text: 'text-[color:var(--wb-danger)] ',
    border: 'border-red-500/40',
    bg: 'bg-red-500',
    soft: 'bg-red-500/10',
  },
  teal: {
    text: 'text-teal-300',
    border: 'border-teal-500/35',
    bg: 'bg-teal-500',
    soft: 'bg-teal-500/10',
  },
  yellow: {
    text: 'text-yellow-300',
    border: 'border-yellow-500/35',
    bg: 'bg-yellow-500',
    soft: 'bg-yellow-500/10',
  },
  zinc: {
    text: 'text-[color:var(--wb-ink)]',
    border: 'border-[color:var(--wb-line)]',
    bg: 'bg-zinc-500',
    soft: 'bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)]',
  },
};

const ATLAS_WIDTH = characterLabIconAtlasSize.width;
const ATLAS_HEIGHT = characterLabIconAtlasSize.height;
const FIRST_READY_ACTION = getFirstReadyCharacterLabAction();
const sourceRequiredMessage = () => t('recipe.characterLab.sourceRequiredMessage');

function getAccent(accent: string) {
  return ACCENT_CLASSES[accent] ?? ACCENT_CLASSES.zinc;
}

const CharacterLabIcon = memo(function CharacterLabIcon({
  id,
  size = 18,
}: {
  id: string;
  size?: number;
}) {
  const frame = getCharacterLabIconFrame(id);
  if (!frame) return <Sparkles width={size} height={size} aria-hidden="true" />;

  const scale = size / characterLabIconAtlas.cellSize;
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 bg-no-repeat align-middle"
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${characterLabIconAtlas.url})`,
        backgroundPosition: `${-frame.x * scale}px ${-frame.y * scale}px`,
        backgroundSize: `${ATLAS_WIDTH * scale}px ${ATLAS_HEIGHT * scale}px`,
      }}
    />
  );
});

function CharacterLabOptionIcon({
  id,
  fallbackId,
  size = 22,
}: {
  id: string;
  fallbackId: string;
  size?: number;
}) {
  const frame = getCharacterLabOptionIconFrame(id);
  if (!frame) return <CharacterLabIcon id={fallbackId} size={size} />;

  const scale = size / characterLabOptionIconAtlas.cellSize;
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 bg-no-repeat align-middle"
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${characterLabOptionIconAtlas.url})`,
        backgroundPosition: `${-frame.x * scale}px ${-frame.y * scale}px`,
        backgroundSize: `${characterLabOptionIconAtlas.width * scale}px ${
          characterLabOptionIconAtlas.height * scale
        }px`,
      }}
    />
  );
}

function normalizeSearch(value: string) {
  return value.trim().toLowerCase();
}

function actionMatches(action: CharacterLabAction, query: string) {
  if (!query) return true;
  return [action.label, action.category, action.prompt, action.mode, action.sourceId]
    .join(' ')
    .toLowerCase()
    .includes(query);
}

async function readAttachments(files: File[]) {
  return Promise.all(
    files.map(async (file): Promise<Attachment> => ({
      id: `character-lab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      dataUrl: await readAsDataUrl(file),
      strength: 0.5,
    })),
  );
}

type SelectFieldKind = 'body' | 'clothing' | 'expression' | 'ratio' | 'style';

const FIELD_ICON_IDS: Record<SelectFieldKind, string> = {
  body: 'special:anatomy_sheet',
  clothing: 'special:outfit_variations',
  expression: 'poses:expressions',
  ratio: 'effects:cinematic_wide',
  style: 'special:sticker_sheet',
};

const ASPECT_RATIO_GROUP_LABELS: Record<string, TranslationKey> = {
  Square: 'recipe.characterLab.ratioGroup.square',
  Landscape: 'recipe.characterLab.ratioGroup.landscape',
  Portrait: 'recipe.characterLab.ratioGroup.portrait',
  Flexible: 'recipe.characterLab.ratioGroup.flexible',
};

function getAspectRatioGroup(option: string) {
  const group = characterLabGlobalOptions.aspectRatios.find((item) =>
    (item.ratios as readonly string[]).includes(option),
  );
  const label = group?.label ?? 'Flexible';
  const key = ASPECT_RATIO_GROUP_LABELS[label];
  return key ? t(key) : label;
}

const OPTION_FIELD_BY_KIND: Record<
  SelectFieldKind,
  'body-type' | 'clothing' | 'expression' | 'aspect-ratio' | 'style'
> = {
  body: 'body-type',
  clothing: 'clothing',
  expression: 'expression',
  ratio: 'aspect-ratio',
  style: 'style',
};

function slugifyOption(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

function getOptionIconId(kind: SelectFieldKind, option: string) {
  const optionText = getDropdownOptionText(kind, option);
  const slugSource = kind === 'style' ? optionText.primary : option;
  return `option:${OPTION_FIELD_BY_KIND[kind]}:${slugifyOption(slugSource)}`;
}

function getDropdownOptionIcon(kind: SelectFieldKind, option: string) {
  const value = option.toLowerCase();

  if (kind === 'expression') {
    if (value.includes('happy') || value.includes('joyful')) return 'poses:cheering';
    if (value.includes('sad') || value.includes('worried')) return 'poses:reaction_scared';
    if (value.includes('angry') || value.includes('annoyed')) return 'poses:action_fighting';
    if (value.includes('surprised') || value.includes('scared')) return 'spritesheets:shocked';
    if (value.includes('determined') || value.includes('confident')) return 'poses:victory_pose';
    if (value.includes('sarcastic') || value.includes('smug')) return 'poses:smirking';
    if (value.includes('shy') || value.includes('timid')) return 'poses:thinking';
    if (value.includes('exhausted')) return 'spritesheets:tired';
    if (value.includes('flirty')) return 'poses:interaction_waving';
    return 'poses:front';
  }

  if (kind === 'ratio') {
    if (option === '1:1') return 'effects:bg_grid';
    if (['21:9', '16:9', '4:3', '3:2'].includes(option)) return 'effects:cinematic_wide';
    if (['9:16', '3:4', '2:3', '4:5'].includes(option)) return 'special:tarot_card';
    return 'effects:zoom_out_fill';
  }

  if (kind === 'body') {
    if (value.includes('preserve')) return 'poses:front';
    if (value.includes('thin')) return 'poses:left';
    if (value.includes('skeletal') || value.includes('emaciated')) return 'special:skeleton_sheet';
    if (value.includes('heavier') || value.includes('obese')) return 'poses:blocking';
    if (value.includes('athletic') || value.includes('lean')) return 'poses:action_running';
    if (value.includes('stocky') || value.includes('burly')) return 'poses:action_fighting';
    if (value.includes('muscle')) return 'special:anatomy_sheet';
    return 'poses:front';
  }

  if (kind === 'clothing') {
    if (value.includes('preserve')) return 'control:source';
    if (value.includes('armor') || value.includes('knight') || value.includes('plate')) {
      return 'special:weapon_sheet';
    }
    if (value.includes('wizard') || value.includes('robe') || value.includes('sage')) {
      return 'poses:action_spellcasting';
    }
    if (value.includes('rogue') || value.includes('leather')) return 'poses:action_sneaking';
    if (value.includes('bard') || value.includes('jester')) return 'poses:cheering';
    if (value.includes('cyber') || value.includes('android')) return 'special:transform_cybernetic';
    if (value.includes('space') || value.includes('galactic') || value.includes('starship')) {
      return 'scenes:space_station';
    }
    if (value.includes('steampunk')) return 'scenes:steampunk_workshop';
    if (value.includes('royal') || value.includes('king')) return 'scenes:throne_room';
    if (value.includes('vampire') || value.includes('necromancer')) return 'special:transform_evil';
    if (value.includes('desert') || value.includes('nomad')) return 'scenes:desert_oasis';
    return 'special:outfit_variations';
  }

  if (value.includes('preserve')) return 'control:source';
  if (value.includes('anime') || value.includes('manga')) return 'special:sticker_sheet';
  if (value.includes('horror') || value.includes('noir')) return 'effects:day_night';
  if (value.includes('comic') || value.includes('graphic novel')) return 'special:rpg_card';
  if (value.includes('chibi')) return 'special:plastic_toy';
  if (value.includes('pixel')) return 'special:pixel_art_portrait';
  if (value.includes('voxel')) return 'special:collectible_figurine';
  if (value.includes('vector') || value.includes('flat')) return 'effects:bg_pattern';
  if (value.includes('watercolor') || value.includes('painterly') || value.includes('oil')) {
    return 'scenes:art_museum';
  }
  if (value.includes('cyber') || value.includes('sci-fi') || value.includes('mecha')) {
    return 'special:transform_cybernetic';
  }
  if (value.includes('fantasy') || value.includes('ghibli')) return 'scenes:world_tree';
  return FIELD_ICON_IDS.style;
}

function getDropdownOptionText(kind: SelectFieldKind, option: string) {
  if (!option)
    return {
      primary: t('recipe.characterLab.followAction'),
      detail: t('recipe.characterLab.followActionDetail'),
    };
  if (kind === 'ratio') {
    return {
      primary: option,
      detail: getAspectRatioGroup(option),
    };
  }

  const separator = option.indexOf(': ');
  if (separator === -1) {
    return {
      primary: option,
      detail:
        kind === 'body' || kind === 'expression'
          ? t('recipe.characterLab.characterControl')
          : t('recipe.characterLab.presetOption'),
    };
  }

  return {
    primary: option.slice(0, separator),
    detail: option.slice(separator + 2),
  };
}

function SelectField({
  label,
  fieldName,
  value,
  options,
  onChange,
  kind,
  className = '',
}: {
  label: string;
  fieldName: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  kind: SelectFieldKind;
  className?: string;
}) {
  const labelId = useId();
  if (kind === 'ratio') {
    return (
      <div className={`relative flex min-w-0 flex-col gap-1.5 ${className}`}>
        <span
          id={labelId}
          className="text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-muted)]"
        >
          {label}
        </span>
        <input type="hidden" name={fieldName} value={value} />
        <RatioPicker
          value={value}
          ratios={ratioOptions(options)}
          onValueChange={onChange}
          aria-label={`${label}: ${value}`}
          className="character-lab-control-card min-h-(--control-height-lg) w-full justify-start px-2.5 py-2"
        >
          <RatioGlyph ratio={value} maxWidth={30} maxHeight={26} />
          <span className="min-w-0 flex-1 text-left">
            <span className="block truncate text-[15px] font-semibold leading-tight tabular-nums text-[color:var(--wb-ink)]">
              {value}
            </span>
            <span className="mt-0.5 block truncate text-[length:var(--wbp-label)] font-bold leading-tight text-[color:var(--wb-dim)]">
              {getAspectRatioGroup(value)}
            </span>
          </span>
        </RatioPicker>
      </div>
    );
  }
  const selectedText = getDropdownOptionText(kind, value);
  const selectedIconId = getOptionIconId(kind, value);
  const fallbackIconId = FIELD_ICON_IDS[kind];

  return (
    <div className={`relative flex min-w-0 flex-col gap-1.5 ${className}`}>
      <span
        id={labelId}
        className="text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-muted)]"
      >
        {label}
      </span>
      <input type="hidden" name={fieldName} value={value} />
      <Select<string>
        value={value}
        modal={false}
        onValueChange={(next: string | null) => {
          if (next !== null) onChange(next);
        }}
        items={options.map((option) => ({
          value: option,
          label: getDropdownOptionText(kind, option).primary,
        }))}
      >
        <SelectTrigger
          aria-labelledby={labelId}
          name={fieldName}
          data-tooltip={`${selectedText.primary}: ${selectedText.detail}`}
          className="character-lab-control-card flex min-h-(--control-height-lg) w-full min-w-0 items-center gap-3 px-2.5 py-2 text-left"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color:var(--wb-canvas)]">
            <CharacterLabOptionIcon id={selectedIconId} fallbackId={fallbackIconId} size={27} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-semibold leading-tight text-[color:var(--wb-ink)]">
              {selectedText.primary}
            </span>
            <span className="mt-0.5 block truncate text-[length:var(--wbp-label)] font-bold leading-tight text-[color:var(--wb-dim)]">
              {selectedText.detail}
            </span>
          </span>
        </SelectTrigger>
        <SelectContent
          align="start"
          aria-labelledby={labelId}
          className="min-w-[280px] max-h-64 overflow-y-auto"
        >
          {options.map((option) => {
            const selected = option === value;
            const optionText = getDropdownOptionText(kind, option);
            const optionIconId = getOptionIconId(kind, option);

            return (
              <SelectItem
                key={option}
                value={option}
                label={optionText.primary}
                className={`min-h-(--control-height-lg) gap-3 pl-8 py-2 ${selected ? 'bg-accent-tint text-foreground' : ''}`}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color:var(--wb-canvas)]">
                  <CharacterLabOptionIcon id={optionIconId} fallbackId={fallbackIconId} size={24} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[length:var(--wbp-label)] font-semibold leading-tight">
                    {optionText.primary}
                  </span>
                  <span className="mt-0.5 block truncate text-[length:var(--wbp-label)] font-bold leading-tight text-[color:var(--wb-dim)]">
                    {optionText.detail}
                  </span>
                </span>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </div>
  );
}

interface PreviewOptionItem {
  label: string;
  value: string;
  detail: string;
  iconId: string;
  fallbackIconId: string;
}

function PreviewOptionCard({
  item,
  prominent = false,
}: {
  item: PreviewOptionItem;
  prominent?: boolean;
}) {
  return (
    <div
      className={`character-lab-preview-option group flex h-full min-h-[132px] min-w-0 flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 shadow-[0_12px_26px_rgba(0,0,0,0.22)] transition-[border-color,background-color,transform] duration-200 motion-safe:hover:-translate-y-0.5 hover:border-[color:var(--wb-border)] hover:bg-[color:color-mix(in_srgb,var(--wb-ink)_5%,transparent)] ${
        prominent ? 'sm:col-span-2 xl:col-span-1' : ''
      }`}
    >
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[var(--wb-radius)] bg-[color:var(--wb-canvas)]">
        <CharacterLabOptionIcon id={item.iconId} fallbackId={item.fallbackIconId} size={64} />
        <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/[0.06]" />
        <span className="absolute left-1.5 top-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wba-bg)_72%,#000)] px-1.5 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          {item.label}
        </span>
      </div>
      <div className="min-w-0 shrink-0 px-0.5 pt-1.5">
        <div className="line-clamp-1 text-[length:var(--wbp-label)] font-semibold leading-tight text-[color:var(--wb-ink)]">
          {item.value}
        </div>
        <div className="mt-0.5 line-clamp-1 text-[length:var(--wbp-label)] font-bold leading-tight text-[color:var(--wb-dim)]">
          {item.detail}
        </div>
      </div>
    </div>
  );
}

function AttachmentSetupSlot({
  kind,
  attachment,
  label,
  disabled = false,
  onClick,
  onDrop,
  onRemove,
}: {
  kind: 'source' | 'reference';
  attachment: Attachment | null;
  label: string;
  disabled?: boolean;
  onClick: () => void;
  onDrop?: (files: File[]) => void;
  onRemove?: () => void;
}) {
  const isSource = kind === 'source';

  return (
    <div
      className={`group relative min-w-0 overflow-hidden rounded-[var(--wb-radius)] border bg-[color:var(--wb-well)] transition-[border-color,opacity] duration-150 ${
        attachment ? 'border-[color:var(--wb-line)]' : 'border-dashed border-[color:var(--wb-line)]'
      } ${disabled ? 'opacity-45' : 'hover:border-[color:var(--wb-border)]'}`}
    >
      <Button
        variant="ghost"
        type="button"
        disabled={disabled}
        onClick={onClick}
        onDragOver={(event) => {
          if (disabled || !onDrop) return;
          event.preventDefault();
        }}
        onDrop={(event) => {
          if (disabled || !onDrop) return;
          event.preventDefault();
          onDrop(Array.from(event.dataTransfer.files));
        }}
        aria-label={attachment ? `${label} attached` : `Add ${label}`}
        className="relative flex aspect-[4/5] w-full min-w-0 flex-col items-center justify-center overflow-hidden text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wb-panel)] disabled:cursor-not-allowed"
      >
        {attachment ? (
          <img
            src={attachment.dataUrl}
            alt={isSource ? 'Principal character source' : `${label} reference`}
            className="size-full object-cover outline outline-1 -outline-offset-1 outline-white/10 transition-transform duration-200 group-hover:scale-[1.025]"
          />
        ) : (
          <>
            <CharacterLabIcon id={isSource ? 'control:source' : 'control:reference'} size={42} />
            <span className="mt-1 max-w-full px-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-dim)]">
              {isSource ? 'Main' : 'Ref'}
            </span>
          </>
        )}
        <span className="absolute bottom-1 left-1 rounded-[var(--wb-radius)] bg-[color:var(--wb-popover)] px-1.5 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {label}
        </span>
      </Button>

      {attachment && onRemove && (
        <Button
          variant="ghost"
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          aria-label={`Remove ${label}`}
          className="absolute right-1 top-1 rounded-[var(--wb-radius)] bg-[color:var(--wb-popover)] p-1 text-[color:var(--wb-ink)] opacity-100 pointer-fine:opacity-0 transition-[opacity,color] duration-150 hover:text-[color:var(--wb-danger)]  group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)]"
        >
          <X width={11} height={11} />
        </Button>
      )}
    </div>
  );
}

function SourcePreviewCard({ source }: { source: Attachment | null }) {
  return (
    <div className="character-lab-preview-option group flex h-full min-h-[180px] flex-col rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 shadow-[0_16px_36px_rgba(0,0,0,0.28)] transition-[border-color,background-color] duration-200 hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)]">
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-black">
        {source ? (
          <img
            src={source.dataUrl}
            alt="Selected character source"
            className="size-full object-contain p-1 outline outline-1 -outline-offset-1 outline-white/10 transition-transform duration-300 group-hover:scale-[1.025]"
          />
        ) : (
          <CharacterLabIcon id="control:source" size={76} />
        )}
        <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/[0.06]" />
        <span className="absolute left-3 top-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:color-mix(in_srgb,var(--wba-bg)_72%,#000)] px-2 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
          Source Image
        </span>
      </div>
      <div className="min-w-0 px-0.5 pt-1.5">
        <div className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {source ? 'Source Attached' : 'Prompt Guided'}
        </div>
        <div className="mt-0.5 truncate text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          {source?.name ?? 'No image source'}
        </div>
      </div>
    </div>
  );
}

const CharacterLabActionCard = memo(function CharacterLabActionCard({
  action,
  selected,
  onSelect,
}: {
  action: CharacterLabAction;
  selected: boolean;
  onSelect: (action: CharacterLabAction) => void;
}) {
  useT();
  const accent = getAccent(action.accent);
  const locked = action.capability !== 'ready';

  return (
    <Button
      variant="ghost"
      type="button"
      onClick={() => onSelect(action)}
      data-tooltip={action.label}
      className={`character-lab-action-card group relative flex aspect-[5/6] min-h-[132px] w-full min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border p-1.5 text-left shadow-[0_10px_22px_rgba(0,0,0,0.22)] transition-[background-color,border-color,color,opacity,transform] duration-150 motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wb-panel)] ${
        selected
          ? `${accent.border} ${accent.soft} text-[color:var(--wb-ink)] ring-1 ring-inset ring-white/10`
          : 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-muted)] hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] hover:text-[color:var(--wb-ink)]'
      }`}
    >
      <span className="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-[var(--wb-radius)] bg-[color:var(--wb-canvas)]">
        <CharacterLabIcon id={action.id} size={58} />
        <span className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/[0.06]" />
        {selected && (
          <span
            className={`absolute left-2 top-2 rounded-[var(--wb-radius)] border bg-[color:color-mix(in_srgb,var(--wba-bg)_72%,#000)] px-1.5 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal ${accent.border} ${accent.text}`}
          >
            {t('recipe.characterLab.selected')}
          </span>
        )}
      </span>
      <span className="min-w-0 shrink-0 px-1 pb-1 pt-1">
        <span className="line-clamp-1 text-[length:var(--wbp-label)] font-semibold leading-tight text-pretty">
          {action.label}
        </span>
        <span
          className={`mt-0.5 line-clamp-2 text-[length:var(--wbp-label)] font-semibold leading-snug text-pretty ${
            selected
              ? 'text-[color:var(--wb-ink)]/85'
              : 'text-[color:var(--wb-muted)] group-hover:text-[color:var(--wb-muted)]'
          }`}
        >
          {action.category} ·{' '}
          {action.mediaType === 'image'
            ? t('recipe.characterLab.imageActionDetail')
            : action.mediaType}
        </span>
        <span
          className={`mt-0.5 block truncate text-[length:var(--wbp-label)] font-semibold tracking-normal ${selected ? accent.text : 'text-[color:var(--wb-dim)]'}`}
        >
          {action.capability !== 'ready'
            ? t('recipe.characterLab.notYetAvailable')
            : CHARACTER_LAB_WORKFLOWS[action.mode].requiresSource
              ? t('recipe.characterLab.sourceImageRequired')
              : t('recipe.characterLab.promptOrReference')}
        </span>
      </span>
      {locked && (
        <span className="absolute right-2 top-2 rounded-[var(--wb-radius)] bg-[color:var(--wb-popover)] p-1 text-[color:var(--wb-muted)]">
          <Lock width={10} height={10} aria-hidden="true" />
        </span>
      )}
    </Button>
  );
});

function describeCharacterSource(
  source: boolean,
  sourceRequired: boolean,
  hasCharacterBrief: boolean,
) {
  const sourceLabel = source
    ? t('recipe.characterLab.sourceLocked')
    : sourceRequired
      ? t('recipe.characterLab.sourceRequired')
      : t('recipe.characterLab.promptGuided');
  const workflowStateTitle = source
    ? 'Reference attached'
    : sourceRequired
      ? 'Source Image Required'
      : hasCharacterBrief
        ? 'Brief Ready'
        : 'Start With Source Or Brief';
  const workflowStateCopy = source
    ? 'Identity source is loaded for the selected action.'
    : sourceRequired
      ? sourceRequiredMessage()
      : hasCharacterBrief
        ? 'Prompt-guided generation will use your character brief.'
        : 'Prompt-guided works now; a source image improves identity consistency.';

  return { sourceLabel, workflowStateTitle, workflowStateCopy };
}

function useCharacterActionCatalog(selectedMode: CharacterLabModeId) {
  const [search, setSearch] = useState('');
  const selectedModeActions = characterLabActions.filter((action) => action.mode === selectedMode);
  const selectedModeReadyActions = selectedModeActions.filter(
    (action) => action.capability === 'ready',
  );
  const filteredCategoryGroups = useMemo(() => {
    const query = normalizeSearch(search);
    return characterLabCategories
      .filter((category) => category.mode === selectedMode)
      .map((category) => ({
        category,
        actions: characterLabActions.filter(
          (action) =>
            action.mode === selectedMode &&
            action.category === category.label &&
            actionMatches(action, query),
        ),
      }))
      .filter((group) => group.actions.length > 0);
  }, [search, selectedMode]);

  return {
    search,
    setSearch,
    filteredCategoryGroups,
    selectedModeActions,
    selectedModeReadyActions,
  };
}

function describeCharacterCapability(
  capability: CharacterLabAction['capability'],
  sourceRequired: boolean,
  providerBlock: string | null,
) {
  const isReady = capability === 'ready' && !sourceRequired && !providerBlock;
  const capabilityLabel =
    capability === 'ready'
      ? sourceRequired
        ? t('recipe.characterLab.needsSource')
        : providerBlock
          ? t('characterLab.notReady')
          : t('recipe.characterLab.ready')
      : capability === 'planned-video'
        ? t('recipe.characterLab.videoPlanned')
        : capability === 'planned-live'
          ? t('recipe.characterLab.livePlanned')
          : t('recipe.characterLab.analysisPlanned');
  const unavailableMessage =
    capability === 'ready'
      ? ''
      : capability === 'planned-video'
        ? t('recipe.characterLab.videoUnavailable')
        : capability === 'planned-live'
          ? t('recipe.characterLab.liveUnavailable')
          : t('recipe.characterLab.analysisUnavailable');
  return { capabilityLabel, isReady, unavailableMessage };
}

function useCharacterLabRecipeSessionController({
  recipeAliasId = null,
  config,
  updateConfig,
  onGenerate,
  isGenerating,
  setConfig,
}: CharacterLabRecipeProps & {
  setConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
}) {
  useT();
  const [actionBrowserOpen, setActionBrowserOpen] = useState(false);
  const actionToggleRef = useRef<HTMLButtonElement>(null);
  const aliasMode = resolveRecipeAlias(recipeAliasId)?.characterLabMode;
  const { draft, mode: selectedMode, view } = getCharacterLabView(config, aliasMode);
  const workflow = CHARACTER_LAB_WORKFLOWS[selectedMode];
  const selectedActionId = view.actionId;
  const { style, clothing, bodyType, expression, backgroundColor, labAspectRatio } = view;
  const subject = draft.subject;
  const {
    search,
    setSearch,
    filteredCategoryGroups,
    selectedModeActions,
    selectedModeReadyActions,
  } = useCharacterActionCatalog(selectedMode);
  const [capabilityNotice, setCapabilityNotice] = useState('');
  const providerBlock = useContext(RecipeWorkbenchContext).generateBlock ?? null;

  const patchView = useCallback(
    (patch: Partial<CharacterLabViewDraft>) =>
      setConfig((current) => updateCharacterLabView(current, selectedMode, patch)),
    [selectedMode, setConfig],
  );
  const setSubject = useCallback(
    (value: string) =>
      setConfig((current) => updateCharacterLabView(current, selectedMode, {}, value)),
    [selectedMode, setConfig],
  );
  useWorkflowPrompt({
    value: view.prompt,
    onChange: (prompt) => patchView({ prompt }),
    label: t('recipe.characterLab.additionalInstructions'),
    placeholder: t('recipe.characterLab.additionalInstructionsPlaceholder'),
  });
  const sourceInputRef = useRef<HTMLInputElement>(null);
  const referenceInputRef = useRef<HTMLInputElement>(null);

  const source = config.attachments[0] ?? null;
  const references = config.attachments.slice(1, 4);
  const selectedAction =
    characterLabActions.find((action) => action.id === selectedActionId) ?? FIRST_READY_ACTION;
  const selectedAccent = getAccent(selectedAction.accent);
  const selectedModeMeta =
    characterLabModes.find((mode) => mode.id === selectedMode) ?? characterLabModes[0];
  const hasCharacterBrief = subject.trim().length > 0;
  const sourceRequired = workflow.requiresSource && !source;
  const { sourceLabel, workflowStateTitle, workflowStateCopy } = describeCharacterSource(
    Boolean(source),
    sourceRequired,
    hasCharacterBrief,
  );

  const promptOptions = useMemo(
    () => ({
      subject,
      style,
      clothing,
      bodyType,
      expression,
      backgroundColor,
      labAspectRatio,
      additionalPrompt: view.prompt,
      outputBackground: config.outputBackground,
      referencesCount: references.length,
      hasSource: Boolean(source),
    }),
    [
      config.outputBackground,
      view.prompt,
      backgroundColor,
      bodyType,
      clothing,
      expression,
      labAspectRatio,
      references.length,
      source,
      style,
      subject,
    ],
  );

  const buildRecipeParamsForAction = (action: CharacterLabAction) =>
    buildCharacterLabParams(
      action.mode,
      { ...view, actionId: action.id },
      subject,
      config.attachments.length,
    );

  const selectedPrompt = useMemo(
    () => buildCharacterLabPrompt(selectedAction, promptOptions),
    [promptOptions, selectedAction],
  );

  const selectedActionSummary = useMemo(
    () =>
      [
        selectedAction.category,
        selectedAction.mediaType,
        selectedAction.frames ? `${selectedAction.frames} frames` : null,
      ]
        .filter(Boolean)
        .join(' / '),
    [selectedAction],
  );

  const { capabilityLabel, isReady, unavailableMessage } = describeCharacterCapability(
    selectedAction.capability,
    sourceRequired,
    providerBlock,
  );
  const previewControlItems = useMemo(
    () =>
      (
        [
          ['Expression', 'expression', expression],
          ['Ratio', 'ratio', labAspectRatio],
          ['Style', 'style', style],
          ['Clothing', 'clothing', clothing],
          ['Body', 'body', bodyType],
        ] as const
      ).map(([label, kind, option]) => {
        const optionText = getDropdownOptionText(kind, option);
        const iconId = getOptionIconId(kind, option);
        return {
          label,
          value: optionText.primary,
          detail: optionText.detail,
          iconId,
          fallbackIconId: getDropdownOptionIcon(kind, option),
        };
      }),
    [bodyType, clothing, expression, labAspectRatio, style],
  );

  const setAction = useCallback(
    (action: CharacterLabAction) => {
      setConfig((current) => updateCharacterLabView(current, action.mode, { actionId: action.id }));
      setSearch('');
      setCapabilityNotice('');
    },
    [setConfig, setSearch],
  );

  const handleSourceFiles = async (files: File[]) => {
    const next = (
      await readAttachments(files.filter((file) => file.type.startsWith('image/')))
    ).slice(0, 1);
    if (next[0]) updateConfig('attachments', [next[0], ...references]);
  };

  const handleReferenceFiles = async (files: File[]) => {
    if (!source) {
      setCapabilityNotice(t('recipe.characterLab.addSourceFirst'));
      return;
    }

    const next = (
      await readAttachments(files.filter((file) => file.type.startsWith('image/')))
    ).slice(0, Math.max(0, 3 - references.length));
    if (next.length > 0)
      updateConfig('attachments', [...(source ? [source] : []), ...references, ...next]);
  };

  const clearSource = () => updateConfig('attachments', []);
  const removeReference = (index: number) =>
    updateConfig('attachments', [
      ...(source ? [source] : []),
      ...references.filter((_, i) => i !== index),
    ]);

  const getBlockedNotice = (action: CharacterLabAction) => {
    if (action.capability === 'planned-video') {
      return t('recipe.characterLab.motionUnavailable');
    }
    if (action.capability !== 'ready') {
      return t('recipe.characterLab.profileUnavailable');
    }
    if (CHARACTER_LAB_WORKFLOWS[action.mode].requiresSource && !source)
      return sourceRequiredMessage();
    return providerBlock ?? '';
  };

  const dispatchAction = (action: CharacterLabAction, batchCount: number) => {
    const prompt = buildCharacterLabPrompt(action, promptOptions);
    onGenerate(
      prompt,
      {
        recipeId: 'character-lab',
        recipeParams: buildRecipeParamsForAction(action),
        prompt,
        batchCount,
        aspectRatio: normalizeImageGenRatio(labAspectRatio),
        outputBackground: resolveCharacterLabOutputBackground(action.id, config.outputBackground),
        attachments: config.attachments.slice(0, 4),
      },
      { preventModal: true, useCurrentAttachments: true },
    );
  };

  const runAction = (action: CharacterLabAction) => {
    setAction(action);
    const notice = getBlockedNotice(action);
    if (notice) {
      setCapabilityNotice(notice);
      return;
    }
    dispatchAction(action, config.batchCount);
  };

  /** One job per action, so each result carries its own action prompt and catalog params. */
  const runCategoryBatch = (actions: CharacterLabAction[]) => {
    const batchActions = actions
      .filter((action) => action.capability === 'ready' && action.batchRecommended)
      .slice(0, 8);
    if (!batchActions[0]) return;
    setAction(batchActions[0]);
    const notice = getBlockedNotice(batchActions[0]);
    if (notice) {
      setCapabilityNotice(notice);
      return;
    }
    for (const action of batchActions) dispatchAction(action, 1);
  };

  const allowedControls = getCharacterLabControls({
    mode: selectedMode,
    actionId: selectedAction.id,
    category: selectedAction.category,
  });
  const allowedControlSet = new Set(allowedControls);
  const primaryControls = workflow.primaryControls.filter((control) =>
    allowedControlSet.has(control),
  );
  const primaryControlSet = new Set(primaryControls);
  const secondaryControls = allowedControls.filter((control) => !primaryControlSet.has(control));
  const renderControl = (
    control: CharacterLabControl,
    _index: number,
    controls: CharacterLabControl[],
  ) => (
    <CharacterLabControlField
      key={control}
      control={control}
      wide={
        control === 'style' ||
        control === 'clothing' ||
        control === 'bodyType' ||
        controls.filter((field) => field === 'expression' || field === 'labAspectRatio').length ===
          1
      }
      outputBackground={config.outputBackground}
      sourceAttached={Boolean(source)}
      selectedMode={selectedMode}
      value={view[control]}
      onChange={patchView}
    />
  );

  return {
    isGenerating,
    actionBrowserOpen,
    setActionBrowserOpen,
    actionToggleRef,
    aliasMode,
    selectedMode,
    setConfig,
    setSearch,
    search,
    selectedModeActions,
    selectedModeReadyActions,
    filteredCategoryGroups,
    runCategoryBatch,
    selectedAction,
    setAction,
    workflow,
    sourceLabel,
    selectedAccent,
    capabilityLabel,
    isReady,
    subject,
    setSubject,
    primaryControls,
    renderControl,
    secondaryControls,
    patchView,
    setCapabilityNotice,
    workflowStateTitle,
    workflowStateCopy,
    selectedPrompt,
    capabilityNotice,
    runAction,
    sourceRequired,
    providerBlock,
    unavailableMessage,
    config,
  };
}

type CharacterLabRecipeSessionViewModel = ReturnType<typeof useCharacterLabRecipeSessionController>;

function CharacterLabRecipeSessionView({ model }: { model: CharacterLabRecipeSessionViewModel }) {
  const { isGenerating } = model;

  return (
    <RecipeLayout isGenerating={isGenerating} className="character-lab-shell flex min-h-0 flex-col">
      <div className="flex size-full min-h-0 flex-col">
        <CharacterActionCatalog model={model} />
        <CharacterSubjectControls model={model} />

        <RecipeResults />

        <CharacterExecutionControls model={model} />
      </div>
    </RecipeLayout>
  );
}

const CharacterLabRecipeSession: React.FC<
  CharacterLabRecipeProps & {
    setConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
  }
> = (props) => {
  const view = useCharacterLabRecipeSessionController(props);
  return <CharacterLabRecipeSessionView model={view} />;
};

export const CharacterLabRecipe: React.FC<CharacterLabRecipeProps> = (props) => {
  useT();
  const { isDraftReady, setGenerationConfig } = useGenerationDraft();
  const { activeWorkspaceId } = useWorkspaceState();
  if (!isDraftReady) return <div role="status">{t('recipe.characterLab.loadingDraft')}</div>;
  return (
    <CharacterLabRecipeSession
      key={`${activeWorkspaceId}:${props.recipeAliasId ?? 'character-lab'}`}
      {...props}
      setConfig={setGenerationConfig}
    />
  );
};

function CharacterActionCatalog({
  model,
}: {
  model: Pick<
    CharacterLabRecipeSessionViewModel,
    | 'actionBrowserOpen'
    | 'setActionBrowserOpen'
    | 'actionToggleRef'
    | 'aliasMode'
    | 'selectedMode'
    | 'setConfig'
    | 'setSearch'
    | 'search'
    | 'selectedModeActions'
    | 'selectedModeReadyActions'
    | 'filteredCategoryGroups'
    | 'runCategoryBatch'
    | 'selectedAction'
    | 'setAction'
  >;
}) {
  const {
    actionBrowserOpen,
    setActionBrowserOpen,
    actionToggleRef,
    aliasMode,
    selectedMode,
    setConfig,
    setSearch,
    search,
    selectedModeActions,
    selectedModeReadyActions,
    filteredCategoryGroups,
    runCategoryBatch,
    selectedAction,
    setAction,
  } = model;
  const selectAction = useCallback(
    (action: CharacterLabAction) => {
      setAction(action);
      setActionBrowserOpen(false);
      actionToggleRef.current?.focus();
    },
    [actionToggleRef, setAction, setActionBrowserOpen],
  );

  return (
    <RecipeOptionsPanel
      title={t('recipe.characterLab.chooseAction')}
      open={actionBrowserOpen}
      onOpenChange={setActionBrowserOpen}
      triggerRef={actionToggleRef}
    >
      <div className="character-action-catalog flex min-h-0 flex-col" data-panel="main">
        <div className="shrink-0 border-b border-[color:var(--wb-line)] p-2.5">
          <div className="custom-scrollbar flex gap-1 overflow-x-auto pb-1">
            {characterLabModes
              .filter((mode) => !aliasMode || mode.id === aliasMode)
              .map((mode) => {
                const active = selectedMode === mode.id;
                return (
                  <Button
                    variant="ghost"
                    key={mode.id}
                    type="button"
                    aria-pressed={active}
                    data-tooltip={mode.description}
                    onClick={() => {
                      setConfig((current) => activateCharacterLabView(current, mode.id));
                      setSearch('');
                    }}
                    className={`character-lab-control-card flex h-10 min-w-[76px] flex-none items-center justify-center gap-1.5 rounded-[var(--wb-radius)] border px-2 text-[length:var(--wbp-label)] font-semibold transition-[background-color,border-color,color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wb-panel)] ${
                      active
                        ? 'border-[color:var(--border)] bg-[color:var(--wb-segment-selected)] text-[color:var(--wb-ink)]'
                        : 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-muted)] hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] hover:text-[color:var(--wb-ink)]'
                    }`}
                  >
                    <CharacterLabIcon id={MODE_ICON_IDS[mode.id]} size={18} />
                    <span className="min-w-0 truncate">{mode.label.replace(' Sheets', '')}</span>
                  </Button>
                );
              })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[140px] flex-1">
              <Search
                width={14}
                height={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--wb-dim)]"
                aria-hidden="true"
              />
              <Input
                name="character-lab-action-search"
                aria-label={t('recipe.characterLab.searchActions')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('recipe.characterLab.searchPlaceholder', {
                  count: selectedModeActions.length,
                })}
                className="h-9 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] pl-9 pr-3 text-[12px] text-[color:var(--wb-ink)] outline-none placeholder:text-[color:var(--wb-dim)] transition-[border-color,background-color] duration-150 focus:border-[color:var(--wb-accent)] focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wb-panel)]"
              />
            </div>
            <div className="shrink-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 py-1.5 text-right">
              <div className="text-[length:var(--wbp-label)] font-semibold tabular-nums text-[color:var(--wb-ink)]">
                {t('recipe.characterLab.actionsAvailable', {
                  count: selectedModeReadyActions.length,
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2.5 custom-scrollbar">
          {filteredCategoryGroups.map(({ category, actions }) => {
            const firstAction = actions[0];
            const accent = firstAction ? getAccent(firstAction.accent) : getAccent('zinc');
            const batchCount = actions.filter((action) => action.batchRecommended).length;

            return (
              <section key={category.id} className="mb-4 last:mb-0">
                <div className="mb-1.5 flex items-center gap-2">
                  <div className={`flex min-w-0 flex-1 items-center gap-2 ${accent.text}`}>
                    {firstAction && <CharacterLabIcon id={firstAction.id} size={22} />}
                    <span className="truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
                      {category.label}
                    </span>
                    <span className="text-[length:var(--wbp-label)] font-bold tabular-nums text-[color:var(--wb-dim)]">
                      {actions.length}
                    </span>
                  </div>
                  {batchCount > 0 && (
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={() =>
                        runCategoryBatch(
                          filteredCategoryGroups.find((group) => group.category.id === category.id)
                            ?.actions ?? actions,
                        )
                      }
                      className="flex h-7 items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--border)] bg-[color:var(--wb-segment-selected)] px-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-accent-ink)] transition-[background-color,border-color] duration-150 hover:bg-[color:var(--wb-segment-selected)] hover:text-[color:var(--wb-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wb-panel)]"
                    >
                      <CharacterLabIcon id="control:batch" size={16} />
                      {t('recipe.characterLab.batch')}
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(124px,1fr))] gap-2">
                  {actions.map((action) => (
                    <CharacterLabActionCard
                      key={action.id}
                      action={action}
                      selected={action.id === selectedAction.id}
                      onSelect={selectAction}
                    />
                  ))}
                </div>
              </section>
            );
          })}

          {filteredCategoryGroups.length === 0 && (
            <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] p-6 text-center text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
              {t('recipe.characterLab.noMatchingActions')}
            </div>
          )}
        </div>
      </div>
    </RecipeOptionsPanel>
  );
}

function CharacterSubjectControls({
  model,
}: {
  model: Pick<
    CharacterLabRecipeSessionViewModel,
    | 'workflow'
    | 'selectedAction'
    | 'sourceLabel'
    | 'capabilityLabel'
    | 'isReady'
    | 'subject'
    | 'setSubject'
    | 'primaryControls'
    | 'renderControl'
    | 'secondaryControls'
    | 'patchView'
    | 'selectedMode'
    | 'setSearch'
    | 'setCapabilityNotice'
    | 'aliasMode'
    | 'selectedPrompt'
    | 'capabilityNotice'
  >;
}) {
  const {
    workflow,
    selectedAction,
    sourceLabel,
    capabilityLabel,
    isReady,
    subject,
    setSubject,
    primaryControls,
    renderControl,
    secondaryControls,
    patchView,
    selectedMode,
    setSearch,
    setCapabilityNotice,
    aliasMode,
    selectedPrompt,
    capabilityNotice,
  } = model;

  return (
    <RecipeControls>
      <aside
        className="character-lab-panel z-20 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] shadow-2xl"
        data-panel="left"
      >
        <div className="shrink-0 border-b border-[color:var(--wb-line)] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-[13px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
                {workflow.title}
              </h2>
              <p className="mt-0.5 truncate text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                {selectedAction.label} · {sourceLabel}
              </p>
            </div>
            <span
              role="status"
              className={`shrink-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] px-2 py-0.5 text-[length:var(--wbp-label)] font-normal ${isReady ? 'text-[color:var(--wb-success)]' : 'text-[color:var(--wb-warning)]'}`}
            >
              {capabilityLabel}
            </span>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 custom-scrollbar">
          <p className="mb-3 text-xs leading-relaxed text-[color:var(--wb-muted)]">
            {workflow.output}
          </p>
          {selectedAction.frames && (
            <p className="mb-3 text-xs font-semibold">
              {t('recipe.characterLab.framesForAction', {
                count: selectedAction.frames,
                action: selectedAction.label,
              })}
            </p>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {t('recipe.characterLab.characterBrief')}
            </span>
            <Textarea
              name="character-lab-brief"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder={t('recipe.characterLab.characterBriefPlaceholder')}
              className="h-20 resize-none rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2.5 text-[12px] leading-relaxed text-[color:var(--wb-ink)] outline-none placeholder:text-[color:var(--wb-dim)] transition-[border-color,background-color] duration-150 focus:border-[color:var(--wb-accent)] focus-visible:ring-2 focus-visible:ring-[color:var(--wb-accent-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--wb-panel)]"
            />
          </label>

          <div className="mt-3 grid grid-cols-1 gap-2.5">{primaryControls.map(renderControl)}</div>
          {secondaryControls.length > 0 && (
            <details className="mt-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-2.5">
              <summary className="cursor-pointer text-xs font-semibold text-[color:var(--wb-muted)]">
                {t('recipe.characterLab.moreOptions')}
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-2.5">
                {secondaryControls.map(renderControl)}
              </div>
            </details>
          )}
          {capabilityNotice && (
            <div className="mt-3 rounded-[var(--wb-radius)] border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs font-medium text-[color:var(--wb-warning)]">
              {capabilityNotice}
            </div>
          )}
          <details className="mt-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2.5">
            <summary className="cursor-pointer text-xs font-semibold text-[color:var(--wb-muted)]">
              {t('recipe.characterLab.finalPrompt')}
            </summary>
            <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-[length:var(--wbp-label)] leading-relaxed text-[color:var(--wb-muted)] custom-scrollbar">
              {selectedPrompt}
            </p>
          </details>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                patchView(createCharacterLabViewDraft(selectedMode));
                setSearch('');
                setCapabilityNotice('');
              }}
              className="h-7 min-h-0 px-2 text-xs text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              {t('recipe.characterLab.resetView')}
            </Button>
            {aliasMode && (
              // react-doctor-disable-next-line react-doctor/anchor-target-exists -- useHashRouter resolves recipe-* hashes as app routes, not element IDs.
              <a className="self-center underline" href="#recipe-character-lab">
                {t('recipe.characterLab.openFull')}
              </a>
            )}
          </div>
        </div>
      </aside>
    </RecipeControls>
  );
}

function CharacterExecutionControls({
  model,
}: {
  model: React.ComponentProps<typeof CharacterLabRecipeSessionView>['model'];
}) {
  const {
    isGenerating,
    selectedAction,
    workflow,
    runAction,
    sourceRequired,
    providerBlock,
    unavailableMessage,
    config,
  } = model;
  const blockMessage =
    unavailableMessage || (sourceRequired ? sourceRequiredMessage() : providerBlock);
  return (
    <RecipePrimaryAction execute={() => runAction(selectedAction)} disabled={Boolean(blockMessage)}>
      {blockMessage && (
        <p className="mb-2 break-words text-xs leading-relaxed text-[color:var(--wb-muted)]">
          {blockMessage}
        </p>
      )}
      {!blockMessage &&
        config.outputBackground !== 'transparent' &&
        resolveCharacterLabOutputBackground(selectedAction.id, config.outputBackground) ===
          'transparent' && (
          <p className="mb-2 break-words text-xs leading-relaxed text-[color:var(--wb-muted)]">
            {t('recipe.characterLab.transparentExport')}
          </p>
        )}
      <Button
        variant={blockMessage ? 'secondary' : 'default'}
        type="button"
        onClick={() => runAction(selectedAction)}
        disabled={Boolean(blockMessage)}
        data-character-lab-generate-button
        data-generate-active={isGenerating ? 'true' : 'false'}
        className="group relative min-h-(--control-height-lg) w-full min-w-0 gap-2 overflow-hidden py-2 text-left"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color:var(--wb-canvas)]">
          {isGenerating ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <CharacterLabIcon id="control:generate" size={22} />
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[length:var(--wbp-label)] font-semibold tracking-normal">
            {unavailableMessage
              ? t('recipe.characterLab.unavailableAction', { action: selectedAction.label })
              : sourceRequired
                ? t('recipe.characterLab.needsSourceAction', { action: selectedAction.label })
                : providerBlock
                  ? t('recipe.characterLab.notReadyAction', { action: selectedAction.label })
                  : isGenerating
                    ? t('recipe.characterLab.queueAction', { action: selectedAction.label })
                    : t('recipe.characterLab.generateAction', { action: selectedAction.label })}
          </span>
          <span className="mt-0.5 block truncate text-[length:var(--wbp-label)] font-bold tracking-normal text-current">
            {workflow.title}
          </span>
        </span>
      </Button>
    </RecipePrimaryAction>
  );
}

/** Takes the field's value, not the whole view, so typing the brief or prompt skips every field. */
const CharacterLabControlField = memo(function CharacterLabControlField({
  control,
  wide,
  outputBackground,
  sourceAttached,
  selectedMode,
  value,
  onChange,
}: {
  control: CharacterLabControl;
  wide: boolean;
  outputBackground: ImageGenerationConfig['outputBackground'];
  sourceAttached: boolean;
  selectedMode: CharacterLabModeId;
  value: string;
  onChange: (patch: Partial<CharacterLabViewDraft>) => void;
}) {
  useT();
  if (control === 'backgroundColor')
    return (
      <fieldset
        key={control}
        className="min-w-0 disabled:opacity-50"
        disabled={
          outputBackground === 'transparent' || (sourceAttached && selectedMode !== 'spritesheets')
        }
      >
        <legend className="mb-1.5 text-xs font-semibold text-[color:var(--wb-muted)]">
          {t('recipe.characterLab.backgroundColor')}
        </legend>
        <div className="grid grid-cols-4 gap-1.5">
          {characterLabGlobalOptions.palettes.map((palette) => (
            <Button
              variant="ghost"
              key={palette.name}
              type="button"
              aria-label={t('recipe.characterLab.backgroundSwatch', {
                name: recipeOptionLabel(palette.name),
              })}
              aria-pressed={value === palette.backgroundColor}
              onClick={() => onChange({ backgroundColor: palette.backgroundColor })}
              className={`flex h-8 items-center justify-center rounded-[var(--wb-radius)] border bg-[color:var(--wb-well)] ${value === palette.backgroundColor ? 'border-[color:var(--wb-ink)]' : 'border-[color:var(--wb-line)]'}`}
            >
              <span className="flex -space-x-1">
                {palette.swatches.map((swatch) => (
                  <span
                    key={swatch}
                    className="size-3.5 rounded-full border border-black/20"
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </span>
            </Button>
          ))}
        </div>
      </fieldset>
    );
  const fields = {
    expression: {
      label: t('recipe.characterLab.expression'),
      fieldName: 'expression',
      kind: 'expression' as const,
      options: ['', ...characterLabGlobalOptions.expressions],
    },
    labAspectRatio: {
      label: t('recipe.characterLab.aspectRatio'),
      fieldName: 'aspect-ratio',
      kind: 'ratio' as const,
      options: characterLabGlobalOptions.aspectRatios.flatMap((group) => group.ratios),
    },
    style: {
      label: t('recipe.characterLab.artStyle'),
      fieldName: 'artistic-style',
      kind: 'style' as const,
      options: characterLabGlobalOptions.styles,
    },
    clothing: {
      label: t('recipe.characterLab.clothing'),
      fieldName: 'clothing',
      kind: 'clothing' as const,
      options: characterLabGlobalOptions.clothing,
    },
    bodyType: {
      label: t('recipe.characterLab.bodyType'),
      fieldName: 'body-type',
      kind: 'body' as const,
      options: characterLabGlobalOptions.bodyTypes,
    },
  };
  const field = fields[control];
  void wide;
  return (
    <SelectField
      key={control}
      {...field}
      value={value}
      onChange={(next) => onChange({ [control]: next })}
      className="min-w-0"
    />
  );
});
