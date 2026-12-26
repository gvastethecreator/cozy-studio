import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type SetStateAction,
} from 'react';
import type { Attachment, ImageGenerationConfig } from '../../types';
import type { StyleRuntimePreset } from './styles/runtimeTypes';
import {
  clampStyleLayerFieldWeight,
  clampStyleStrength,
  createDefaultStyleLayerFieldControls,
  createSelectedStylesGenerationPlan,
  createSelectedStyleLayer,
  createSelectedStyleSlot,
  DEFAULT_SELECTED_STYLE_STRENGTH,
  type SelectedStyleSlot,
  type SelectedStyleLayer,
  type StyleLayerAvoidRulesMode,
  type StyleLayerFieldId,
  type StyleReferenceMode,
} from './styleLayerComposer';
import { useLatestRef } from '../../hooks/useLatestRef';
import { useT } from '../../lib/i18n';
import { readSelectedStyleDraft, projectStyleCompositionDraft } from './styleCompositionDraft';
import { loadStyleRuntimePack } from './stylesData';
import * as Intentional from '../../packages/shared/src/styles/intentional-v1';

// Style packs ship each preset's policy in runtime.json. A slot saved before that carries no
// policy, so it is read from the installed pack.
async function resolveIntentionalPolicy(slot: SelectedStyleSlot) {
  if (slot.preset.intentional) return slot.preset.intentional;
  const pack = await loadStyleRuntimePack(slot.packId);
  return pack?.presets.find((preset) => preset.id === slot.preset.id)?.intentional ?? null;
}

interface StyleCompositionInput {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onGenerate: (
    prompt?: string,
    overrides?: Partial<ImageGenerationConfig>,
    options?: { preventModal?: boolean },
  ) => void;
  referenceImages: Attachment[];
  generationBlocked: boolean;
  maxSlots: number;
  intentionalStylesV1?: boolean;
  defaultStyleIntensity?: number;
  defaultStyleReferenceMode?: StyleReferenceMode;
}

