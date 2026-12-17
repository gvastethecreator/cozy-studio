import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  IconArrowBackUp as UndoIcon,
  IconCopy as CopyIcon,
  IconCube3dSphere as PerceptionIcon,
  IconEyeFilled as ReadingIcon,
  IconPhotoFilled as ResultIcon,
  IconTrashFilled as TrashIcon,
} from '@tabler/icons-react';
import type { GenerationProviderId } from '../../packages/shared/src';
import {
  CAMERA_SPACE_NORMAL_LEGEND,
  VISUAL_PERCEPTION_DEFAULTS,
  VISUAL_PERCEPTION_DEPTH_RANGES,
  VISUAL_PERCEPTION_MASK_PALETTE,
  VISUAL_PERCEPTION_SEGMENTATION_VARIANTS,
  VISUAL_PERCEPTION_SHADER_PRESETS,
  buildVisualPerceptionPrompt,
  normalizePerceptionAnnotations,
  normalizeVisualPerceptionParams,
  serializeGeometricAnnotationsJson,
  type VisualPerceptionAnnotation,
  type VisualPerceptionMode,
  type VisualPerceptionParams,
} from '../../packages/shared/src/visualPerceptionContract';
import type { ImageGenerationConfig } from '../../types';
import { useRecipeContextRegistration } from '../../hooks/useRecipeContextRegistration';
import { useModuleMessagesReady, useT } from '../../lib/i18n';
import { AdvancedButton, AdvancedGroup, AdvancedPanel, AdvancedRow } from './dock/AdvancedPanel';
import {
  ChoiceTiles,
  ChoiceWord,
  ColorSwatches,
  IconChoice,
  TextChoice,
} from './dock/dockControls';
import { registerDockMessages } from './dock/i18n/register';
import {
  DockGroup,
  DockRow,
  StageEmpty,
  StagePicture,
  WorkflowDockLayout,
} from './dock/WorkflowDockLayout';
import { DraftInput } from './perception/DraftInput';
import { MarkLayer, type MarkTool } from './perception/MarkLayer';
import { MarkToolGlyph, PerceptionGlyph } from './perception/perceptionGlyphs';
import { usePerceptionSetup } from './usePerceptionSetup';
import { VISUAL_PERCEPTION_MODE_ART } from './visualPerceptionArt';

interface VisualPerceptionRecipeProps {
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  onFileSelect: (files: File[]) => void;
  activeProviderId?: GenerationProviderId;
}

type StoredPerceptionParams = Omit<VisualPerceptionParams, 'annotations'> & {
  targetFocus: string;
  annotationsJson: string;
};

const MODULE_MESSAGES = ['workflow-dock'];
const MODES: readonly VisualPerceptionMode[] = ['normals', 'depth', 'segmentation', 'shader_sheet'];
const MARK_TOOLS: readonly MarkTool[] = ['point', 'box_2d'];

