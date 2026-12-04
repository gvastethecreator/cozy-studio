import { UploadedMedia, SessionMode } from './core';
import { InspectorState } from './ai';
import type { CozyGenerationLink } from '../domain/integrations/cozy';
import type { AnalysisResult } from '../domain/analysis/contracts';
import type { ManualAnalysisExchange } from '../domain/analysis/exchange';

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
  contentVideo?: string;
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

export interface UsageLogEntry extends UsageRecord {
  id: string;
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

export interface LabMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  attachments?: UploadedMedia[];
  selectedOptions?: string[];
  suggestedOptions?: { id: string; label: string }[];
  generatedPrompt?: string;
  expertId?: string;
  modelUsed?: string;
  generatedImage?: string;
}

export interface LabConsultationResponse {
  analysis: string;
  suggestedOptions: { id: string; label: string }[];
  basePrompt: string;
}

export interface TechnicalSurface {
  material: string;
  finish: string;
  roughness: number; // 0-1
  metalness: number; // 0-1
  ior?: number;
  confidence?: number; // 0-100
}

export interface TemporalSegment {
  timestamp_range: string;
  action: string;
  camera_behavior: string;
  technical_note: string;
  recreation_prompt?: string;
}

export interface TextureAsset {
  id: string;
  label: string;
  physical_properties: string;
  macro_prompt: string;
  tiling_logic?: string;
  generatedImage?: string;
}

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
  harmony: {
    scheme: string;
    description: string;
    psychological_impact: string;
  };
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
  };
  surfaces: TechnicalSurface[];
  crops?: {
    id: string;
    label: string;
    box_2d: number[];
    isolated_prompt: string;
    generatedImage?: string;
  }[];
  temporal: {
    camera_movement: string;
    pacing: string;
    motion_intensity: string;
    pre_event_inference: string;
    post_event_prediction: string;
    kinetic_energy: string;
    segments?: TemporalSegment[];
  };
  actors: {
    identity: string;
    expression: string;
    pose_technical: string;
    attire_deconstruction: string;
  }[];
  keywords: string[];
  replication_guide: string;

  // V2 Expansions
  characterDesigns?: CharacterDesignAsset[];
  textures?: TextureAsset[];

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

export interface SpatialObject {
  id?: string;
  label: string;
  box_2d: number[];
  generatedImage?: string;
  technical_specs?: {
    material?: string;
    lighting?: string;
    narrative_signal?: string;
    isolated_prompt?: string;
  };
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
  spatialData?: SpatialObject[];
  detectedTags?: string[];
  visualAnalysis?: VisualAnalysis;
  sceneComposition?: SceneComposition;
  characterAnalysis?: any;
  labChat?: LabMessage[];
  isLocalOnly?: boolean;
  isDeleted?: boolean;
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
  isDirty?: boolean;
  isDeleted?: boolean;
  syncedAt?: number;
}

export type TrashType = 'WORKSPACE' | 'SESSION' | 'ASSET';

export interface TrashItem {
  id: string;
  type: TrashType;
  deletedAt: number;
  data: any;
  parentId?: string;
  originId?: string;
  workspaceId?: string;
}
