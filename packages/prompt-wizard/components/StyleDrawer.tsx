import React, { useState, useMemo, useLayoutEffect, useRef, useId } from 'react';
import { useLatestRef } from '../../../hooks/useLatestRef';
import { PromptFormat, PromptStyle } from '../types';
import {
  IconX,
  IconSparkles,
  IconCode,
  IconBox,
  IconCpu,
  IconBrush,
  IconGhost,
  IconLayers,
  IconTerminal,
  IconFileCode,
  IconLayout,
  IconCheck,
  IconCamera,
  IconPalette,
  IconActivity,
} from './Icons';

interface StyleDrawerProps {
  offset?: number;
  mode: 'formats' | 'styles' | 'refinement';
  selectedItems: string[];
  customInstructions?: string;
  onToggle: (id: string) => void;
  onClose: () => void;
}

const CATEGORIES = {
  formats: [
    {
      id: 'openai',
      name: 'OpenAI Gen-Image (1.5)',
      icon: <IconActivity className="w-4 h-4" />,
      items: [PromptFormat.OPENAI_GEN_1_5, PromptFormat.DALLE_3],
    },
    {
      id: 'flux',
      name: 'Flux Family',
      icon: <IconCpu className="w-4 h-4" />,
      items: [
        PromptFormat.FLUX_2_PRO,
        PromptFormat.FLUX_2_DEV,
        PromptFormat.FLUX_1_PRO,
        PromptFormat.FLUX_STRUCTURED,
      ],
    },
    {
      id: 'midjourney',
      name: 'Midjourney & Niji',
      icon: <IconPalette className="w-4 h-4" />,
      items: [
        PromptFormat.MIDJOURNEY_V7,
        PromptFormat.MIDJOURNEY_V6_1,
        PromptFormat.MIDJOURNEY_NIJI_7,
      ],
    },
    {
      id: 'sd',
      name: 'Stable Diffusion',
      icon: <IconLayers className="w-4 h-4" />,
      items: [
        PromptFormat.STABLE_DIFFUSION_3_5,
        PromptFormat.SDXL_REFINER,
        PromptFormat.COMFY_UI_JSON,
        PromptFormat.TECHNICAL_LORA,
      ],
    },
    {
      id: 'z-image',
      name: 'Z-Image Atomic',
      icon: <IconBox className="w-4 h-4" />,
      items: [PromptFormat.Z_IMAGE_ATOMIC, PromptFormat.Z_IMAGE_PROMPT],
    },
    {
      id: 'text',
      name: 'Escritura & Código',
      icon: <IconFileCode className="w-4 h-4" />,
      items: [
        PromptFormat.NATURAL,
        PromptFormat.STORYTELLING,
        PromptFormat.REACT_TAILWIND_CODE,
        PromptFormat.JSON,
      ],
    },
  ],
  styles: [
    {
      id: 'analog',
      name: 'Film & Analog',
      icon: <IconCamera className="w-4 h-4" />,
      items: [
        PromptStyle.KODAK_PORTRA,
        PromptStyle.KODAK_GOLD,
        PromptStyle.CINESTILL,
        PromptStyle.ILFORD_HP5,
        PromptStyle.FUJI_VELVIA,
        PromptStyle.POLAROID_VINTAGE,
        PromptStyle.WET_PLATE,
        PromptStyle.DOUBLE_EXPOSURE,
        PromptStyle.ANALOG_HORROR,
        PromptStyle.GO_PRO_POV,
        PromptStyle.CCTV_FOOTAGE,
      ],
    },
    {
      id: 'tech',
      name: 'Science & Data',
      icon: <IconTerminal className="w-4 h-4" />,
      items: [
        PromptStyle.TECHNICAL_DRAWING,
        PromptStyle.THERMAL_IMAGING,
        PromptStyle.X_RAY_RADIOGRAPHIC,
        PromptStyle.PCB_ETCHING,
        PromptStyle.MICROSCOPE_SEM,
        PromptStyle.CROSS_SECTION,
        PromptStyle.SATELLITE_IMAGERY,
        PromptStyle.LIDAR_SCAN,
      ],
    },
    {
      id: '3d',
      name: 'Digital & 3D',
      icon: <IconBox className="w-4 h-4" />,
      /* FIX: Corrected typo CLAYMATION_3D to CLAY_MATION_3D */
      items: [
        PromptStyle.UNREAL_ENGINE_5,
        PromptStyle.OCTANE_RENDER,
        PromptStyle.CLAY_MATION_3D,
        PromptStyle.LOW_POLY,
        PromptStyle.VOXEL_ART,
        PromptStyle.GLITCH_ART,
        PromptStyle.HOLOGRAPHIC,
        PromptStyle.PIXAR_STYLE,
        PromptStyle.STUDIO_GHIBLI,
      ],
    },
    {
      id: 'art',
      name: 'Art History',
      icon: <IconBrush className="w-4 h-4" />,
      items: [
        PromptStyle.RENAISSANCE,
        PromptStyle.OIL_IMPASTO,
        PromptStyle.WATERCOLOR_INK,
        PromptStyle.LINE_ART,
        PromptStyle.UQIYO_E,
        PromptStyle.DADAISM,
        PromptStyle.FAUVISM,
        PromptStyle.ART_NUVEAU,
        PromptStyle.RISOGRAPH,
        PromptStyle.BAUHAUS,
        PromptStyle.BRUTALISM,
      ],
    },
    {
      id: 'internet',
      name: 'Internet Aesthetics',
      icon: <IconGhost className="w-4 h-4" />,
      items: [
        PromptStyle.FRUTIGER_AERO,
        PromptStyle.Y2K_AESTHETIC,
        PromptStyle.VAPORWAVE,
        PromptStyle.LIMINAL_CORE,
        PromptStyle.DREAMCORE,
        PromptStyle.CYBERPUNK,
        PromptStyle.SOLARPUNK,
        PromptStyle.BIO_PUNK,
        PromptStyle.RETRO_WAVE,
        PromptStyle.NOIR,
        PromptStyle.ACID_PIXIE,
      ],
    },
  ],
  refinement: [
    {
      id: 'lighting',
      name: 'Iluminación',
      icon: <IconSparkles className="w-4 h-4" />,
      items: [
        'Iluminación: Rembrandt (triángulo claroscuro)',
        'Iluminación: Split (cian/magenta neón)',
        'Iluminación: Gobo (sombras de ventana proyectadas)',
        'Iluminación: Volumétrica (rayos de luz, polvo atmosférico)',
        'Iluminación: Cáusticas (refracción de luz bajo el agua)',
        'Iluminación: Global (realismo por trazado de rayos)',
        'Iluminación: Hora dorada (sol cálido, sombras largas)',
        'Iluminación: Bioluminiscencia (orgánica)',
      ],
    },
    {
      id: 'optics',
      name: 'Cámara y Óptica',
      icon: <IconCamera className="w-4 h-4" />,
      items: [
        'Lente: Macro 100mm (detalles extremos)',
        'Lente: 35mm f/1.4 (contexto urbano)',
        'Lente: Anamórfica (bokeh ovalado, destellos azules)',
        'Lente: Tilt-Shift (efecto miniatura / maqueta)',
        'Lente: Fisheye 8mm (distorsión extrema)',
        'Efecto: Aberración cromática (desfase RGB en bordes)',
        'Efecto: Desenfoque cinético (velocidad dinámica)',
        'Efecto: Profundidad de campo (enfoque selectivo f/1.2)',
      ],
    },
    {
      id: 'texture',
      name: 'Materiales y Texturas',
      icon: <IconPalette className="w-4 h-4" />,
      items: [
        'Textura: Subsurface Scattering (piel/mármol traslúcido)',
        'Textura: Grano de película pesado (ISO 3200)',
        'Textura: Polvo y rayones superficiales (desgaste vintage)',
        'Textura: Aluminio cepillado / Brillo metálico',
        'Textura: Acabado cerámico mate (sin reflejos)',
        'Textura: Glitch VHS (artefactos de cinta magnética)',
        'Textura: Óxido y erosión por intemperie',
        'Textura: Fibra de carbono (patrón tejido)',
      ],
    },
    {
      id: 'composition',
      name: 'Composición',
      icon: <IconLayout className="w-4 h-4" />,
      items: [
        'Encuadre: Plano general extremo (dominio del paisaje)',
        'Encuadre: Simetría central (estilo Wes Anderson)',
        'Ángulo: Ojo de gusano (desde abajo, heroico)',
        'Ángulo: Ojo de pájaro (cenital planimétrico)',
        'Comp: Espiral de Fibonacci / Proporción áurea',
        'Comp: Alineación de regla de tercios',
        'Comp: Knolling (organización cenital de objetos)',
        'Perspectiva: Proyección isométrica de 30 grados',
      ],
    },
  ],
};

