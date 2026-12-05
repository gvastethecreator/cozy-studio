import type { TargetFamily } from '../prompting/dsl/types';
import type { VideoGeneratorId } from '../domain/video/generators';

export enum AnalysisPreset {
  GENERAL = 'General Analysis',
  REALISTIC = 'Photorealism & Optics',
  PORTRAIT = 'Portrait & Skin Texture',
  PRODUCT_PHOTOGRAPHY = 'Product Studio',
  ARCHITECTURAL = 'Architecture & Interior',
  FASHION_EDITORIAL = 'Fashion Editorial',
  MACRO_NATURE = 'Macro & Nature',
  CINEMATIC = 'Cinematic Composition',
  DIGITAL_ART = 'Digital Illustration',
  CONCEPT_ART = 'Concept Art (Game/Movie)',
  CHARACTER_DESIGN = 'Character Design Sheet',
  ANIME_MANGA = 'Anime & Manga Production',
  PIXEL_ART = 'Pixel Art & Retro',
  UI_DESIGN = 'UI/UX Interface',
  LOGO_VECTOR = 'Logo & Vector Graphics',
  INFOGRAPHIC = 'Infographic & Data Viz',
  GAME_ASSET = 'Game Asset (Isometric/3D)',
  /** Study a painting or print as an artwork (medium, technique, palette, materials). */
  ARTWORK = 'Artwork Study',
}

/** Stored values of the four retired video presets. They are read as `GENERAL`. */
export const RETIRED_VIDEO_PRESETS = [
  'Video General',
  'Video Cinematic Sequence',
  'Video Action & Physics',
  'Video Commercial/TVC',
] as const;

export enum PromptFormat {
  NATURAL = 'Natural Prose (Default)',
  OPENAI_GEN_1_5 = 'OpenAI Gen-Image 1.5 (Narrative)',
  DALLE_3 = 'DALL-E 3 Descriptive',
  STORYTELLING = 'Narrative Storytelling',
  FLUX_2_PRO = 'Flux.2 Pro (Ultra Detail)',
  FLUX_2_DEV = 'Flux.2 Dev (Technical)',
  FLUX_1_PRO = 'Flux 1.1 Pro (Legacy)',
  FLUX_STRUCTURED = 'Flux.1 Structured (JSON)',
  MIDJOURNEY_V7 = 'Midjourney v7 Standard',
  MIDJOURNEY_V6_1 = 'Midjourney v6.1 Standard',
  MIDJOURNEY_NIJI_7 = 'Niji Journey v7 (Anime)',
  Z_IMAGE_ATOMIC = 'Z-Image Atomic (Physical)',
  Z_IMAGE_PROMPT = 'Z-Image Standard',
  STABLE_DIFFUSION_3_5 = 'SD 3.5 Large',
  SDXL_REFINER = 'SDXL 1.0 (Positive/Negative)',
  COMFY_UI_JSON = 'ComfyUI JSON Graph',
  TECHNICAL_LORA = 'LoRA Training Caption',
  IDEOGRAM_2 = 'Ideogram 2.0 (Typography)',
  /** Image-to-video prompt for a generator family. Settings live in `InspectorState.video`. */
  VIDEO = 'Video',
  REACT_TAILWIND_CODE = 'React/Tailwind Component',
  JSON = 'JSON Data',
}

