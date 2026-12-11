import type { RecipeId, BuiltInRecipeId } from '../types';

type RegisteredRecipeId = BuiltInRecipeId;

export interface ActiveRecipeIndicator {
  id: RegisteredRecipeId;
  title: string;
  summary: string;
  toneClassName: string;
  dotClassName: string;
}

const ACTIVE_RECIPE_INDICATORS: Record<RegisteredRecipeId, ActiveRecipeIndicator> = {
  'animation-sequence': {
    id: 'animation-sequence',
    title: 'Animation',
    summary: 'Frame GIF',
    toneClassName: 'border-orange-400/2 bg-orange-500/10 text-orange-100',
    dotClassName: 'bg-orange-300',
  },
  styles: {
    id: 'styles',
    title: 'Styles',
    summary: 'Style blend',
    toneClassName: 'border-fuchsia-400/2 bg-fuchsia-500/10 text-fuchsia-100',
    dotClassName: 'bg-fuchsia-300',
  },
  remaster: {
    id: 'remaster',
    title: 'Remaster',
    summary: 'Restore flow',
    toneClassName: 'border-amber-400/2 bg-amber-500/10 text-amber-100',
    dotClassName: 'bg-amber-300',
  },
  'visual-perception': {
    id: 'visual-perception',
    title: 'Perception',
    summary: 'RGB maps',
    toneClassName: 'border-cyan-400/2 bg-cyan-500/10 text-cyan-100',
    dotClassName: 'bg-cyan-300',
  },
  parallax: {
    id: 'parallax',
    title: 'Parallax',
    summary: 'Depth layers',
    toneClassName: 'border-sky-400/2 bg-sky-500/10 text-sky-100',
    dotClassName: 'bg-sky-300',
  },
  relight: {
    id: 'relight',
    title: 'Relight',
    summary: 'Key light',
    toneClassName: 'border-amber-400/2 bg-amber-500/10 text-amber-100',
    dotClassName: 'bg-amber-300',
  },
  'new-view': {
    id: 'new-view',
    title: 'New view',
    summary: 'Camera move',
    toneClassName: 'border-teal-400/2 bg-teal-500/10 text-teal-100',
    dotClassName: 'bg-teal-300',
  },
  layers: {
    id: 'layers',
    title: 'Layers',
    summary: 'Redrawn layers',
    toneClassName: 'border-violet-400/2 bg-violet-500/10 text-violet-100',
    dotClassName: 'bg-violet-300',
  },
  spritesheet: {
    id: 'spritesheet',
    title: 'Sprite Sheet',
    summary: 'Sprite grid',
    toneClassName: 'border-emerald-400/2 bg-emerald-500/10 text-emerald-100',
    dotClassName: 'bg-emerald-300',
  },
  'sprite-atlas': {
    id: 'sprite-atlas',
    title: 'Sprite Atlas',
    summary: 'Atlas build',
    toneClassName: 'border-indigo-400/2 bg-indigo-500/10 text-indigo-100',
    dotClassName: 'bg-indigo-300',
  },
  cinematic: {
    id: 'cinematic',
    title: 'Cinematic',
    summary: 'Shot plan',
    toneClassName: 'border-rose-400/2 bg-rose-500/10 text-rose-100',
    dotClassName: 'bg-rose-300',
  },
  'character-lab': {
    id: 'character-lab',
    title: 'Character Lab',
    summary: 'Action set',
    toneClassName: 'border-cyan-400/2 bg-cyan-500/10 text-cyan-100',
    dotClassName: 'bg-cyan-300',
  },
  character: {
    id: 'character',
    title: 'Character',
    summary: 'Sheet spec',
    toneClassName: 'border-violet-400/2 bg-violet-500/10 text-violet-100',
    dotClassName: 'bg-violet-300',
  },
  camera: {
    id: 'camera',
    title: 'Camera',
    summary: 'View orbit',
    toneClassName: 'border-sky-400/2 bg-sky-500/10 text-sky-100',
    dotClassName: 'bg-sky-300',
  },
  timeline: {
    id: 'timeline',
    title: 'Timeline',
    summary: 'Frame chain',
    toneClassName: 'border-lime-400/2 bg-lime-500/10 text-lime-100',
    dotClassName: 'bg-lime-300',
  },
};

export function getActiveRecipeIndicator(
  recipeId: RecipeId | null | undefined,
): ActiveRecipeIndicator | null {
  return Object.hasOwn(ACTIVE_RECIPE_INDICATORS, recipeId ?? '')
    ? ACTIVE_RECIPE_INDICATORS[recipeId as RegisteredRecipeId]
    : null;
}
