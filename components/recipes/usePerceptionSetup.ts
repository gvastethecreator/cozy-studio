import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ImageGenerationConfig } from '../../types';
import type { WorkflowViewProps } from '../../lib/recipeModules/types';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import { VISUAL_PERCEPTION_RECOMMENDED_EXECUTION } from '../../packages/shared/src/visualPerceptionContract';
import {
  providerMeetsRequirements,
  type WorkflowProviderRequirements,
} from '../../packages/shared/src/providers/manifest';
import { getProviderManifest } from '../../packages/shared/src/providers/registry';

function isNb3Ready(config: ImageGenerationConfig) {
  return (
    config.googleImageModel === GOOGLE_NANO_BANANA_3_MODEL &&
    config.imageSize === VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.imageSize &&
    config.googleImageOptions?.thinkingLevel ===
      VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.googleThinkingLevel &&
    !config.googleImageOptions?.operation &&
    (config.outputMimeType ?? 'image/png') === 'image/png'
  );
}

function isAgyReady(config: ImageGenerationConfig) {
  return (
    ['high', 'xhigh', 'max'].includes(config.antigravityReasoningEffort ?? '') &&
    (config.outputMimeType ?? 'image/png') === 'image/png'
  );
}

// Both views use the same host-owned draft settings. Provider selection and defaults stay untouched.
export function usePerceptionSetup(
  config: ImageGenerationConfig,
  updateConfig: WorkflowViewProps['updateConfig'],
  providerId: string | undefined,
  requires: WorkflowProviderRequirements = { features: ['perception_maps'] },
) {
  const manifest = getProviderManifest(providerId);
  const supported = !!manifest && providerMeetsRequirements(manifest, requires);
  const applyNb3Optimal = useCallback(() => {
    updateConfig('googleImageModel', GOOGLE_NANO_BANANA_3_MODEL);
    updateConfig('imageSize', VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.imageSize);
    updateConfig('outputMimeType', 'image/png');
    updateConfig('googleImageOptions', {
      ...config.googleImageOptions,
      operation: undefined,
      thinkingLevel: VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.googleThinkingLevel,
    });
  }, [config.googleImageOptions, updateConfig]);

  const applyAgyOptimal = useCallback(() => {
    updateConfig(
      'antigravityReasoningEffort',
      VISUAL_PERCEPTION_RECOMMENDED_EXECUTION.antigravityReasoningEffort,
    );
    updateConfig('outputMimeType', 'image/png');
  }, [updateConfig]);

  const ready =
    supported &&
    (providerId === 'google'
      ? isNb3Ready(config)
      : providerId === 'antigravity'
        ? isAgyReady(config)
        : true);
  const action = !supported
    ? undefined
    : providerId === 'google'
      ? applyNb3Optimal
      : providerId === 'antigravity'
        ? applyAgyOptimal
        : undefined;
  // Ignore a callback retained after a provider switch or after leaving this draft.
  const current = useRef<typeof action>(undefined);
  useLayoutEffect(() => {
    current.current = action;
    return () => {
      current.current = undefined;
    };
  }, [action]);
  const applyRecommended = useMemo(
    () =>
      action
        ? () => {
            if (current.current === action) action();
          }
        : undefined,
    [action],
  );

  // Set once on entry to a supported provider. A later manual change stays the user's.
  const autoAppliedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!providerId) {
      autoAppliedFor.current = undefined;
      return;
    }
    if (!applyRecommended || autoAppliedFor.current === providerId) return;
    autoAppliedFor.current = providerId;
    if (!ready) applyRecommended();
  }, [providerId, applyRecommended, ready]);
  return useMemo(
    () => ({ supported, ready, applyRecommended }),
    [supported, ready, applyRecommended],
  );
}
