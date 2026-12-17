// The advanced settings of Relight, grouped by what they change in the picture.
import React from 'react';
import {
  IconBulbFilled as LightIcon,
  IconEyeFilled as EyeIcon,
  IconMountainFilled as ReliefIcon,
  IconPhotoFilled as OutputIcon,
  IconUserFilled as LikenessIcon,
} from '@tabler/icons-react';
import { Switch } from '@/components/ui/switch';
import type { RelightParams, RelightRelief } from '../../../packages/shared/src/relight';
import type { ImageSize } from '../../../types';
import { useT } from '../../../lib/i18n';
import { DepthModelPanel, type useDepthModelStatus } from '../depth/DepthModelPanel';
import { AdvancedGroup, AdvancedRow, type AutoValue } from '../dock/AdvancedPanel';
import { IconSwitch, LevelBars, TextChoice } from '../dock/dockControls';
import { ExperimentalBadge } from '../workflowControls';
import { LightPad, type LightPosition } from './LightPad';

/** How strongly the depth bends the surfaces, per level. */
export const RELIEF_LEVELS = [0, 3, 6, 10] as const;
export const AUTO_RELIEF: RelightRelief = 2;
const RELIEF_NAMES = ['flat', 'low', 'medium', 'high'] as const;

export function RelightAdvanced({
  light,
  position,
  relief,
  model,
  onGuideChange,
  provider,
  size,
  googleModel,
  shape,
}: {
  light: RelightParams;
  position: { text: string; auto: AutoValue; onChange: (next: LightPosition) => void };
  relief: {
    level: RelightRelief;
    auto: AutoValue;
    onChange: (level: RelightRelief) => void;
    shown: boolean;
    onShow: (shown: boolean) => void;
    /** The relief is being read, or a run uses it. */
    busy: boolean;
  };
  model: ReturnType<typeof useDepthModelStatus>;
  onGuideChange: (guide: boolean) => void;
  provider: { name: string; isChatgpt: boolean };
  size: {
    /** The provider gets the size; the others would ignore it. */
    used: boolean;
    value: ImageSize;
    choices: readonly ImageSize[];
    auto: AutoValue;
    onChange: (size: ImageSize) => void;
  };
  googleModel: { name: string; auto: AutoValue } | null;
  shape: string | null;
}) {
  const { t } = useT();
  const reliefOff = !light.guide
    ? t('relight.relief.needsGuide')
    : model.ready
      ? null
      : t('relight.relief.needsModel');
  const iconSize = { width: 14, height: 14, 'aria-hidden': true } as const;
  return (
    <>
      <AdvancedGroup title={t('relight.group.light')} icon={<LightIcon {...iconSize} />}>
        <AdvancedRow
          label={t('relight.position')}
          hint={t('relight.position.hint')}
          value={position.text}
          auto={position.auto}
          stack
        >
          <LightPad
            value={{ x: light.lightX, y: light.lightY }}
            behind={light.behind}
            color={light.color}
            label={t('relight.pad.label')}
            hint={t('relight.pad.hint')}
            valueText={position.text}
            onChange={position.onChange}
          />
        </AdvancedRow>
      </AdvancedGroup>

      <AdvancedGroup title={t('relight.group.relief')} icon={<ReliefIcon {...iconSize} />}>
        <AdvancedRow
          label={t('relight.relief')}
          hint={t('relight.relief.hint')}
          value={t(`relight.relief.${RELIEF_NAMES[relief.level] ?? 'flat'}`)}
          auto={relief.auto}
          off={reliefOff}
          stack
          fix={
            <DepthModelPanel
              status={model.status}
              statusError={model.statusError}
              busy={relief.busy}
              onRefresh={model.refresh}
            />
          }
        >
          <div className="relight-relief">
            <LevelBars
              label={t('relight.relief')}
              levels={RELIEF_NAMES.map((name) => t(`relight.relief.${name}`))}
              value={relief.level}
              onChange={(level) => relief.onChange(level as RelightRelief)}
            />
            <IconSwitch
              label={t('relight.view.reliefHint')}
              pressed={relief.shown}
              onChange={relief.onShow}
            >
              <EyeIcon width={17} height={17} aria-hidden="true" />
              <span>{t('relight.view.relief')}</span>
            </IconSwitch>
          </div>
        </AdvancedRow>
      </AdvancedGroup>

      <AdvancedGroup title={t('relight.group.likeness')} icon={<LikenessIcon {...iconSize} />}>
        <AdvancedRow label={t('relight.guide')} hint={t('relight.guide.hint')}>
          <Switch
            size="sm"
            aria-label={t('relight.guide')}
            checked={light.guide}
            onCheckedChange={onGuideChange}
          />
        </AdvancedRow>
        {provider.isChatgpt ? (
          <ExperimentalBadge
            label={t('relight.likeness.chatgpt')}
            hint={t('relight.likeness.chatgptHint')}
          />
        ) : null}
      </AdvancedGroup>

      <AdvancedGroup title={t('relight.group.output')} icon={<OutputIcon {...iconSize} />}>
        <AdvancedRow
          label={t('relight.size')}
          hint={t('relight.size.hint')}
          value={size.used ? size.value : t('dock.auto')}
          auto={size.auto}
          off={size.used ? null : t('relight.size.off', { provider: provider.name })}
          stack
        >
          {size.used ? (
            <TextChoice
              label={t('relight.size')}
              value={size.value}
              choices={size.choices.map((id) => ({ id, label: id }))}
              onChange={size.onChange}
            />
          ) : null}
        </AdvancedRow>
        {googleModel ? (
          <AdvancedRow
            label={t('relight.model')}
            hint={t('relight.model.hint')}
            value={googleModel.name}
            auto={googleModel.auto}
          />
        ) : null}
        {shape ? (
          <AdvancedRow label={t('relight.shape')} hint={t('relight.shape.hint')} value={shape} />
        ) : null}
      </AdvancedGroup>
    </>
  );
}