/** How a map reads a hard surface. Each rule has two answers, and the first is the default. */
const READING_RULES = {
  normals: [
    {
      key: 'occlusionRule',
      name: 'perceive.blockers',
      options: [
        {
          id: 'preserve',
          label: 'perception.normals.occluders.keep',
          hint: 'perception.normals.occluders.keepHint',
        },
        {
          id: 'remove_occluder',
          label: 'perception.normals.occluders.remove',
          hint: 'perception.normals.occluders.removeHint',
        },
      ],
    },
    {
      key: 'mirrorRule',
      name: 'perception.normals.mirrors',
      options: [
        {
          id: 'flat_plane',
          label: 'perception.normals.mirrors.flat',
          hint: 'perception.normals.mirrors.flatHint',
        },
        {
          id: 'reflected_scene',
          label: 'perception.normals.mirrors.reflection',
          hint: 'perception.normals.mirrors.reflectionHint',
        },
      ],
    },
    {
      key: 'mediumRule',
      name: 'perception.artwork',
      options: [
        {
          id: 'physical_medium',
          label: 'perception.normals.artwork.flat',
          hint: 'perception.normals.artwork.flatHint',
        },
        {
          id: 'depicted_3d',
          label: 'perception.normals.artwork.subject',
          hint: 'perception.normals.artwork.subjectHint',
        },
      ],
    },
  ],
  depth: [
    {
      key: 'transparentRule',
      name: 'perception.depth.glass',
      options: [
        {
          id: 'through_glass',
          label: 'perception.depth.glass.through',
          hint: 'perception.depth.glass.throughHint',
        },
        {
          id: 'first_surface',
          label: 'perception.depth.glass.surface',
          hint: 'perception.depth.glass.surfaceHint',
        },
      ],
    },
    {
      key: 'depictedRule',
      name: 'perception.artwork',
      options: [
        {
          id: 'flat_surface',
          label: 'perception.depth.artwork.flat',
          hint: 'perception.depth.artwork.flatHint',
        },
        {
          id: 'depicted_scene',
          label: 'perception.depth.artwork.scene',
          hint: 'perception.depth.artwork.sceneHint',
        },
      ],
    },
  ],
  segmentation: [],
  shader_sheet: [],
} as const;

function readPerceptionParams(stored: Record<string, unknown>): StoredPerceptionParams {
  const normalized = normalizeVisualPerceptionParams({
    ...stored,
    annotations: stored.annotations ?? stored.annotationsJson,
  });
  return {
    mode: normalized.mode,
    segmentationVariant: normalized.segmentationVariant,
    depthRange: normalized.depthRange,
    transparentRule: normalized.transparentRule,
    depictedRule: normalized.depictedRule,
    occlusionRule: normalized.occlusionRule,
    mirrorRule: normalized.mirrorRule,
    mediumRule: normalized.mediumRule,
    shaderPreset: normalized.shaderPreset,
    targetFocus: normalized.targetFocus ?? '',
    annotationsJson: marksJson(normalized.annotations ?? []),
  };
}

const marksJson = (marks: readonly VisualPerceptionAnnotation[]) =>
  marks.length > 0 ? serializeGeometricAnnotationsJson(marks) : '';

