import React from 'react';
import { AnalysisPreset, PromptDetailLevel } from '../types';
import { MediaUploader } from './MediaUploader';
import {
  IconSparkles,
  IconPalette,
  IconSidebar,
  IconCode,
  IconSliders,
  IconNetwork,
  IconActivity,
  IconLayers,
  IconTerminal,
  IconTarget,
} from './Icons';
import { useAppStore } from '../contexts/AppContext';
import { Button } from './ui/Button';
import { Select, Textarea, Label, Switch, Checkbox } from './ui/Form';

interface InspectorProps {
  id: string;
  width?: number;
  hideEmptyUploader: boolean;
  onOpenStyleCatalog: () => void;
  onOpenDrawer: (mode: 'formats' | 'styles' | 'refinement') => void;
}

export const Inspector: React.FC<InspectorProps> = ({
  id,
  width,
  hideEmptyUploader,
  onOpenDrawer,
  onOpenStyleCatalog,
}) => {
  const {
    isInspectorOpen,
    toggleInspector,
    currentSession,
    handleMediaUpload,
    updateInspectorState,
  } = useAppStore();

  const uploadedMedia = currentSession?.media || null;
  const state = currentSession?.inspectorState;
  const showUploader = uploadedMedia !== null || !hideEmptyUploader;

  return (
    <aside
      id={id}
      aria-label="Configuración del análisis"
      aria-hidden={!isInspectorOpen}
      inert={!isInspectorOpen}
      data-docked={width !== undefined}
      hidden={!isInspectorOpen}
      style={{ width }}
      className="studio-surface wizard-inspector"
    >
      <div className="flex h-full w-full flex-col overflow-y-auto overscroll-contain">
        {!currentSession ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-2 p-5 text-center text-app-muted"
            role="status"
          >
            <IconActivity className="size-5" aria-hidden="true" />
            <span>Sincronizando...</span>
          </div>
        ) : (
          <>
            <div className="border-b border-app-line p-3">
              <div
                className={`flex items-center justify-between gap-2 ${showUploader ? 'mb-3' : ''}`}
              >
                <div className="flex items-center gap-2">
                  <div className="wizard-action-icon">
                    <IconSparkles className="w-4 h-4" />
                  </div>
                  <h2 className="wizard-section-title">Configuración</h2>
                </div>
                <button
                  type="button"
                  onClick={toggleInspector}
                  aria-label="Cerrar inspector"
                  className="studio-ghost-control wizard-inspector-close"
                >
                  <IconSidebar className="h-4 w-4" />
                </button>
              </div>
              {showUploader && (
                <MediaUploader
                  onUpload={handleMediaUpload}
                  currentMedia={uploadedMedia}
                  variant="compact"
                />
              )}
            </div>

            {state && (
              <div className="space-y-4 p-3">
                <div className="studio-list-row space-y-3 p-3">
                  <Label
                    label="Resultados a Generar"
                    icon={<IconTarget className="w-3 h-3 text-brand-400" />}
                  />
                  <div className="space-y-3">
                    <Switch
                      label="Reporte Técnico"
                      checked={state.generateTechnicalReport}
                      onChange={(checked) =>
                        updateInspectorState({ generateTechnicalReport: checked })
                      }
                    />
                    <Switch
                      label="Prompts Generales"
                      checked={state.generateGeneralPrompts}
                      onChange={(checked) =>
                        updateInspectorState({ generateGeneralPrompts: checked })
                      }
                    />
                    <div className="space-y-2 border-t border-app-line pt-2">
                      <Label label="Variantes Micro" />
                      <div className="grid grid-cols-2 gap-3">
                        {[
                          { id: 'replica', label: 'Réplica' },
                          { id: 'character_sheet', label: 'Char Sheet' },
                          { id: 'action', label: 'Acción' },
                          { id: 'loop', label: 'Bucle' },
                          { id: 'time_lapse', label: 'Time Lapse' },
                          { id: 'inversion', label: 'Inversión' },
                        ].map((variant) => (
                          <Checkbox
                            key={variant.id}
                            label={variant.label}
                            checked={state.selectedVariants?.includes(variant.id) || false}
                            onChange={() => {
                              const isSelected = state.selectedVariants?.includes(variant.id);
                              const newVariants = isSelected
                                ? state.selectedVariants?.filter((v) => v !== variant.id) || []
                                : [...(state.selectedVariants || []), variant.id];
                              updateInspectorState({ selectedVariants: newVariants });
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <Select
                    label="Enfoque"
                    icon={<IconSliders className="w-3 h-3" />}
                    value={state.preset}
                    onChange={(e) =>
                      updateInspectorState({ preset: e.target.value as AnalysisPreset })
                    }
                    options={Object.values(AnalysisPreset)
                      .filter((preset) => !preset.toString().startsWith('Video'))
                      .map((preset) => ({ label: preset, value: preset }))}
                  />

                  <div className="space-y-3">
                    <Label label="Personalización" />
                    <Button
                      variant="secondary"
                      className="w-full"
                      onClick={() => onOpenDrawer('formats')}
                      icon={<IconCode className="w-4 h-4" />}
                    >
                      <span className="flex-1 text-left">Formato de Salida</span>
                      <IconSidebar className="w-3 h-3 opacity-50" />
                    </Button>
                    <Button
                      variant="secondary"
                      className="w-full"
                      onClick={() => onOpenDrawer('styles')}
                      icon={<IconPalette className="w-4 h-4" />}
                    >
                      <span className="flex-1 text-left">Estilo Visual</span>
                      <IconSidebar className="w-3 h-3 opacity-50" />
                    </Button>
                    <Button
                      variant="secondary"
                      className="w-full"
                      onClick={() => onOpenDrawer('refinement')}
                      icon={<IconLayers className="w-4 h-4" />}
                    >
                      <span className="flex-1 text-left">Detalles Técnicos</span>
                      <IconSidebar className="w-3 h-3 opacity-50" />
                    </Button>
                  </div>

                  <Select
                    label="Longitud del Prompt"
                    icon={<IconTerminal className="w-3 h-3" />}
                    value={state.detailLevel}
                    onChange={(e) =>
                      updateInspectorState({ detailLevel: e.target.value as PromptDetailLevel })
                    }
                    options={Object.values(PromptDetailLevel).map((level) => ({
                      label: level.split('(')[0].trim(),
                      value: level,
                    }))}
                  />

                  <Switch
                    label="Etiquetas Extra"
                    icon={<IconNetwork className="w-4 h-4" />}
                    checked={state.includeSemanticTags}
                    onChange={(checked) => updateInspectorState({ includeSemanticTags: checked })}
                    description="Añade tags descriptivos al final del análisis."
                  />
                </div>

                <div className="space-y-2">
                  <Textarea
                    label="Notas para la IA"
                    value={state.customInstructions}
                    onChange={(e) => updateInspectorState({ customInstructions: e.target.value })}
                    placeholder="Ej: Enfócate en la iluminación..."
                    rows={4}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={onOpenStyleCatalog}
                    icon={<IconPalette className="size-4" />}
                  >
                    Agregar estilo de Cozy
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
