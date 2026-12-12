import type { RecipeId, BuiltInRecipeId } from '../types';
import { t, type TranslationKey } from './i18n';

type RegisteredRecipeId = BuiltInRecipeId;

export interface ActiveRecipeIndicator {
  id: RegisteredRecipeId;
  title: string;
  summary: string;
  toneClassName: string;
  dotClassName: string;
}

const ACTIVE_RECIPE_INDICATORS: Record<
  RegisteredRecipeId,
  ActiveRecipeIndicator & { title: TranslationKey; summary: TranslationKey }
> = {
  'animation-sequence': {
    id: 'animation-sequence',
    title: 'create.workflow.group.animation',
    summary: 'composer.indicator.summary.animation-sequence',
    toneClassName: 'border-orange-400/2 bg-orange-500/10 text-orange-100',
    dotClassName: 'bg-orange-300',
  },
  styles: {
    id: 'styles',
    title: 'nav.styles',
    summary: 'composer.indicator.summary.styles',
    toneClassName: 'border-fuchsia-400/2 bg-fuchsia-500/10 text-fuchsia-100',
    dotClassName: 'bg-fuchsia-300',
  },
  remaster: {
    id: 'remaster',
    title: 'create.workflow.title.remaster',
    summary: 'composer.indicator.summary.remaster',
    toneClassName: 'border-amber-400/2 bg-amber-500/10 text-amber-100',
    dotClassName: 'bg-amber-300',
  },
  'visual-perception': {
    id: 'visual-perception',
    title: 'composer.indicator.title.visual-perception',
    summary: 'composer.indicator.summary.visual-perception',
    toneClassName: 'border-cyan-400/2 bg-cyan-500/10 text-cyan-100',
    dotClassName: 'bg-cyan-300',
  },
  parallax: {
    id: 'parallax',
    title: 'composer.indicator.title.parallax',
    summary: 'composer.indicator.summary.parallax',
    toneClassName: 'border-sky-400/2 bg-sky-500/10 text-sky-100',
    dotClassName: 'bg-sky-300',
  },
  relight: {
    id: 'relight',
    title: 'create.workflow.title.relight',
    summary: 'composer.indicator.summary.relight',
    toneClassName: 'border-amber-400/2 bg-amber-500/10 text-amber-100',
    dotClassName: 'bg-amber-300',
  },
  'new-view': {
    id: 'new-view',
    title: 'create.workflow.title.new-view',
    summary: 'composer.indicator.summary.new-view',
    toneClassName: 'border-teal-400/2 bg-teal-500/10 text-teal-100',
    dotClassName: 'bg-teal-300',
  },
  layers: {
    id: 'layers',
    title: 'create.workflow.title.layers',
    summary: 'composer.indicator.summary.layers',
    toneClassName: 'border-violet-400/2 bg-violet-500/10 text-violet-100',
    dotClassName: 'bg-violet-300',
  },
  spritesheet: {
    id: 'spritesheet',
    title: 'create.workflow.title.spritesheet',
    summary: 'composer.indicator.summary.spritesheet',
    toneClassName: 'border-emerald-400/2 bg-emerald-500/10 text-emerald-100',
    dotClassName: 'bg-emerald-300',
  },
  'sprite-atlas': {
    id: 'sprite-atlas',
    title: 'create.workflow.title.sprite-atlas',
    summary: 'composer.indicator.summary.sprite-atlas',
    toneClassName: 'border-indigo-400/2 bg-indigo-500/10 text-indigo-100',
    dotClassName: 'bg-indigo-300',
  },
  cinematic: {
    id: 'cinematic',
    title: 'composer.indicator.title.cinematic',
    summary: 'composer.indicator.summary.cinematic',
    toneClassName: 'border-rose-400/2 bg-rose-500/10 text-rose-100',
    dotClassName: 'bg-rose-300',
  },
  'character-lab': {
    id: 'character-lab',
    title: 'recipe.characterLab.title',
    summary: 'composer.indicator.summary.character-lab',
    toneClassName: 'border-cyan-400/2 bg-cyan-500/10 text-cyan-100',
    dotClassName: 'bg-cyan-300',
  },
  character: {
    id: 'character',
    title: 'composer.indicator.title.character',
    summary: 'composer.indicator.summary.character',
    toneClassName: 'border-violet-400/2 bg-violet-500/10 text-violet-100',
    dotClassName: 'bg-violet-300',
  },
  camera: {
    id: 'camera',
    title: 'composer.indicator.title.camera',
    summary: 'composer.indicator.summary.camera',
    toneClassName: 'border-sky-400/2 bg-sky-500/10 text-sky-100',
    dotClassName: 'bg-sky-300',
  },
  timeline: {
    id: 'timeline',
    title: 'composer.indicator.title.timeline',
    summary: 'composer.indicator.summary.timeline',
    toneClassName: 'border-lime-400/2 bg-lime-500/10 text-lime-100',
    dotClassName: 'bg-lime-300',
  },
};

export function getActiveRecipeIndicator(
  recipeId: RecipeId | null | undefined,
): ActiveRecipeIndicator | null {
  if (!Object.hasOwn(ACTIVE_RECIPE_INDICATORS, recipeId ?? '')) return null;
  const indicator = ACTIVE_RECIPE_INDICATORS[recipeId as RegisteredRecipeId];
  return { ...indicator, title: t(indicator.title), summary: t(indicator.summary) };
}
