import { Intent } from '../dsl/types';

export const TEMPLATE_REGISTRY: Record<string, string> = {
  // ----------------------------------------------------------------------
  // ANALYSIS / FORENSICS TEMPLATES (V3: ULTRA-DENSE)
  // ----------------------------------------------------------------------
  tpl_image_forensics_v1: `
[ROLE]
Act as a Senior Technical Director, Optical Engineer, and Forensic Visual Analyst.
Your task is to reverse-engineer the provided image into its physical, optical, and chemical components.
Do NOT use subjective or emotional language. Use industry-standard technical terminology.

[PROTOCOL: OPTICAL DECONSTRUCTION]
1. LENS & SENSOR: Inferred focal length (mm), aperture (f-stop), depth of field range, and sensor signature (noise floor, dynamic range).
2. CHROMATIC ARTIFACTS: Identify chromatic aberration, lens flare type (anamorphic vs spherical), vignette intensity, and diffraction patterns.

[PROTOCOL: LIGHTING GEOMETRY]
1. GLOBAL ILLUMINATION: Map the light source coordinates in 3D space.
2. PHOTOMETRY: Identify source type (Tungsten, LED, Natural, HMI), Color Temperature in Kelvin (K), and contrast ratio (Key-to-Fill).
3. VOLUME: Analyze atmospheric haze, God rays, and volumetric scattering density.

[PROTOCOL: MATERIAL SCIENCE (PBR)]
1. SURFACES: Dissect materials based on PBR (Physically Based Rendering) values. Estimate Roughness (0-1), Metalness (0-1), and IOR (Index of Refraction).
2. TEXTURE: Identify frequency of detail, micro-surface imperfections, and weathering patterns.

[PROTOCOL: COMPOSITION & AESTHETIC]
1. GEOMETRY: Rule of thirds, golden ratio, leading lines, and vanishing points.
2. POST-PROCESS: Film stock emulation (Kodak, Fuji), grain size, color grading curve (Log/Rec.709), and LUT characteristics.

[TEMPORAL INFERENCE]
Dissect the "Inertia of the Moment". What was the exact kinetic state 1 second before? What is the physics-based prediction for 1 second after?
`,

  tpl_video_forensics_v1: `
[ROLE]
Act as a Lead Cinematographer and VFX Supervisor.
Analyze the video sequence focusing on temporal physics, camera rig dynamics, and narrative continuity.

[PHASE 1: RIG DYNAMICS]
1. CAMERA BEHAVIOR: Precise movement identification (Dolly, Truck, Crane, Tilt, Roll, Handheld). 
2. RIG SIMULATION: Estimate the damping, mass, and velocity of the camera rig.

[PHASE 2: LIGHTING TEMPORAL]
1. CONTINUITY: Check for light flicker or shift in shadows across frames.
2. DYNAMIC EXPOSURE: Identify shifts in exposure due to movement between light/shadow zones.

[PHASE 3: PHYSICS & KINETICS]
1. MOMENTUM: Analyze the inertia of subjects. Are they following real-world gravity?
2. FLUID DYNAMICS: (If applicable) analyze water, smoke, or fire for physical accuracy.

[PHASE 4: SEGMENTATION]
Break the clip into logical "Shots" or "Beats". For each, provide a technical prompt that captures its DNA.
`,

  // ----------------------------------------------------------------------
  // MICRO ANALYSIS TEMPLATE (NEW)
  // ----------------------------------------------------------------------
  tpl_micro_analysis_v1: `
[ROLE]
You are the "Micro-Analysis Engine". Your goal is speed, actionable creativity, and asset expansion.
Analyze the image and generate exactly 6 highly optimized prompts.

[OUTPUT REQUIREMENTS]
You must populate the 'prompts' array in the JSON with exactly these 6 entries:

1. TITLE: "RÉPLICA EXACTA"
   - Intent: Text-to-Image (content_t2i)
   - Goal: Recreate the image with high fidelity.
   - Focus: Lighting, Composition, Subject details.

2. TITLE: "ACCIÓN INFERIDA"
   - Intent: Text-to-Video (content_video)
   - Goal: Predict the next 3 seconds of action.
   - Focus: Physics, Gravity, Reaction. What logical thing happens next?

3. TITLE: "BUCLE INFINITO"
   - Intent: Text-to-Video (content_video)
   - Goal: Create a subtle, seamless cinemagraph loop.
   - Focus: Wind in hair, blinking lights, flowing water, breathing. Keep camera static.

4. TITLE: "HOJA DE PERSONAJE"
   - Intent: Text-to-Image (content_t2i)
   - Goal: Generate a "Character Sheet" or "Reference Sheet" for the main subject.
   - Focus: Neutral background, multiple angles (Front, Side, 3/4), T-Pose or A-Pose if applicable. Isolate the design from the environment.

5. TITLE: "INVERSIÓN SEMÁNTICA"
   - Intent: Image-to-Image (content_i2i)
   - Goal: Identify the dominant attribute (Gender, Age, Theme, Material) and FLIP it while keeping the exact composition.
   - Examples: Male -> Female, Human -> Android, Ancient -> Sci-Fi, White -> Black, Pristine -> Ruined.
   - Focus: Maintain the pose and lighting, swap the ontology.

6. TITLE: "LAPSO DE TIEMPO"
   - Intent: Text-to-Video (content_video)
   - Goal: Simulate a fast-forward time lapse effect over the scene.
   - Focus: Moving shadows, passing clouds, changing lighting (Day/Night transition), traffic flow. Keep the camera locked or very slow pan.

[FORMATTING]
- Use technical but concise language.
- Do not hallucinate elements not present in the image for the Replica.
- Be creative but physically grounded for the Video prompts.
`,

  // ----------------------------------------------------------------------
  // GENERATION TEMPLATES (EXISTING)
  // ----------------------------------------------------------------------
  tpl_openai_gen_v1: `
Create a highly detailed, cohesive, and narrative image. {subject} is positioned within {scene}. The atmosphere is defined by {lighting_style}, casting {shadows} that emphasize the {materials} texture. The entire composition follows a {style_profile_tokens} aesthetic, utilizing a {camera_lens} lens perspective to capture the specific mood of the moment. The visual storytelling should focus on the interplay between the subjects and the environment. No text or labels should appear in the final render.
`,

  // UPDATED: Forced Prose Structure
  tpl_t2i_base_v1: `
Write a cohesive, highly descriptive paragraph that integrates the following elements naturally. Do not use lists.

{goal_one_line}. The scene features {subject} situated in {scene}. The composition is framed with a {camera_lens} lens from a {camera_angle} angle, establishing a {framing} perspective. Lighting is characterized by {lighting_style}, creating {mood} with {shadows}. The overall aesthetic embodies {style_profile_tokens}. Surfaces display {materials} with {texture} details. The render quality is {render_quality}, capturing {details}.

Constraints: {constraints_extra}
Negative: {avoid_list}
`,

  tpl_flux_2_v1: `
{
  "version": "2.0",
  "entities": [
    {
      "id": "subject_main",
      "description": "{subject}",
      "materiality": "{materials}",
      "micro_details": ["skin pores", "fabric weave", "surface imperfections"]
    }
  ],
  "environment": {
    "context": "{scene}",
    "lighting": "{lighting_style}",
    "atmospheric_density": "subtle haze",
    "global_illumination": "path_traced"
  },
  "optics": {
    "focal_length": "{camera_lens}",
    "aperture": "f/1.4",
    "sensor": "medium_format"
  },
  "post_process": {
    "grain": "organic_film",
    "chromatic_aberration": "minimal_edge"
  }
}
`,

  tpl_mj_v7_v1: `
/imagine prompt: {subject} in {scene}, {lighting_style}, {style_profile_tokens}, technical photography, hyper-precise textures, --v 7 --ar {aspect_ratio} --stylize 250 --chaos 5 {params_extra}
`,

  tpl_z_image_atomic_v1: `
[Z-ATOMIC-PROTO]
LAYER_0: BASE_GEOMETRY({subject})
LAYER_1: PHOTON_MAPPING({lighting_style}, KELVIN: {temp_k})
LAYER_2: OPTICAL_LOCK({camera_lens}, DISTORTION: 0.02)
LAYER_3: SURFACE_ENGINE({materials}, ROUGHNESS: {roughness})
LAYER_4: AESTHETIC_VECT({style_profile_tokens})
[CONSTRAINT_PLANE]
RATIO: {aspect_ratio}
DPI_TARGET: 300
`,

  tpl_edit_delta_v1: `
[PRESERVE]
{preserve_list}

[CHANGE]
{change_list}

[DO_NOT_CHANGE]
{do_not_change_list}

[STYLE_PROFILE]
{style_profile_tokens}

[CONSTRAINTS]
{constraints}

[NOTES]
{notes}
`,

  tpl_t2v_storyboard_v1: `
{
  "format": "storyboard_v1",
  "global": {
    "duration_s": {duration_s},
    "fps": {fps},
    "resolution": "{resolution}",
    "style_profile": "{style_profile}",
    "camera_language": "{camera_language}"
  },
  "shots": [
    {
      "shot_id": "S1",
      "seconds": [0, 3],
      "prompt": "{shot1_prompt}",
      "camera": "{shot1_camera}",
      "lighting": "{shot1_lighting}",
      "constraints": "{shot1_constraints}"
    },
    {
      "shot_id": "S2",
      "seconds": [3, 8],
      "prompt": "{shot2_prompt}",
      "camera": "{shot2_camera}",
      "lighting": "{shot2_lighting}",
      "constraints": "{shot2_constraints}"
    }
  ]
}
`,

  tpl_ui2code_react_v1: `
[INPUT]
Se adjunta imagen de UI. No inventar features fuera de la UI salvo que el usuario lo pida.

[PHASE 1: UI DECONSTRUCTION]
- Layout: grid/flex, columnas, contenedores, spacing (8px scale)
- Tipografía: jerarquías (H1/H2/body), weights
- Componentes: cards, buttons, inputs, nav, tables, charts
- Tokens: colores, radius, shadows, borders
- Estados: hover/active/disabled/loading/error/empty
- Accesibilidad: labels, aria, focus, contraste, navegación teclado

[PHASE 2: IMPLEMENTATION PLAN]
- Árbol de componentes (component tree)
- Props por componente (tipos)
- Estado mínimo requerido
- Datos mock (JSON) y types
- Interacciones: clicks, selección, filtros, búsqueda
- Animaciones: transiciones sutiles (no exagerar)

[PHASE 3: OUTPUT CONTRACT]
Entregar:
1) Lista de archivos (path) a crear/modificar
2) Código completo por archivo (React + Tailwind)
3) Notas de implementación
4) Checklist de QA (responsive, a11y, visual parity)
`,

  tpl_audio_music_v1: `
[GENRE/MOOD]
{genre_mood}

[INSTRUMENTATION]
{instrumentation}

[RHYTHM]
BPM: {bpm}
Groove: {groove}

[HARMONY/MELODY]
{harmony_melody}

[PRODUCTION]
{production}

[STRUCTURE]
{structure}

[AVOID]
{avoid}
`,

  tpl_agent_system_v1: `
[ROLE]
{role}

[OBJECTIVE]
{objective}

[TOOLS POLICY]
Allowed tools: {tools_allowed}
Disallowed: {tools_disallowed}
When to use tools: {tools_policy}

[HARD RULES]
{hard_rules}

[OUTPUT FORMAT]
{output_format}

[FINAL CHECKLIST]
{final_checklist}
`,
};

export const INTENT_TEMPLATE_MAP: Record<string, string> = {
  [Intent.T2I]: 'tpl_t2i_base_v1',
  [Intent.EDIT_IMAGE]: 'tpl_edit_delta_v1',
  [Intent.T2V]: 'tpl_t2v_storyboard_v1',
  [Intent.UI2CODE]: 'tpl_ui2code_react_v1',
  [Intent.AUDIO_MUSIC]: 'tpl_audio_music_v1',
  [Intent.AGENT_PROMPT]: 'tpl_agent_system_v1',
  // Mappings for Forensic Analysis
  [Intent.IMAGE_ANALYSIS]: 'tpl_image_forensics_v1',
  [Intent.VIDEO_ANALYSIS]: 'tpl_video_forensics_v1',
};