export const StyleDrawer: React.FC<StyleDrawerProps> = ({
  offset,
  mode,
  selectedItems,
  customInstructions = '',
  onToggle,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const drawerRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const close = useLatestRef(onClose);
  const categories = CATEGORIES[mode] || [];

  useLayoutEffect(() => {
    const drawer = drawerRef.current;
    const opener = document.activeElement;
    searchRef.current?.focus({ preventScroll: true });
    const handleClickOutside = (event: MouseEvent) => {
      if (event.target instanceof Node && !drawer?.contains(event.target)) close.current();
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    drawer?.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      drawer?.removeEventListener('keydown', handleEscape);
      if (drawer?.contains(document.activeElement) && opener instanceof HTMLElement) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [close]);

  const filteredCategories = useMemo(() => {
    if (!search) return categories;
    const lowSearch = search.toLowerCase();
    return categories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((item) => item.toLowerCase().includes(lowSearch)),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, search]);

  const info = getHeaderInfo();

  function getHeaderInfo() {
    switch (mode) {
      case 'formats':
        return {
          title: 'Formato de Salida',
          desc: 'Define la estructura técnica del prompt',
          icon: <IconCode className="w-4 h-4" />,
        };
      case 'styles':
        return {
          title: 'Estilos Visuales',
          desc: 'Selecciona la estética y el medio',
          icon: <IconSparkles className="w-4 h-4" />,
        };
      case 'refinement':
        return {
          title: 'Ajustes Técnicos',
          desc: 'Detalles de cámara, luz y materiales',
          icon: <IconPalette className="w-4 h-4" />,
        };
    }
  }

  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

  const renderSmartText = (text: string) => {
    if (mode !== 'refinement') return <span className="uppercase">{text}</span>;
    const lowerContext = customInstructions.toLowerCase();
    const display = text.includes(':') ? text.split(':')[1].trim() : text;
    const mainTerm = display.split(' ')[0].toLowerCase().replace(/[()]/g, '');

    return (
      <span className="font-mono flex flex-col">
        <span className="text-xs text-app-muted uppercase tracking-widest mb-0.5">
          {text.split(':')[0]}
        </span>
        <span
          className={`text-xs leading-tight ${lowerContext.includes(mainTerm) ? 'line-through opacity-40' : ''}`}
        >
          {display}
        </span>
      </span>
    );
  };

  return (
    <aside
      ref={drawerRef}
      aria-labelledby={headingId}
      className="studio-surface wizard-style-drawer"
      data-docked={offset !== undefined}
      style={
        offset === undefined
          ? undefined
          : { left: offset, width: `min(400px, calc(100% - ${offset}px))` }
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="studio-dialog-header">
          <div className="min-w-0">
            <h3 id={headingId} className="studio-dialog-title flex items-center gap-2">
              {info.icon}
              {info.title}
            </h3>
            <p className="mt-1 text-app-muted">{info.desc}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar opciones"
            className="studio-ghost-control"
          >
            <IconX className="size-4" />
          </button>
        </div>

        <div className="shrink-0 px-3 py-2">
          <label className="wizard-field-label" htmlFor={`${headingId}-search`}>
            Buscar opciones
          </label>
          <input
            ref={searchRef}
            id={`${headingId}-search`}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="studio-field mt-1 w-full"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2">
          {filteredCategories.length === 0 && (
            <p role="status" className="p-2 text-app-muted">
              No hay opciones que coincidan.
            </p>
          )}
          {filteredCategories.map((cat) => (
            <div key={cat.id} className="pb-3">
              <h4 className="mb-2 flex items-center gap-2 font-semibold">
                <span aria-hidden="true" className="text-app-muted">
                  {cat.icon}
                </span>
                {cat.name}
              </h4>
              <div className="grid grid-cols-1 gap-1">
                {cat.items.map((item) => {
                  const isSelected = selectedItems.includes(item);
                  const normalizedItem = normalize(item);
                  const isFullPresent =
                    mode === 'refinement' &&
                    customInstructions.split(',').some((p) => normalize(p) === normalizedItem);

                  const selected = isSelected || isFullPresent;

                  return (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onToggle(item)}
                      className="studio-list-row wizard-drawer-choice"
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {renderSmartText(item)}
                      </span>
                      {selected && (
                        <IconCheck className="size-4 shrink-0 text-app-accent" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="studio-dialog-actions">
          <button type="button" onClick={onClose} className="studio-ghost-control">
            Listo
          </button>
        </div>
      </div>
    </aside>
  );
};