/** Owns selected layers and their provider-independent recipe output. */
export function useStyleComposition({
  config,
  updateConfig,
  onGenerate,
  referenceImages,
  generationBlocked,
  maxSlots,
  intentionalStylesV1 = false,
  defaultStyleIntensity = DEFAULT_SELECTED_STYLE_STRENGTH,
  defaultStyleReferenceMode,
}: StyleCompositionInput) {
  const { t } = useT();
  const configRef = useLatestRef(config);
  const selectedStyles = useMemo(
    () => readSelectedStyleDraft(config.recipeParams),
    [config.recipeParams],
  );
  const intentionalMode = Intentional.resolveStyleMode({
    saved: config.recipeParams?.intentionalMode ?? config.recipeParams?.styleReferenceMode,
    defaultStyleReferenceMode,
    intentionalStylesV1,
  });
  const [compileIssues, setCompileIssues] = useState<Intentional.Issue[]>([]);
  // Per request, like the prompt: a saved composition does not keep them.
  const [styleTargets, setStyleTargets] = useState<Intentional.StyleTargets>({});
  const setStyleTarget = useCallback(
    (key: keyof Intentional.StyleTargets, value: string) =>
      setStyleTargets((current) => ({ ...current, [key]: value })),
    [],
  );
  const commitComposition = useCallback(
    (slots: SelectedStyleSlot[], mode: Intentional.Mode) => {
      const current = configRef.current;
      const draftConfig: ImageGenerationConfig = {
        ...current,
        recipeId: slots.some((slot) => slot.enabled ?? true) ? 'styles' : null,
        recipeParams: {
          ...(intentionalStylesV1 ? { intentionalMode: mode } : {}),
          ...(mode === 'generate' ? {} : { styleReferenceMode: mode }),
          selectedStyleDraft: slots,
        },
      };
      const next = intentionalStylesV1 ? draftConfig : projectStyleCompositionDraft(draftConfig);
      configRef.current = next;
      updateConfig('recipeId', next.recipeId);
      updateConfig('recipeParams', next.recipeParams);
    },
    [configRef, intentionalStylesV1, updateConfig],
  );
  const setSelectedStyles = useCallback(
    (update: SetStateAction<SelectedStyleSlot[]>) => {
      const current = readSelectedStyleDraft(configRef.current.recipeParams);
      const next = typeof update === 'function' ? update(current) : update;
      commitComposition(next, intentionalMode);
    },
    [commitComposition, configRef, intentionalMode],
  );
  const setIntentionalMode = useCallback(
    (mode: Intentional.Mode) => {
      commitComposition(readSelectedStyleDraft(configRef.current.recipeParams), mode);
    },
    [commitComposition, configRef],
  );
  // Switching off detailed instructions must also replace their saved plan or
  // compile error, even if the user never changes the selected layers again.
  useLayoutEffect(() => {
    if (
      !intentionalStylesV1 &&
      config.recipeParams?.intentionalMode &&
      Array.isArray(config.recipeParams.selectedStyleDraft)
    ) {
      setIntentionalMode(intentionalMode);
    }
  }, [config.recipeParams, intentionalMode, intentionalStylesV1, setIntentionalMode]);

  const [isAdvancedStyleControlsOpen, setIsAdvancedStyleControlsOpen] = useState(false);
  const selectedStyleIds = useMemo(
    () => new Set(selectedStyles.map((slot) => slot.preset.id)),
    [selectedStyles],
  );
  const toggleStyle = useCallback(
    (preset: StyleRuntimePreset, presetPackId: string, packName: string) => {
      setSelectedStyles((current) => {
        if (current.some((slot) => slot.preset.id === preset.id)) {
          return current.filter((slot) => slot.preset.id !== preset.id);
        }
        if (current.length >= maxSlots) {
          return current;
        }
        return [
          ...current,
          createSelectedStyleSlot(preset, presetPackId, packName, defaultStyleIntensity),
        ];
      });
    },
    [defaultStyleIntensity, maxSlots, setSelectedStyles],
  );
  const selectedStyleLayers = useMemo(
    () => selectedStyles.map(createSelectedStyleLayer),
    [selectedStyles],
  );
  const registeredStyleGenerationPlan = useMemo(
    () =>
      createSelectedStylesGenerationPlan({
        slots: selectedStyles,
        hasReferenceImages: referenceImages.length > 0,
        referenceMode: intentionalMode === 'generate' ? 'preserve' : intentionalMode,
        baseNegativePrompt: config.negativePrompt,
      }),
    [config.negativePrompt, intentionalMode, referenceImages.length, selectedStyles],
  );
  const activeSelectedStyleCount = intentionalStylesV1
    ? selectedStyleLayers.filter((layer) => layer.enabled).length
    : ((
        registeredStyleGenerationPlan?.recipeParams.selectedStyles as
          | SelectedStyleLayer[]
          | undefined
      )?.length ?? 0);
  const intentionalCompileInput = useMemo(
    () => ({
      slots: selectedStyles,
      prompt: config.prompt || '',
      attachments: referenceImages,
      mode: intentionalMode,
      negativePrompt: config.negativePrompt,
      targets: styleTargets,
    }),
    [
      config.negativePrompt,
      config.prompt,
      intentionalMode,
      referenceImages,
      selectedStyles,
      styleTargets,
    ],
  );
  const [settledCompileInput, setSettledCompileInput] = useState<
    typeof intentionalCompileInput | null
  >(null);
  const isCompilingIntentionalStyles =
    intentionalStylesV1 &&
    activeSelectedStyleCount > 0 &&
    settledCompileInput !== intentionalCompileInput;
  const compilePendingMessage = t('composer.require.stylesCompiling');

  // Publish the pending state before the next user event. Otherwise a prompt typed after a
  // successful compile can still generate with instructions compiled from the previous text.
  useLayoutEffect(() => {
    if (!isCompilingIntentionalStyles) return;
    const recipeParams = configRef.current.recipeParams;
    if (!recipeParams || recipeParams.intentionalCompileError === compilePendingMessage) return;
    updateConfig('recipeParams', {
      ...recipeParams,
      intentionalCompileError: compilePendingMessage,
    });
  }, [
    compilePendingMessage,
    configRef,
    isCompilingIntentionalStyles,
    intentionalCompileInput,
    updateConfig,
  ]);

  useEffect(() => {
    if (!intentionalStylesV1) return;
    if (activeSelectedStyleCount === 0) {
      setCompileIssues([]);
      setSettledCompileInput(null);
      return;
    }
    const compileInput = intentionalCompileInput;
    let cancelled = false;
    void (async () => {
      try {
        const compiled = await Intentional.compileIntentionalStylePlan(compileInput, {
          resolvePolicy: resolveIntentionalPolicy,
        });
        if (cancelled) return;
        setCompileIssues(compiled.issues);
        setSettledCompileInput(compileInput);
        updateConfig('recipeParams', {
          ...compiled.recipeParams,
          selectedStyleDraft: compileInput.slots,
        });
      } catch (error) {
        if (cancelled) return;
        const issues =
          error instanceof Intentional.CompilationBlocked
            ? error.issues.map((issue) =>
                issue.code === 'UNMIGRATED_PRESET'
                  ? {
                      ...issue,
                      message: t('styleBrowser.issue.unmigrated', {
                        names: compileInput.slots
                          .filter((slot) => issue.layerIds.includes(slot.preset.id))
                          .map((slot) => slot.preset.displayName || slot.preset.name)
                          .join(', '),
                      }),
                    }
                  : issue,
              )
            : [
                {
                  severity: 'error' as const,
                  code: 'COMPILE_FAILED',
                  message: error instanceof Error ? error.message : 'Style compile failed.',
                  layerIds: [],
                },
              ];
        setCompileIssues(issues);
        const message = issues
          .filter((issue) => issue.severity === 'error')
          .map((issue) => issue.message)
          .join(' ');
        setSettledCompileInput(compileInput);
        updateConfig('recipeParams', {
          selectedStyleDraft: compileInput.slots,
          selectedStyles: compileInput.slots.map((slot) => ({
            presetId: slot.preset.id,
            presetName: slot.preset.displayName || slot.preset.name,
            enabled: slot.enabled ?? true,
          })),
          intentionalMode: compileInput.mode,
          ...(compileInput.mode === 'generate' ? {} : { styleReferenceMode: compileInput.mode }),
          intentionalCompileError: message,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSelectedStyleCount, intentionalCompileInput, intentionalStylesV1, t, updateConfig]);

  const updateSelectedStyleStrength = useCallback(
    (presetId: string, strength: number) => {
      setSelectedStyles((current) =>
        current.map((slot) =>
          slot.preset.id === presetId ? { ...slot, strength: clampStyleStrength(strength) } : slot,
        ),
      );
    },
    [setSelectedStyles],
  );

  const toggleSelectedStyleEnabled = useCallback(
    (presetId: string) => {
      setSelectedStyles((current) =>
        current.map((slot) =>
          slot.preset.id === presetId ? { ...slot, enabled: !(slot.enabled ?? true) } : slot,
        ),
      );
    },
    [setSelectedStyles],
  );

  const toggleSelectedStyleField = useCallback(
    (presetId: string, fieldId: StyleLayerFieldId) => {
      setSelectedStyles((current) =>
        current.map((slot) => {
          if (slot.preset.id !== presetId) return slot;
          const controls = {
            ...createDefaultStyleLayerFieldControls(),
            ...slot.fieldControls,
          };
          const currentField = controls[fieldId] ?? { enabled: true, weight: 1 };
          return {
            ...slot,
            fieldControls: {
              ...controls,
              [fieldId]: {
                ...currentField,
                enabled: !currentField.enabled,
              },
            },
          };
        }),
      );
    },
    [setSelectedStyles],
  );

  const updateSelectedStyleFieldWeight = useCallback(
    (presetId: string, fieldId: StyleLayerFieldId, weight: number) => {
      setSelectedStyles((current) =>
        current.map((slot) => {
          if (slot.preset.id !== presetId) return slot;
          const controls = {
            ...createDefaultStyleLayerFieldControls(),
            ...slot.fieldControls,
          };
          const currentField = controls[fieldId] ?? { enabled: true, weight: 1 };
          return {
            ...slot,
            fieldControls: {
              ...controls,
              [fieldId]: {
                ...currentField,
                weight: clampStyleLayerFieldWeight(weight),
              },
            },
          };
        }),
      );
    },
    [setSelectedStyles],
  );

  const setSelectedStyleAvoidRulesMode = useCallback(
    (presetId: string, avoidRulesMode: StyleLayerAvoidRulesMode) => {
      setSelectedStyles((current) =>
        current.map((slot) => (slot.preset.id === presetId ? { ...slot, avoidRulesMode } : slot)),
      );
    },
    [setSelectedStyles],
  );

  const removeSelectedStyle = useCallback(
    (presetId: string) => {
      setSelectedStyles((current) => current.filter((slot) => slot.preset.id !== presetId));
    },
    [setSelectedStyles],
  );

  const moveSelectedStyle = useCallback(
    (presetId: string, direction: -1 | 1) => {
      setSelectedStyles((current) => {
        const index = current.findIndex((slot) => slot.preset.id === presetId);
        const nextIndex = index + direction;
        if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;
        const next = [...current];
        const [moved] = next.splice(index, 1);
        next.splice(nextIndex, 0, moved);
        return next;
      });
    },
    [setSelectedStyles],
  );

  const handleGenerateSelectedStyles = useCallback(() => {
    if (intentionalStylesV1) {
      const error = compileIssues.find((issue) => issue.severity === 'error');
      if (error || generationBlocked || isCompilingIntentionalStyles) return;
      onGenerate(config.prompt?.trim() || undefined, undefined, { preventModal: true });
      return;
    }
    // Generate exactly the plan already shown/registered, not a random rewrite.
    const generationPlan = registeredStyleGenerationPlan;
    if (!generationPlan || generationBlocked) return;

    onGenerate(
      config.prompt?.trim() || generationPlan.fallbackPrompt,
      {
        recipeId: 'styles',
        recipeParams: { ...generationPlan.recipeParams, selectedStyleDraft: selectedStyles },
        attachments: referenceImages,
        model: config.model,
        imageSize: config.imageSize,
        batchCount: config.batchCount,
        aspectRatio: config.aspectRatio,
        executionModel: config.executionModel,
        executionReasoningEffort: config.executionReasoningEffort,
        executionSpeed: config.executionSpeed,
        negativePrompt: generationPlan.negativePrompt,
      },
      { preventModal: true },
    );
  }, [
    registeredStyleGenerationPlan,
    generationBlocked,
    config.aspectRatio,
    config.batchCount,
    config.executionModel,
    config.executionReasoningEffort,
    config.executionSpeed,
    config.imageSize,
    config.model,
    config.prompt,
    onGenerate,
    referenceImages,
    selectedStyles,
    compileIssues,
    intentionalStylesV1,
    isCompilingIntentionalStyles,
  ]);

  const clear = useCallback(() => setSelectedStyles([]), [setSelectedStyles]);
  const toggleAdvanced = useCallback(
    () => setIsAdvancedStyleControlsOpen((current) => !current),
    [],
  );
  const replacePreset = useCallback(
    (preset: StyleRuntimePreset) =>
      setSelectedStyles((current) =>
        current.map((slot) => (slot.preset.id === preset.id ? { ...slot, preset } : slot)),
      ),
    [setSelectedStyles],
  );
  const replaceSelectedStyles = useCallback(
    (slots: SelectedStyleSlot[]) => {
      setSelectedStyles(slots.slice(0, maxSlots));
    },
    [maxSlots, setSelectedStyles],
  );
  return {
    selectedStyles,
    selectedStyleIds,
    selectedStyleLayers,
    activeSelectedStyleCount,
    isAdvancedStyleControlsOpen,
    toggleStyle,
    clear,
    toggleAdvanced,
    replacePreset,
    replaceSelectedStyles,
    updateSelectedStyleStrength,
    toggleSelectedStyleEnabled,
    toggleSelectedStyleField,
    updateSelectedStyleFieldWeight,
    setSelectedStyleAvoidRulesMode,
    removeSelectedStyle,
    moveSelectedStyle,
    handleGenerateSelectedStyles,
    isCompilingIntentionalStyles,
    compileIssues,
    styleTargets,
    setStyleTarget,
    intentionalMode,
    setIntentionalMode,
  };
}
