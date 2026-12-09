import { UploadedMedia, SessionMode } from './core';
import type { InspectorState, MotionIntensity, VideoPromptSet } from './ai';
import type { CozyGenerationLink } from '../domain/integrations/cozy';
import type { AnalysisProviderId, AnalysisResult } from '../domain/analysis/contracts';
import type { ManualAnalysisExchange } from '../domain/analysis/exchange';
import type { VideoGeneratorId } from '../domain/video/generators';

export interface PromptResult {
  cozyGenerations?: CozyGenerationLink[];
  id: string;
  title: string;
  content: string;
  contentT2I?: string;
  contentI2I?: string;
  timestamp: number;
  isSelected?: boolean;
  isFavorite?: boolean;
  generatedImage?: string;
  generatedImages?: string[];
  images?: string[];
  /** Three intensities for one generator family. */
  contentVideo?: VideoPromptSet;
  /** Plain video text of a report made before the three intensities. Read only; analyze again. */
  legacyVideoText?: string;
  /** When the user last edited the text. A new analysis keeps an edited prompt. */
  editedAt?: number;
  /** Slot for the agent's comparison of a generated result with the reference. */
  comparison?: AnalysisComparison;
  /** Kept when an older video render was already stored. New renders are not produced here. */
  generatedVideo?: string;
  tags?: string[];
  origin?: {
    preset?: string;
    format?: string;
    detailLevel?: string;
    styles?: string[];
  };
  trace?: any;
  usage?: UsageRecord;
}

export interface UsageRecord {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  timestamp: number;
  description?: string;
}

export interface AnalysisBatch {
  id: string;
  timestamp: number;
  title: string;
  summary: string;
  analysis: string;
  rawDescription?: string;
  cost?: number;
}

export interface TechnicalSurface {
  material: string;
  finish: string;
  roughness: number; // 0-1
  metalness: number; // 0-1
  ior?: number;
  confidence?: number; // 0-100
}

// --- COMPARE RESULT WITH REFERENCE (slot) ---

/** Agent text only. Delta E values are measured on demand and never stored. */
export interface AnalysisComparison {
  palette_diff: string;
  light_diff: string;
  composition_diff: string;
  corrected_prompt: string;
  /** Catalog image that was compared with the reference. */
  catalogImageId?: string;
  comparedAt?: number;
}

// --- PROMPTS PER ELEMENT ---