export const VisualPerceptionRecipe: React.FC<VisualPerceptionRecipeProps> = ({
  config,
  updateConfig,
  onFileSelect,
  activeProviderId = 'google',
}) => {
  const { t } = useT();
  const messagesReady = useModuleMessagesReady(MODULE_MESSAGES, registerDockMessages);
  // Read the params by content. Registration writes them back to `config`, so params that change
  // identity with every `config` would register themselves again, without end.
  const storedKey = JSON.stringify(
    config.recipeId === 'visual-perception' ? (config.recipeParams ?? {}) : {},
  );
  const params = useMemo(() => readPerceptionParams(JSON.parse(storedKey)), [storedKey]);
  const marks = useMemo(
    () => normalizePerceptionAnnotations(params.annotationsJson),
    [params.annotationsJson],
  );
  useRecipeContextRegistration(updateConfig, 'visual-perception', params);
  const setParams = useCallback(
    (patch: Partial<StoredPerceptionParams>) =>
      updateConfig('recipeParams', { ...params, ...patch }),
    [params, updateConfig],
  );
  const { supported, ready, applyRecommended } = usePerceptionSetup(
    config,
    updateConfig,
    activeProviderId,
  );
  const instructions = useMemo(
    () => buildVisualPerceptionPrompt({ ...params, annotations: marks }),
    [marks, params],
  );

  const [tool, setTool] = useState<MarkTool>('point');
  const [nextColor, setNextColor] = useState<string>(VISUAL_PERCEPTION_MASK_PALETTE[0]!);
  const [selectedMark, setSelectedMark] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedButton = useRef<HTMLButtonElement>(null);
  if (!messagesReady) return null;

  const source = config.attachments.find((item) => !item.id.startsWith('mask-')) ?? null;
  const sourceSrc = source?.dataUrl || source?.sourceUrl || null;
  const { mode, segmentationVariant, depthRange, shaderPreset } = params;
  const canMark =
    mode === 'segmentation' &&
    (segmentationVariant === 'geometric' || segmentationVariant === 'referring');
  // Marks go with the request in every mode, so they never hide.
  const showMarks = canMark || marks.length > 0;
  const selected = selectedMark !== null && selectedMark < marks.length ? selectedMark : null;
  const color = selected === null ? nextColor : marks[selected]!.mask_hex_color;

  const setMarks = (next: VisualPerceptionAnnotation[]) => {
    setCopied(false);
    if (next.length > marks.length)
      setNextColor(
        VISUAL_PERCEPTION_MASK_PALETTE[next.length % VISUAL_PERCEPTION_MASK_PALETTE.length]!,
      );
    setParams({ annotationsJson: marksJson(next) });
  };
  const removeMark = (index: number) => {
    setSelectedMark(null);
    setMarks(marks.filter((_, at) => at !== index));
  };

  const rules = READING_RULES[mode];
  const changed =
    Boolean(params.targetFocus) ||
    rules.some(({ key }) => params[key] !== VISUAL_PERCEPTION_DEFAULTS[key]);
  const closeAdvanced = () => {
    setAdvancedOpen(false);
    advancedButton.current?.focus();
  };
  const groupIcon = { width: 14, height: 14, 'aria-hidden': true } as const;

  /** The second choice depends on the mode: pictures in one well and the name in use. */
  const detail = <T extends string>(
    name: string,
    value: T,
    options: readonly { id: T; label: string; hint: string }[],
    onChange: (next: T) => void,
  ) => (
    <DockGroup>
      <span className="dock-name">{name}</span>
      <IconChoice<T>
        label={name}
        value={value}
        choices={options.map((option) => ({
          ...option,
          icon: <PerceptionGlyph kind={option.id} />,
        }))}
        onChange={onChange}
      />
      <ChoiceWord
        value={value}
        hint={options.find((option) => option.id === value)?.hint}
        words={options}
      />
    </DockGroup>
  );

  return (
    <WorkflowDockLayout
      title={t('create.workflow.title.visual-perception')}
      icon={<PerceptionIcon width={17} height={17} aria-hidden="true" />}
      stageActions={
        // The bar stays in every mode, so the picture keeps its size.
        <>
          {showMarks && sourceSrc ? (
            <>
              <span className="mark-count">
                {marks.length
                  ? t('perceive.marks.count', { count: marks.length })
                  : t('perceive.marks.empty')}
              </span>
              <button
                type="button"
                className="dock-icon-switch"
                aria-label={t('perceive.marks.undo')}
                data-tooltip={t('perceive.marks.undo')}
                disabled={!marks.length}
                onClick={() => removeMark(marks.length - 1)}
              >
                <UndoIcon width={18} height={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="dock-icon-switch"
                aria-label={t('perceive.marks.clear')}
                data-tooltip={t('perceive.marks.clear')}
                disabled={!marks.length}
                onClick={() => {
                  setSelectedMark(null);
                  setMarks([]);
                }}
              >
                <TrashIcon width={18} height={18} aria-hidden="true" />
              </button>
            </>
          ) : null}
        </>
      }
      stage={
        <div className="perception-stage">
          <div className="perception-picture">
            {sourceSrc ? (
              <StagePicture src={sourceSrc} label={t('perceive.picture')}>
                {showMarks ? (
                  <MarkLayer
                    marks={marks}
                    tool={tool}
                    color={nextColor}
                    canAdd={canMark}
                    selected={selected}
                    onSelect={setSelectedMark}
                    onChange={setMarks}
                  />
                ) : null}
              </StagePicture>
            ) : (
              <StageEmpty
                workflow="visual-perception"
                title={t('perceive.empty')}
                onFiles={onFileSelect}
              />
            )}
          </div>
          {supported ? null : (
            <p role="status" className="perception-warning">
              {t('perception.provider.unsupported')}
            </p>
          )}
        </div>
      }
      dock={
        <>
          <DockRow>
            <DockGroup name={t('perceive.map')}>
              <ChoiceTiles<VisualPerceptionMode>
                label={t('perceive.map')}
                value={mode}
                choices={MODES.map((id) => ({
                  id,
                  label: t(`perception.mode.${id}`),
                  hint: t(`perception.result.${id}`),
                  image: VISUAL_PERCEPTION_MODE_ART[id].card,
                }))}
                onChange={(next) => setParams({ mode: next })}
              />
            </DockGroup>
          </DockRow>
          <DockRow
            end={
              <AdvancedButton
                ref={advancedButton}
                open={advancedOpen}
                changed={changed}
                onToggle={() => (advancedOpen ? closeAdvanced() : setAdvancedOpen(true))}
              />
            }
          >
            {mode === 'segmentation'
              ? detail(
                  t('perceive.separate'),
                  segmentationVariant,
                  VISUAL_PERCEPTION_SEGMENTATION_VARIANTS.map((id) => ({
                    id,
                    label: t(`perception.segmentation.${id}`),
                    hint: t(`perception.segmentation.${id}Hint`),
                  })),
                  (next) => setParams({ segmentationVariant: next }),
                )
              : null}
            {mode === 'shader_sheet'
              ? detail(
                  t('perception.shader.presets'),
                  shaderPreset,
                  VISUAL_PERCEPTION_SHADER_PRESETS.map((id) => ({
                    id,
                    label: t(`perception.shader.${id}`),
                    hint: t(`perception.shader.${id}Hint`),
                  })),
                  (next) => setParams({ shaderPreset: next }),
                )
              : null}
            {mode === 'depth'
              ? detail(
                  t('perception.depth.scale'),
                  depthRange,
                  VISUAL_PERCEPTION_DEPTH_RANGES.map((id) => ({
                    id,
                    label: t(`perception.depth.scale.${id}`),
                    hint: t(`perception.depth.scale.${id}Hint`),
                  })),
                  (next) => setParams({ depthRange: next }),
                )
              : null}
            {mode === 'normals' ? (
              <DockGroup>
                <span className="dock-name">{t('perceive.legend')}</span>
                {CAMERA_SPACE_NORMAL_LEGEND.map((item) => (
                  <span key={item.axis} className="perception-key">
                    <span aria-hidden="true" style={{ background: item.hex }} />
                    {t(`perceive.legend.${LEGEND_KEYS[item.axis]}`)}
                  </span>
                ))}
              </DockGroup>
            ) : null}
            {showMarks ? (
              <DockGroup>
                {canMark ? (
                  <IconChoice<MarkTool>
                    label={t('perceive.tool')}
                    value={tool}
                    choices={MARK_TOOLS.map((id) => ({
                      id,
                      label: t(`perceive.tool.${id}`),
                      hint: t(`perceive.tool.${id}Hint`),
                      icon: <MarkToolGlyph tool={id} />,
                    }))}
                    onChange={setTool}
                  />
                ) : null}
                <ColorSwatches
                  label={t('perception.marks.color')}
                  anyLabel={t('perceive.color.any')}
                  value={color}
                  colors={VISUAL_PERCEPTION_MASK_PALETTE.map((hex) => ({
                    color: hex,
                    label: t('perceive.color', { hex }),
                  }))}
                  onChange={(hex) => {
                    if (selected === null) setNextColor(hex);
                    else
                      setMarks(
                        marks.map((mark, at) =>
                          at === selected ? { ...mark, mask_hex_color: hex } : mark,
                        ),
                      );
                  }}
                />
              </DockGroup>
            ) : null}
          </DockRow>
        </>
      }
      advanced={
        <AdvancedPanel
          open={advancedOpen}
          changed={changed}
          onClose={closeAdvanced}
          onReset={() =>
            setParams({
              targetFocus: '',
              ...Object.fromEntries(rules.map(({ key }) => [key, VISUAL_PERCEPTION_DEFAULTS[key]])),
            })
          }
        >
          <AdvancedGroup title={t('perceive.group.reading')} icon={<ReadingIcon {...groupIcon} />}>
            {rules.map(({ key, name, options }) => {
              const current = options.find((option) => option.id === params[key]) ?? options[0];
              return (
                <AdvancedRow
                  key={key}
                  label={t(name)}
                  hint={t(current.hint)}
                  auto={{
                    active: current === options[0],
                    onAuto: () => setParams({ [key]: options[0].id }),
                  }}
                  stack
                >
                  <TextChoice<string>
                    label={t(name)}
                    value={current.id}
                    choices={options.map((option) => ({ id: option.id, label: t(option.label) }))}
                    onChange={(next) => setParams({ [key]: next })}
                  />
                </AdvancedRow>
              );
            })}
            <AdvancedRow label={t('perceive.focus')} hint={t('perceive.focus.hint')} stack>
              <DraftInput
                label={t('perceive.focus')}
                placeholder={t('perceive.focus.example')}
                value={params.targetFocus}
                onChange={(targetFocus) => setParams({ targetFocus })}
              />
            </AdvancedRow>
          </AdvancedGroup>
          {marks.length ? (
            <AdvancedGroup
              title={t('perceive.marks')}
              icon={<MarkToolGlyph tool={marks[0]!.kind} />}
            >
              {marks.map((mark, index) => (
                <div
                  key={index}
                  className="mark-row"
                  data-selected={index === selected || undefined}
                >
                  <span
                    className="mark-chip"
                    aria-hidden="true"
                    style={{ '--mark': mark.mask_hex_color } as React.CSSProperties}
                  >
                    {index + 1}
                  </span>
                  <DraftInput
                    label={t('perception.marks.label', { index: index + 1 })}
                    placeholder={t('perceive.mark.name')}
                    maxLength={80}
                    value={mark.label ?? ''}
                    onChange={(label) =>
                      setMarks(
                        marks.map((item, at) =>
                          at === index ? { ...item, label: label || undefined } : item,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="dock-icon-switch"
                    aria-label={t('perception.marks.remove', { index: index + 1 })}
                    data-tooltip={t('perception.marks.remove', { index: index + 1 })}
                    onClick={() => removeMark(index)}
                  >
                    <TrashIcon width={15} height={15} aria-hidden="true" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="perception-copy"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(serializeGeometricAnnotationsJson(marks))
                    .then(() => setCopied(true));
                }}
              >
                <CopyIcon width={14} height={14} aria-hidden="true" />
                {t(copied ? 'perceive.marks.copied' : 'perception.marks.copyJson')}
              </button>
            </AdvancedGroup>
          ) : null}
          <AdvancedGroup title={t('perceive.group.result')} icon={<ResultIcon {...groupIcon} />}>
            <div className="perception-example">
              <img src={VISUAL_PERCEPTION_MODE_ART[mode].card} alt="" draggable={false} />
              <p>{t(`perception.result.${mode}`)}</p>
            </div>
            <AdvancedRow
              label={t('perceive.file')}
              hint={t('perception.result.info')}
              value={t('perceive.file.value')}
            />
            {applyRecommended ? (
              <AdvancedRow
                label={t('perceive.setup')}
                hint={t(
                  activeProviderId === 'google'
                    ? 'perception.provider.googleSetup'
                    : 'perception.provider.agySetup',
                )}
                value={t(ready ? 'perceive.setup.ready' : 'perceive.setup.changed')}
                auto={{ active: ready, onAuto: applyRecommended }}
              />
            ) : null}
            <details className="perception-words">
              <summary>{t('perception.instructions.show')}</summary>
              <pre className="custom-scrollbar">{instructions}</pre>
            </details>
          </AdvancedGroup>
        </AdvancedPanel>
      }
      advancedOpen={advancedOpen}
    />
  );
};

const LEGEND_KEYS = {
  '+Z': 'viewer',
  '-X': 'left',
  '+X': 'right',
  '+Y': 'up',
  '-Y': 'down',
} as const;