export enum PromptStyle {
  KODAK_PORTRA = 'Kodak Portra 400',
  KODAK_GOLD = 'Kodak Gold 200',
  CINESTILL = 'CineStill 800T',
  ILFORD_HP5 = 'Ilford HP5 Plus (B&W)',
  FUJI_VELVIA = 'Fuji Velvia 50',
  POLAROID_VINTAGE = 'Polaroid 600',
  WET_PLATE = 'Wet Plate Collodion',
  DOUBLE_EXPOSURE = 'Double Exposure',
  ANALOG_HORROR = 'Analog Horror / VHS',
  GAME_BOY_CAMERA = 'Game Boy Camera (2-bit)',
  CCTV_FOOTAGE = 'CCTV Security Footage',
  GO_PRO_POV = 'GoPro Wide Angle POV',
  TECHNICAL_DRAWING = 'Technical Blueprint',
  THERMAL_IMAGING = 'Thermal / FLIR',
  X_RAY_RADIOGRAPHIC = 'X-Ray Radiography',
  PCB_ETCHING = 'PCB Macro Photography',
  MICROSCOPE_SEM = 'Electron Microscope (SEM)',
  CROSS_SECTION = 'Cross-Section Cutaway',
  SATELLITE_IMAGERY = 'Satellite / Orthographic',
  LIDAR_SCAN = 'LiDAR Point Cloud',
  UNREAL_ENGINE_5 = 'Unreal Engine 5 Lumen',
  OCTANE_RENDER = 'Octane Render Path Tracing',
  CLAY_MATION_3D = 'Claymation / Plasticine',
  LOW_POLY = 'Low Poly (PS1 Style)',
  VOXEL_ART = 'Voxel Art (MagicaVoxel)',
  GLITCH_ART = 'Glitch Art / Datamosh',
  HOLOGRAPHIC = 'HOLOGRAPHIC Interface',
  PIXAR_STYLE = 'Pixar / Disney 3D',
  STUDIO_GHIBLI = 'Studio Ghibli (Hand Painted)',
  RENAISSANCE = 'High Renaissance',
  OIL_IMPASTO = 'Heavy Impasto Oil',
  WATERCOLOR_INK = 'Watercolor & Ink',
  LINE_ART = 'Minimal Line Art',
  UQIYO_E = 'Ukiyo-e Woodblock',
  DADAISM = 'Dadaism / Collage',
  FAUVISM = 'Fauvism',
  ART_NUVEAU = 'Art Nouveau',
  RISOGRAPH = 'Risograph Print',
  CHARCOAL_SKETCH = 'Charcoal Sketch',
  BAUHAUS = 'Bauhaus Design',
  BRUTALISM = 'Brutalism Architecture',
  CYBERPUNK = 'Cyberpunk 2077',
  SOLARPUNK = 'Solarpunk',
  BIO_PUNK = 'Biopunk / Organic Tech',
  STEAMPUNK = 'Steampunk',
  DARK_FANTASY = 'Dark Fantasy / Elden Ring',
  RETRO_WAVE = 'Synthwave / Retrowave',
  NOIR = 'Film Noir',
  DARK_ACADEMIA = 'Dark Academia',
  VAPORWAVE = 'Vaporwave Aesthetic',
  FRUTIGER_AERO = 'Frutiger Aero (2000s Tech)',
  Y2K_AESTHETIC = 'Y2K Futuristic',
  LIMINAL_CORE = 'Liminal Space',
  DREAMCORE = 'Dreamcore / Weirdcore',
  COTTAGECORE = 'Cottagecore',
  ACID_PIXIE = 'Acid Pixie / Grunge',
  GOTHIC_DARK = 'Gothic',
}

export enum PromptDetailLevel {
  BRIEF = 'Brief (Token Efficient)',
  BALANCED = 'Balanced',
  DETAILED = 'Detailed',
  EXTREME = 'Extreme (Max Density)',
}

/** Stored value of the retired single video format. Read as `VIDEO` with the prose family. */
export const LEGACY_VIDEO_DIRECTOR_FORMAT = 'Video Director (Runway/Kling)';

// --- VIDEO ---

/** Suave, media y fuerte. Changes the energy of action and camera, never the format. */
export type MotionIntensity = 'low' | 'medium' | 'high';
export const MOTION_INTENSITIES: readonly MotionIntensity[] = ['low', 'medium', 'high'];

/** One template per family, in `services/strategies/video.ts`. */
export type VideoFamily =
  | TargetFamily.VIDEO_PROSE
  | TargetFamily.VIDEO_SHOTLIST
  | TargetFamily.VIDEO_MOTION_LINE;

/** What the user picks in the inspector. The generator fixes the family. */
export interface VideoTargetSettings {
  generatorId: VideoGeneratorId;
  /** Seconds, for the generator's own duration field. Never written into the prompt text. */
  durationSeconds?: number;
  /** MiniMax-H3 only: add bracketed camera tags such as `[pan]` after the prose. Off by default. */
  cameraTags?: boolean;
}

/** One shot: one camera move. Ordered, without seconds. */
export interface VideoShot {
  id: string;
  action: string;
  camera: string;
  /** Energy of action and camera, 0–1. Drawn as height in the shot timeline. */
  energy: number;
}

/** The prompt for one intensity. Prose and one-sentence families have exactly one shot. */
export interface VideoTake {
  text: string;
  /** Short identity anchor (only what persists). Empty for the one-sentence family. */
  anchor: string;
  shots: VideoShot[];
}

/** `PromptResult.contentVideo`. The three intensities are always stored together. */
export interface VideoPromptSet {
  family: VideoFamily;
  generatorId: VideoGeneratorId;
  durationSeconds?: number;
  cameraTags: boolean;
  /** Active generators of the same family, shown as "compatible with…". */
  compatibleGeneratorIds: VideoGeneratorId[];
  intensities: Record<MotionIntensity, VideoTake>;
}

export interface InspectorState {
  preset: AnalysisPreset;
  formats: string[];
  styles: string[];
  detailLevel: PromptDetailLevel;
  customInstructions: string;
  promptCount: number;
  /** Generator, duration and camera tags for `content_video`. Absent means the default generator. */
  video?: VideoTargetSettings;
  includeSemanticTags: boolean;

  // Custom Generation Toggles
  generateTechnicalReport: boolean;
  generateGeneralPrompts: boolean;
  selectedVariants: string[]; // e.g., 'replica', 'action', 'loop', 'character_sheet', 'inversion', 'time_lapse'
}