export const ELEMENT_KINDS = ['character', 'object', 'background', 'texture'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

/** A piece of the image with its own prompt. The agent proposes them; the user removes or adds. */
export interface PromptElement {
  id: string;
  kind: ElementKind;
  label: string;
  prompt: string;
  /** Part of the next "Generate selected" batch. */
  selected: boolean;
  /** `[ymin, xmin, ymax, xmax]`, 0–1000, like `crops[]`. Absent on pieces the user adds. */
  box_2d?: [number, number, number, number];
  /** Agent confidence in the box, 0–100. */
  confidence?: number;
  origin: 'analysis' | 'user';
  /** Cozy receipts of images made for this piece. Thumbnails are read by catalog id. */
  generations: CozyGenerationLink[];
}

// --- TECHNICAL SHEET ---

export const CAMERA_ANGLES = ['low', 'eye_level', 'high', 'overhead', 'dutch'] as const;
export type CameraAngle = (typeof CAMERA_ANGLES)[number];
export const CAMERA_FRAMINGS = ['detail', 'close_up', 'medium', 'wide'] as const;
export type CameraFraming = (typeof CAMERA_FRAMINGS)[number];
export const COMPOSITION_RULES = [
  'thirds',
  'centered',
  'diagonal',
  'golden_ratio',
  'symmetry',
  'leading_lines',
  'frame_within_frame',
  'other',
] as const;
export type CompositionRule = (typeof COMPOSITION_RULES)[number];

/** Image coordinates are 0–1000 on both axes, like `box_2d`. */
export interface FocalPoint {
  x: number;
  y: number;
  label: string;
  /** 0–100. */
  confidence?: number;
}

export interface GuideLine {
  /** Two to eight `[x, y]` points, 0–1000. */
  points: [number, number][];
  label?: string;
  /** 0–100. */
  confidence?: number;
}

/** Estimated by the agent. Every field is optional; the sheet falls back to the text fields. */
export interface ImageComposition {
  rule?: CompositionRule;
  focal_points?: FocalPoint[];
  guide_lines?: GuideLine[];
  /** 0–100. */
  confidence?: number;
}

/**
 * Measured in the browser from the session image. Only the browser writes it, never the
 * agent. Everything outside `measured` is an estimate.
 */
export interface MeasuredImageFacts {
  meanSaturation: number;
  meanBrightness: number;
  colorfulness: number;
  dominantHueDeg: number;
  contrastRatioTopPair: number | null;
}

export interface MeasuredImage {
  /** Dominant colors, largest area first. */
  palette: { hex: string; area_pct: number }[];
  /** 32 luma bins, each a share of the pixels (the bins sum to 1). */
  histogram: number[];
  /** Scalar metrics measured client-side alongside palette and histogram. */
  facts?: MeasuredImageFacts;
  /** Size of the measured, downscaled image. */
  w: number;
  h: number;
}

// --- ANALYSIS AS A COZY STYLE ---

/** Rewritten by the agent to transfer to other images: nothing specific to this subject. */
export interface TransferableStyle {
  color_and_tone: string;
  lighting_and_shadow: string;
  camera_and_composition: string;
  texture_and_material: string;
  /** Added in v3. Absent on v2 reports: the style editor leaves them pending. */
  aesthetic?: string;
  subject_treatment?: string;
  atmosphere_and_mood?: string;
  rendering_and_quality?: string;
  /** Proposed style name and tags. The style editor lets the user change them. */
  name?: string;
  tags?: string[];
}

// --- PROMPT ARCHIVE ---

export type PromptArchiveKind = 'prompt' | 'element' | 'video';

/** A prompt saved on purpose. Lives in its session; the Prompts view lists all sessions. */
export interface PromptArchiveEntry {
  id: string;
  kind: PromptArchiveKind;
  title: string;
  text: string;
  tags: string[];
  /** `PromptFormat` value, when the prompt has one. */
  format?: string;
  isFavorite?: boolean;
  createdAt: number;
  source: {
    resultId?: string;
    elementId?: string;
    intensity?: MotionIntensity;
    generatorId?: VideoGeneratorId;
  };
}

/** What `saveToPromptArchive` receives. Id, date and tags are added by the store. */
export type PromptArchiveInput = Omit<PromptArchiveEntry, 'id' | 'createdAt' | 'tags'> & {
  sessionId: string;
};

/** A piece the user adds: name and kind. Its prompt is typed or asked from the same agent. */
export type NewPromptElement = Pick<PromptElement, 'kind' | 'label'> & { prompt?: string };

// --- NEW JSON ASSET INTERFACES ---

export interface StyleExtractionJSON {
  visual_dna: {
    lighting_model: string;
    color_grading: string;
    texture_quality: string;
    artistic_technique: string;
  };
  technical_settings: {
    camera?: string;
    render_engine?: string;
    post_processing?: string;
  };
  magic_prompt_suffix: string; // The abstract style string to append to ANY prompt
  negative_prompt_addendum: string;
  generatedImage?: string;
}

export interface CharacterExtractionJSON {
  id: string;
  name_label: string;
  visual_identity: {
    anatomy: string;
    face_structure: string;
    hair: string;
    distinctive_features: string[];
  };
  attire: {
    clothing_base: string;
    accessories: string[];
    materiality: string;
  };
  pose_and_expression: string;
  recreation_prompt: string; // Prompt to generate ONLY this character in T-Pose or neutral
  generatedImage?: string;
}

export interface EnvironmentExtractionJSON {
  setting_type: string;
  spatial_layout: string;
  architecture_style: string;
  atmospheric_elements: string[];
  lighting_setup: string;
  isolated_prompt: string; // Prompt to generate empty environment
  generatedImage?: string;
}

export interface ExtendedColor {
  hex: string;
  name: string;
  role: 'primary' | 'secondary' | 'accent' | 'shadow' | 'highlight' | 'background';
  weight: number; // 0-100
}

export interface CharacterDesignAsset {
  id: string;
  label: string;
  sheet_prompt: string;
  portrait_prompt: string;
  attire_detail: string;
  generatedImage?: string;
  generatedPortrait?: string;
}

// --- NEW ANALYSIS MODULES V2 ---

export interface SceneNode {
  id: string;
  label: string;
  role: 'background' | 'midground' | 'foreground' | 'subject' | 'prop' | 'atmospheric';
  description: string;
  confidence: number;
}

export interface SceneRelationship {
  source: string; // label or ID
  target: string; // label or ID
  type: 'interacts_with' | 'looks_at' | 'holds' | 'illuminates' | 'obscures' | 'supports';
  description?: string;
}

export interface SceneGraph {
  summary: string;
  context: string; // Era, Clima, Interior/Exterior
  nodes: SceneNode[];
  relationships: SceneRelationship[];
}

export interface AntiSlopEntry {
  issue: string; // e.g. "Plastic Skin", "Generic Teal/Orange"
  severity: 'low' | 'medium' | 'high' | 'critical';
  confidence: number;
  evidence: string; // Description of where it is seen
  antidote: string; // How to fix it in prompt/edit
}

export interface AntiSlopScan {
  detected: boolean;
  score: number; // 0-100 Quality Score (100 = No Slop)
  flags: AntiSlopEntry[];
}

export interface RecreatePack {
  short_prompt: string;
  technical_prompt: string; // Dense, includes camera/light
  structured_prompt: string; // JSON representation
  negative_prompt: string;
}

export interface EditRecipeStep {
  tool: 'Curves' | 'Color Balance' | 'Lighting' | 'Texture' | 'Inpaint';
  action: string;
  value?: string; // "+10", "High Pass"
}

export interface EditRecipe {
  steps: EditRecipeStep[];
  software_suggestions: string[]; // "Lightroom", "Photoshop", "ComfyUI"
}

export interface VisualAnalysis {
  // Core V1
  palette: {
    hex: string;
    role: string;
    coverage: number;
    name?: string; // Added color name
  }[];
  aesthetic: {
    primary_style: string;
    fusion_technique: string;
    influences: string[];
    visual_balance: string;
    score?: number; // Aesthetic Score
  };
  lighting: {
    direction: string;
    contrast: string;
    temperature_k: number;
    source_type: string;
    falloff: string;
    global_illumination: string;
    confidence?: number;
    /** Key light azimuth, 0–360: 0 = from the camera, 90 = frame right, 180 = behind, 270 = frame left. */
    direction_deg?: number;
    /** Key light elevation, 0–90 degrees above the horizon. */
    elevation_deg?: number;
  };
  camera: {
    lens_mm: string;
    aperture_f: string;
    shutter_speed?: string;
    iso?: string;
    focus_type: string;
    depth_of_field: string;
    sensor_format: string;
    film_stock: string;
    confidence?: number;
    /** Estimated full-frame equivalent focal length, in mm. */
    lens_mm_eq?: number;
    /** Estimated f-number, such as 2.8. */
    aperture_num?: number;
    angle?: CameraAngle;
    framing?: CameraFraming;
  };
  composition?: ImageComposition;
  surfaces: TechnicalSurface[];
  crops?: {
    id: string;
    label: string;
    box_2d: number[];
    isolated_prompt: string;
    generatedImage?: string;
  }[];
  // V2 Expansions
  characterDesigns?: CharacterDesignAsset[];
  /** Absent on reports made before it: the UI asks to analyze again. */
  transferableStyle?: TransferableStyle;

  // Extraction Suite Upgrades V12.3
  extractedStyle?: StyleExtractionJSON;
  extractedCharacters?: CharacterExtractionJSON[];
  extractedEnvironment?: EnvironmentExtractionJSON;
  extendedPalette?: ExtendedColor[]; // Minimum 16 colors

  // New V2 Modules
  sceneGraph?: SceneGraph;
  antiSlop?: AntiSlopScan;
  recreatePack?: RecreatePack;
  editRecipe?: EditRecipe;
}

export interface SceneComposition {
  framing: string;
  perspective: string;
  focalPoints: string[];
  geometry: string;
  vanishing_points: number;
  rule_of_thirds_match?: boolean;
  visual_weight_distribution?: string;
}

export interface Session {
  analysisProvenance?: AnalysisResult['provenance'];
  manualAnalysis?: ManualAnalysisExchange;
  id: string;
  name: string;
  timestamp: number;
  mode: SessionMode;
  media?: UploadedMedia;
  results: PromptResult[];
  batches: AnalysisBatch[];
  version: number;
  createdAt: number;
  updatedAt: number;
  isAnalyzed: boolean;
  technicalAnalysis: string | null;
  thinkingProcess?: string; // CAPTURED THINKING PROCESS
  summary?: string;
  rawDescription?: string;
  visualMetadata?: any;
  inspectorState?: InspectorState;
  detectedTags?: string[];
  visualAnalysis?: VisualAnalysis;
  sceneComposition?: SceneComposition;
  characterAnalysis?: any;
  /** Pieces. Proposed by the last analysis plus the ones the user added. */
  elements?: PromptElement[];
  /** Measured in the browser when the session image is loaded or changed. */
  measured?: MeasuredImage;
  /** Send the analyzed image as reference when generating. Absent means yes. */
  useSourceReference?: boolean;
  /**
   * The analysis agent chosen in this session. Absent means the default in Settings, which
   * a choice here never changes.
   */
  analysisProviderId?: AnalysisProviderId;
  /** Cozy's image provider chosen in this session. Absent means the last one used. */
  imageProviderId?: string;
  /** Prompts saved on purpose (element prompts, video takes, edited prompts). */
  promptArchive?: PromptArchiveEntry[];
  isLocalOnly?: boolean;
  isDeleted?: boolean;
}

/** A Cozy receipt for a prompt (`resultId`) or a piece (`elementId`), matched by `requestId`. */
export type SessionReceipt =
  | { resultId: string; receipt: CozyGenerationLink }
  | { elementId: string; receipt: CozyGenerationLink };

/** `session.patch`. One transaction and one new version for the whole patch. */
export interface SessionPatch {
  /** When present it must be the stored version, or the patch fails with a conflict. */
  version?: number;
  /** Top-level keys that are replaced. `null` removes the key. `id` and `version` are not allowed. */
  set?: { [K in keyof Session]?: Session[K] | null };
  receipts?: SessionReceipt[];
}

/** What `session.save` and `session.patch` answer. */
export interface SessionWriteResult {
  session: Session;
  version: number;
  /** `session.patch` only: prompt or piece ids that no longer exist; their receipts were dropped. */
  missing?: string[];
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  version: number;
  sessions: Session[];
  /** Session ids removed on purpose. A later snapshot cannot put those reports back. */
  deletedSessionIds?: string[];
  /** Set only on the restore write. The merge consumes it and does not store it. */
  revivedSessionIds?: string[];
  color: string;
  /** The single "No project" tray. Its name is translated when it is shown. */
  inbox?: boolean;
  isDirty?: boolean;
  isDeleted?: boolean;
  syncedAt?: number;
}

export type TrashType = 'WORKSPACE' | 'SESSION';

export interface TrashItem {
  id: string;
  type: TrashType;
  deletedAt: number;
  data: any;
  parentId?: string;
  originId?: string;
  workspaceId?: string;
}
