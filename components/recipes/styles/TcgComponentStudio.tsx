import { FileUploadInput } from '@/components/ui/file-upload';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { fetchStylePackFile } from '../../../lib/installedStylePacks';
import type { GeneratedImageWithConfig } from '../../../types';
import { buildTcgRecipeArtPrompt, resolveTcgRecipe } from './tcgComponentModel';
import type { TcgComponentAtlas, TcgFinish, TcgLayout, TcgRecipe } from './tcgComponentModel';
import { getRequiredTcgArtworkCount, getRequiredTcgMasks } from './tcgCardRenderer';
import type { TcgArtworkSource, TcgRenderInput } from './tcgCardRenderer';
import { getTcgCompositionReadiness, useTcgCompositionPreview } from './useTcgCompositionPreview';
import { t, useT } from '../../../lib/i18n';
import { downloadBlob } from '../../../utils/fileUtils';

export interface TcgComponentStudioProps {
  packId: string;
  query: string;
  images: GeneratedImageWithConfig[];
  onGenerateArtwork: (artPrompt: string) => void;
  isGenerating?: boolean;
}

interface TcgComponentStudioLoadedProps extends Omit<TcgComponentStudioProps, 'packId'> {
  atlas: TcgComponentAtlas;
}

type ArtworkChoice =
  | { kind: 'generated'; imageId: string }
  | { kind: 'upload'; dataUrl: string; fileName: string }
  | null;

interface MaskAsset {
  dataUrl: string;
  fileName: string;
}

interface CardFields {
  name: string;
  type: string;
  rules: string;
}

const EMPTY_ARTWORK_CHOICES: ArtworkChoice[] = [null, null, null, null];
const EMPTY_CARD_FIELDS: CardFields[] = [
  { name: '', type: '', rules: '' },
  { name: '', type: '', rules: '' },
  { name: '', type: '', rules: '' },
  { name: '', type: '', rules: '' },
];

function useTcgComponentStudioController({
  atlas,
  query,
  images,
  onGenerateArtwork,
  isGenerating = false,
}: TcgComponentStudioLoadedProps) {
  useT();
  const { finishes, layouts, recipes } = atlas;
  const initialRecipe = recipes[0]!;
  const [recipeId, setRecipeId] = useState<TcgRecipe['id']>(initialRecipe.id);
  const [finishId, setFinishId] = useState<TcgFinish['id']>(initialRecipe.finishId);
  const [layoutId, setLayoutId] = useState<TcgLayout['id']>(initialRecipe.layoutId);
  const [subjectPrompt, setSubjectPrompt] = useState('');
  const [artworkChoices, setArtworkChoices] = useState<ArtworkChoice[]>(EMPTY_ARTWORK_CHOICES);
  const [cardFields, setCardFields] = useState<CardFields[]>(EMPTY_CARD_FIELDS);
  const [maskAssets, setMaskAssets] = useState<Record<string, MaskAsset>>({});
  const [panoramaColumns, setPanoramaColumns] = useState<2 | 3>(2);
  const [activeFace, setActiveFace] = useState<0 | 1>(0);
  const [fileError, setFileError] = useState('');
  const [generationError, setGenerationError] = useState('');

  const selectedRecipe = recipes.find((entry) => entry.id === recipeId) ?? initialRecipe;
  const selectedFinish = finishes.find((entry) => entry.id === finishId) ?? finishes[0]!;
  const selectedLayout = layouts.find((entry) => entry.id === layoutId) ?? layouts[0]!;
  const imageById = useMemo(() => new Map(images.map((image) => [image.id, image])), [images]);
  const requiredArtworkCount = getRequiredTcgArtworkCount(layoutId);
  const requiredMaskKeys = getRequiredTcgMasks(finishId, layoutId, finishes);

  const artwork = useMemo<TcgArtworkSource[]>(
    () =>
      EMPTY_CARD_FIELDS.map((fields, index) => {
        const choice = artworkChoices[index];
        const src =
          choice?.kind === 'upload'
            ? choice.dataUrl
            : choice?.kind === 'generated'
              ? (imageById.get(choice.imageId)?.src ?? null)
              : null;
        return { ...fields, ...(cardFields[index] ?? fields), src };
      }),
    [artworkChoices, cardFields, imageById],
  );

  const maskSources = useMemo(
    () =>
      Object.fromEntries(Object.entries(maskAssets).map(([key, value]) => [key, value.dataUrl])),
    [maskAssets],
  );
  const renderInput = useMemo<TcgRenderInput>(
    () => ({
      layoutId,
      finishId,
      finishes,
      artwork,
      masks: maskSources,
      activeFace,
      panoramaColumns,
    }),
    [layoutId, finishId, finishes, artwork, maskSources, activeFace, panoramaColumns],
  );

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filterCatalog = <T extends { id: string; name: string; summary: string }>(
    entries: readonly T[],
  ) =>
    normalizedQuery
      ? entries.filter((entry) =>
          `${entry.id} ${entry.name} ${entry.summary}`
            .toLocaleLowerCase()
            .includes(normalizedQuery),
        )
      : [...entries];
  const matchedFinishes = filterCatalog(finishes);
  const matchedLayouts = filterCatalog(layouts);
  const matchedRecipes = filterCatalog(recipes);
  const filteredCatalogCount =
    matchedFinishes.length + matchedLayouts.length + matchedRecipes.length;

  const { canvasRef, renderError, setRenderError, rendering, renderHealth } =
    useTcgCompositionPreview(renderInput);
  const { selectedArtCount, canExport, selectedReasons } = getTcgCompositionReadiness({
    artwork,
    requiredArtworkCount,
    requiredMaskKeys,
    maskSources,
    renderInput,
    renderHealth,
    rendering,
    renderError,
  });

  const setRecipe = (newRecipeId: TcgRecipe['id']) => {
    const recipe = recipes.find((entry) => entry.id === newRecipeId);
    if (!recipe) return;
    setRecipeId(recipe.id);
    setFinishId(recipe.finishId);
    setLayoutId(recipe.layoutId);
    setActiveFace(0);
  };

  const updateCardField = (index: number, field: keyof CardFields, value: string) => {
    setCardFields((current) =>
      current.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, [field]: value } : entry,
      ),
    );
  };

  const updateArtworkChoice = (index: number, choice: ArtworkChoice) => {
    setArtworkChoices((current) =>
      current.map((entry, entryIndex) => (entryIndex === index ? choice : entry)),
    );
  };

  const handleArtworkUpload = async (index: number, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setFileError('');
    try {
      const dataUrl = await readFileAsDataUrl(file);
      updateArtworkChoice(index, { kind: 'upload', dataUrl, fileName: file.name });
    } catch (error) {
      setFileError(error instanceof Error ? error.message : t('tcg.error.readImage'));
    }
  };

  const handleMaskUpload = async (key: string, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setFileError('');
    try {
      if (!(await hasPngSignature(file)))
        throw new Error(t('tcg.error.maskNotPng', { file: file.name }));
      const dataUrl = await readFileAsDataUrl(file);
      setMaskAssets((current) => ({ ...current, [key]: { dataUrl, fileName: file.name } }));
    } catch (error) {
      setMaskAssets((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setFileError(error instanceof Error ? error.message : t('tcg.error.readMask'));
    }
  };

  const handleGenerate = () => {
    if (!subjectPrompt.trim()) {
      setGenerationError(t('tcg.error.subjectRequired'));
      return;
    }
    setGenerationError('');
    try {
      onGenerateArtwork(buildTcgRecipeArtPrompt(atlas, recipeId, subjectPrompt.trim()));
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : t('tcg.error.startGeneration'));
    }
  };

  const exportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas || !canExport) return;
    canvas.toBlob((blob) => {
      if (!blob) {
        setRenderError(t('tcg.error.exportPng'));
        return;
      }
      const name =
        (artwork[activeFace]?.name || 'tcg-composition')
          .trim()
          .replace(/[^\p{L}\p{N}_-]+/gu, '-')
          .replace(/^-+|-+$/g, '') || 'tcg-composition';
      const faceSuffix = layoutId === 'TCG-L009' ? (activeFace === 0 ? '-face-a' : '-face-b') : '';
      downloadBlob(blob, `${name}${faceSuffix}.png`);
    }, 'image/png');
  };

  const recipeResolution = resolveTcgRecipe(atlas, recipeId);
  const getArtworkSlotLabel = (index: number) => {
    if (layoutId === 'TCG-L009') return t(index === 0 ? 'tcg.slot.faceA' : 'tcg.slot.faceB');
    if (layoutId === 'TCG-L008') return t('tcg.slot.panelOfFour', { index: index + 1 });
    if (layoutId === 'TCG-L007') return t('tcg.slot.diptychPanel', { index: index + 1 });
    if (layoutId === 'TCG-L006') return t('tcg.slot.narrative', { index: index + 1 });
    return t('tcg.slot.mainArt');
  };

  return {
    finishes,
    layouts,
    recipes,
    recipeId,
    setRecipe,
    selectedRecipe,
    subjectPrompt,
    setSubjectPrompt,
    generationError,
    handleGenerate,
    isGenerating,
    recipeResolution,
    setFinishId,
    setLayoutId,
    layoutId,
    setActiveFace,
    selectedLayout,
    panoramaColumns,
    setPanoramaColumns,
    activeFace,
    finishId,
    selectedFinish,
    selectedArtCount,
    requiredArtworkCount,
    artworkChoices,
    getArtworkSlotLabel,
    updateArtworkChoice,
    images,
    handleArtworkUpload,
    cardFields,
    updateCardField,
    requiredMaskKeys,
    handleMaskUpload,
    maskAssets,
    fileError,
    exportPng,
    canExport,
    selectedReasons,
    canvasRef,
    rendering,
    renderError,
    normalizedQuery,
    filteredCatalogCount,
    query,
    matchedFinishes,
    matchedLayouts,
    matchedRecipes,
  };
}

type TcgComponentStudioViewModel = ReturnType<typeof useTcgComponentStudioController>;

function TcgComponentStudioView({ model }: { model: TcgComponentStudioViewModel }) {
  const {
    finishes,
    layouts,
    recipes,
    recipeId,
    setRecipe,
    setFinishId,
    setLayoutId,
    layoutId,
    setActiveFace,
    finishId,
    normalizedQuery,
    filteredCatalogCount,
    query,
    matchedFinishes,
    matchedLayouts,
    matchedRecipes,
  } = model;

  return (
    <div className="space-y-5" data-tcg-component-studio>
      <header className="space-y-1">
        <h2 className="text-base font-semibold text-[color:var(--wb-ink)]">{t('tcg.title')}</h2>
        <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">{t('tcg.intro')}</p>
      </header>

      <div className="grid min-w-0 gap-5">
        <div className="space-y-5">
          <TcgRecipePicker model={model} />

          <TcgLayoutControls model={model} />

          <TcgArtworkControls model={model} />

          <TcgMaskInputs model={model} />
        </div>

        <TcgCompositionPreview model={model} />
      </div>

      <details
        open={!!normalizedQuery}
        className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4"
      >
        <summary className="cursor-pointer text-sm font-semibold text-[color:var(--wb-ink)]">
          {t('tcg.atlas.summary', {
            total: finishes.length + layouts.length + recipes.length,
            count: filteredCatalogCount,
          })}
        </summary>
        {normalizedQuery && filteredCatalogCount === 0 ? (
          <p className="mt-3 text-xs text-[color:var(--wb-muted)]">
            {t('tcg.atlas.noMatch', { query })}
          </p>
        ) : null}
        <div className="mt-3 grid gap-4 lg:grid-cols-3">
          <CatalogGroup
            title={t('tcg.atlas.finishes')}
            count={finishes.length}
            entries={matchedFinishes}
            selectedId={finishId}
            onSelect={(id) => setFinishId(id as TcgFinish['id'])}
          />
          <CatalogGroup
            title={t('tcg.atlas.layouts')}
            count={layouts.length}
            entries={matchedLayouts}
            selectedId={layoutId}
            onSelect={(id) => {
              setLayoutId(id as TcgLayout['id']);
              setActiveFace(0);
            }}
          />
          <CatalogGroup
            title={t('tcg.atlas.recipes')}
            count={recipes.length}
            entries={matchedRecipes}
            selectedId={recipeId}
            onSelect={(id) => setRecipe(id as TcgRecipe['id'])}
          />
        </div>
      </details>
    </div>
  );
}

function TcgComponentStudioLoaded(props: TcgComponentStudioLoadedProps) {
  const view = useTcgComponentStudioController(props);
  return <TcgComponentStudioView model={view} />;
}

export const TcgComponentStudio: React.FC<TcgComponentStudioProps> = ({ packId, ...rest }) => {
  const [atlas, setAtlas] = useState<TcgComponentAtlas | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setAtlas(null);
    setError(null);
    fetchStylePackFile<TcgComponentAtlas>(packId, 'components')
      .then((loaded) => {
        if (!cancelled) setAtlas(loaded);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [packId]);

  if (error) {
    return (
      <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
        {error}
      </p>
    );
  }
  if (
    !atlas ||
    atlas.recipes.length === 0 ||
    atlas.finishes.length === 0 ||
    atlas.layouts.length === 0
  ) {
    return (
      <p className="text-xs text-[color:var(--wb-muted)]">
        {t('styleBrowser.loading.packComponents')}
      </p>
    );
  }
  return <TcgComponentStudioLoaded atlas={atlas} {...rest} />;
};

interface CatalogGroupProps {
  title: string;
  count: number;
  entries: Array<{ id: string; name: string; summary: string }>;
  selectedId: string;
  onSelect: (id: string) => void;
}

function CatalogGroup({ title, count, entries, selectedId, onSelect }: CatalogGroupProps) {
  const { t } = useT();
  return (
    <section aria-label={t('tcg.atlas.groupLabel', { title, count })} className="space-y-2">
      <h4 className="border-b border-[color:var(--wb-line)] pb-1 text-xs font-semibold text-[color:var(--wb-ink)]">
        {title} · {entries.length}/{count}
      </h4>
      <div className="max-h-80 space-y-1 overflow-y-auto pr-1">
        {entries.map((entry) => (
          <Button
            variant="ghost"
            key={entry.id}
            type="button"
            aria-pressed={entry.id === selectedId}
            onClick={() => onSelect(entry.id)}
            className={`block w-full rounded border px-2 py-1.5 text-left ${entry.id === selectedId ? 'border-[color:var(--wb-ink)] bg-[color:var(--wb-bg)]' : 'border-transparent hover:border-[color:var(--wb-line)]'}`}
          >
            <span className="block text-[11px] font-medium text-[color:var(--wb-ink)]">
              {entry.name}{' '}
              <span className="font-normal text-[color:var(--wb-dim)]">{entry.id}</span>
            </span>
            <span className="mt-0.5 block text-[10px] leading-relaxed text-[color:var(--wb-muted)]">
              {entry.summary}
            </span>
          </Button>
        ))}
      </div>
    </section>
  );
}

function getGeneratedImageLabel(image: GeneratedImageWithConfig, index: number) {
  const prompt = image.config.prompt?.trim();
  const label = prompt
    ? prompt.replace(/\s+/g, ' ')
    : t('tcg.generatedImage', { index: index + 1 });
  return `${label.slice(0, 76)}${label.length > 76 ? '…' : ''}`;
}

function faceButtonClass(active: boolean) {
  return `rounded border px-2.5 py-1 text-[11px] font-medium ${active ? 'border-[color:var(--wb-ink)] bg-[color:var(--wb-ink)] text-[color:var(--wb-bg)]' : 'border-[color:var(--wb-line)] text-[color:var(--wb-muted)]'}`;
}

async function hasPngSignature(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  return (
    bytes.length === signature.length && signature.every((value, index) => bytes[index] === value)
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(t('tcg.error.readFile', { file: file.name })));
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error(t('tcg.error.notImage', { file: file.name })));
    };
    reader.readAsDataURL(file);
  });
}

function TcgRecipePicker({
  model,
}: {
  model: Pick<
    TcgComponentStudioViewModel,
    | 'recipes'
    | 'recipeId'
    | 'setRecipe'
    | 'selectedRecipe'
    | 'subjectPrompt'
    | 'setSubjectPrompt'
    | 'generationError'
    | 'handleGenerate'
    | 'isGenerating'
    | 'recipeResolution'
    | 'setFinishId'
    | 'setLayoutId'
  >;
}) {
  const {
    recipeId,
    setRecipe,
    selectedRecipe,
    subjectPrompt,
    setSubjectPrompt,
    generationError,
    handleGenerate,
    isGenerating,
    recipeResolution,
    setFinishId,
    setLayoutId,
  } = model;
  const { t } = useT();

  return (
    <section
      aria-labelledby="tcg-recipe-heading"
      className="space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="tcg-recipe-heading" className="text-sm font-semibold text-[color:var(--wb-ink)]">
          {t('tcg.recipe.heading')}
        </h3>
        <span className="text-[10px] text-[color:var(--wb-dim)]">
          {t('tcg.recipe.count', { count: model.recipes.length })}
        </span>
      </div>
      <label
        htmlFor="tcg-recipe"
        className="block text-xs font-medium text-[color:var(--wb-muted)]"
      >
        {t('tcg.recipe.label')}
      </label>
      <Select<string>
        modal={false}
        id="tcg-recipe"
        value={String(recipeId)}
        onValueChange={(nextValue: string | null) =>
          setRecipe((nextValue ?? '') as TcgRecipe['id'])
        }
        items={[
          ...[
            model.recipes.map((recipe) => ({
              value: String(recipe.id),
              label: String(recipe.name) + ' ' + '—' + ' ' + String(recipe.id),
            })),
          ]
            .flat()
            .filter((item) => item != null && typeof item === 'object'),
        ]}
      >
        <SelectTrigger className="w-full rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-3 py-2 text-sm text-[color:var(--wb-ink)]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {model.recipes.map((recipe) => (
            <SelectItem key={recipe.id} value={String(recipe.id)}>
              {recipe.name} — {recipe.id}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
        {selectedRecipe.summary}
      </p>
      <p className="text-[11px] leading-relaxed text-[color:var(--wb-dim)]">
        {t('tcg.recipe.scope', { scope: selectedRecipe.secondaryScope })}
      </p>
      <label
        htmlFor="tcg-subject"
        className="block text-xs font-medium text-[color:var(--wb-muted)]"
      >
        {t('tcg.recipe.subject')}
      </label>
      <Textarea
        id="tcg-subject"
        value={subjectPrompt}
        onChange={(event) => setSubjectPrompt(event.currentTarget.value)}
        rows={3}
        placeholder={t('tcg.recipe.subjectPlaceholder')}
        className="w-full resize-y rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-3 py-2 text-sm text-[color:var(--wb-ink)] placeholder:text-[color:var(--wb-dim)]"
      />
      {generationError ? (
        <p role="alert" className="text-xs text-red-700">
          {generationError}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          type="button"
          onClick={handleGenerate}
          disabled={isGenerating}
          className="rounded border border-[color:var(--wb-ink)] bg-[color:var(--wb-ink)] px-3 py-2 text-xs font-semibold text-[color:var(--wb-bg)] disabled:cursor-not-allowed "
        >
          {isGenerating ? t('tcg.recipe.generating') : t('tcg.recipe.generate')}
        </Button>
        <span className="text-[10px] text-[color:var(--wb-dim)]">{t('tcg.recipe.promptNote')}</span>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-2 border-t border-[color:var(--wb-line)] pt-3">
        <p className="max-w-xl text-[11px] leading-relaxed text-[color:var(--wb-muted)]">
          {t('tcg.recipe.defaults', {
            finish: recipeResolution.finish.name,
            layout: recipeResolution.layout.name,
          })}
        </p>
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            setFinishId(selectedRecipe.finishId);
            setLayoutId(selectedRecipe.layoutId);
          }}
          className="rounded border border-[color:var(--wb-line)] px-2 py-1 text-[10px] font-medium text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
        >
          {t('tcg.recipe.restore')}
        </Button>
      </div>
    </section>
  );
}

function TcgLayoutControls({
  model,
}: {
  model: Pick<
    TcgComponentStudioViewModel,
    | 'layouts'
    | 'finishes'
    | 'layoutId'
    | 'setLayoutId'
    | 'setActiveFace'
    | 'selectedLayout'
    | 'panoramaColumns'
    | 'setPanoramaColumns'
    | 'activeFace'
    | 'finishId'
    | 'setFinishId'
    | 'selectedFinish'
  >;
}) {
  const {
    layoutId,
    setLayoutId,
    setActiveFace,
    selectedLayout,
    panoramaColumns,
    setPanoramaColumns,
    activeFace,
    finishId,
    setFinishId,
    selectedFinish,
  } = model;
  const { t } = useT();

  return (
    <section
      aria-labelledby="tcg-layout-finish-heading"
      className="space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="tcg-layout-finish-heading"
          className="text-sm font-semibold text-[color:var(--wb-ink)]"
        >
          {t('tcg.layout.heading')}
        </h3>
        <span className="text-[10px] text-[color:var(--wb-dim)]">
          {t('tcg.layout.count', { count: model.layouts.length })}
        </span>
      </div>
      <label
        htmlFor="tcg-layout"
        className="block text-xs font-medium text-[color:var(--wb-muted)]"
      >
        {t('tcg.layout.label')}
      </label>
      <Select<string>
        modal={false}
        id="tcg-layout"
        value={String(layoutId)}
        onValueChange={(nextValue: string | null) => {
          setLayoutId((nextValue ?? '') as TcgLayout['id']);
          setActiveFace(0);
        }}
        items={[
          ...[
            model.layouts.map((layout) => ({
              value: String(layout.id),
              label: String(layout.name) + ' ' + '—' + ' ' + String(layout.id),
            })),
          ]
            .flat()
            .filter((item) => item != null && typeof item === 'object'),
        ]}
      >
        <SelectTrigger className="w-full rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-3 py-2 text-sm text-[color:var(--wb-ink)]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {model.layouts.map((layout) => (
            <SelectItem key={layout.id} value={String(layout.id)}>
              {layout.name} — {layout.id}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
        {selectedLayout.summary}
      </p>
      {layoutId === 'TCG-L008' ? (
        <div className="space-y-1">
          <label
            htmlFor="tcg-panorama-columns"
            className="block text-xs font-medium text-[color:var(--wb-muted)]"
          >
            {t('tcg.layout.gridColumns')}
          </label>
          <Select<string>
            modal={false}
            id="tcg-panorama-columns"
            value={String(panoramaColumns)}
            onValueChange={(nextValue: string | null) =>
              setPanoramaColumns(Number(nextValue ?? '') as 2 | 3)
            }
            items={[
              { value: String(2), label: String(t('tcg.layout.columns', { count: 2 })) },
              { value: String(3), label: String(t('tcg.layout.columns', { count: 3 })) },
            ]}
          >
            <SelectTrigger className="rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-2 py-1 text-xs text-[color:var(--wb-ink)]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={String(2)}>{t('tcg.layout.columns', { count: 2 })}</SelectItem>
              <SelectItem value={String(3)}>{t('tcg.layout.columns', { count: 3 })}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-[10px] text-[color:var(--wb-dim)]">{t('tcg.layout.panoramaNote')}</p>
        </div>
      ) : null}
      {layoutId === 'TCG-L009' ? (
        <div className="flex flex-wrap gap-2" aria-label={t('tcg.layout.faceSelect')}>
          <Button
            variant="ghost"
            type="button"
            aria-pressed={activeFace === 0}
            onClick={() => setActiveFace(0)}
            className={faceButtonClass(activeFace === 0)}
          >
            {t('tcg.slot.faceA')}
          </Button>
          <Button
            variant="ghost"
            type="button"
            aria-pressed={activeFace === 1}
            onClick={() => setActiveFace(1)}
            className={faceButtonClass(activeFace === 1)}
          >
            {t('tcg.slot.faceB')}
          </Button>
          <span className="self-center text-[10px] text-[color:var(--wb-dim)]">
            {t('tcg.layout.faceExportNote')}
          </span>
        </div>
      ) : null}
      <div className="border-t border-[color:var(--wb-line)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[color:var(--wb-ink)]">
            {t('tcg.finish.heading')}
          </h3>
          <span className="text-[10px] text-[color:var(--wb-dim)]">
            {t('tcg.finish.count', { count: model.finishes.length })}
          </span>
        </div>
        <label
          htmlFor="tcg-finish"
          className="mt-2 block text-xs font-medium text-[color:var(--wb-muted)]"
        >
          {t('tcg.finish.label')}
        </label>
        <Select<string>
          modal={false}
          id="tcg-finish"
          value={String(finishId)}
          onValueChange={(nextValue: string | null) =>
            setFinishId((nextValue ?? '') as TcgFinish['id'])
          }
          items={[
            ...[
              model.finishes.map((finish) => ({
                value: String(finish.id),
                label: String(finish.name) + ' ' + '—' + ' ' + String(finish.id),
              })),
            ]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
          ]}
        >
          <SelectTrigger className="w-full rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-3 py-2 text-sm text-[color:var(--wb-ink)]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {model.finishes.map((finish) => (
              <SelectItem key={finish.id} value={String(finish.id)}>
                {finish.name} — {finish.id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="mt-2 text-xs leading-relaxed text-[color:var(--wb-muted)]">
          {selectedFinish.summary}
        </p>
        {selectedFinish.caution ? (
          <p className="mt-1 text-[10px] leading-relaxed text-[color:var(--wb-dim)]">
            {selectedFinish.caution}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function TcgArtworkControls({
  model,
}: {
  model: Pick<
    TcgComponentStudioViewModel,
    | 'selectedArtCount'
    | 'requiredArtworkCount'
    | 'artworkChoices'
    | 'getArtworkSlotLabel'
    | 'updateArtworkChoice'
    | 'images'
    | 'handleArtworkUpload'
    | 'cardFields'
    | 'updateCardField'
    | 'layoutId'
  >;
}) {
  const {
    selectedArtCount,
    requiredArtworkCount,
    artworkChoices,
    getArtworkSlotLabel,
    updateArtworkChoice,
    images,
    handleArtworkUpload,
    cardFields,
    updateCardField,
    layoutId,
  } = model;
  const { t } = useT();

  return (
    <section
      aria-labelledby="tcg-artwork-heading"
      className="space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="tcg-artwork-heading" className="text-sm font-semibold text-[color:var(--wb-ink)]">
          {t('tcg.art.heading')}
        </h3>
        <span className="text-[10px] text-[color:var(--wb-dim)]">
          {t('tcg.art.ready', { selected: selectedArtCount, required: requiredArtworkCount })}
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-[color:var(--wb-muted)]">
        {t('tcg.art.intro')}
      </p>
      {Array.from({ length: requiredArtworkCount }, (_, index) => {
        const choice = artworkChoices[index];
        const sourceSelectValue =
          choice?.kind === 'generated'
            ? choice.imageId
            : choice?.kind === 'upload'
              ? '__uploaded__'
              : '';
        const slotId = `tcg-art-${index + 1}`;
        return (
          <fieldset
            key={slotId}
            className="space-y-2 rounded border border-[color:var(--wb-line)] p-3"
          >
            <legend className="px-1 text-xs font-semibold text-[color:var(--wb-ink)]">
              {getArtworkSlotLabel(index)}
            </legend>
            <label
              htmlFor={`${slotId}-generated`}
              className="block text-[11px] font-medium text-[color:var(--wb-muted)]"
            >
              {t('tcg.art.generatedImage')}
            </label>
            <Select<string>
              modal={false}
              id={`${slotId}-generated`}
              value={String(sourceSelectValue)}
              onValueChange={(nextValue: string | null) => {
                const value = nextValue ?? '';
                if (value === '__uploaded__') return;
                updateArtworkChoice(index, value ? { kind: 'generated', imageId: value } : null);
              }}
              items={[
                { value: String(''), label: String(t('tcg.art.none')) },
                ...[
                  choice?.kind === 'upload'
                    ? {
                        value: String('__uploaded__'),
                        label: String(t('tcg.art.localFile', { file: choice.fileName })),
                      }
                    : null,
                ]
                  .flat()
                  .filter((item) => item != null && typeof item === 'object'),
                ...[
                  images.map((image, imageIndex) => ({
                    value: String(image.id),
                    label: String(getGeneratedImageLabel(image, imageIndex)),
                  })),
                ]
                  .flat()
                  .filter((item) => item != null && typeof item === 'object'),
              ]}
            >
              <SelectTrigger className="w-full rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-2 py-2 text-xs text-[color:var(--wb-ink)]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={String('')}>{t('tcg.art.none')}</SelectItem>
                {choice?.kind === 'upload' ? (
                  <SelectItem value={String('__uploaded__')}>
                    {t('tcg.art.localFile', { file: choice.fileName })}
                  </SelectItem>
                ) : null}
                {images.map((image, imageIndex) => (
                  <SelectItem key={`${image.id}-${imageIndex}`} value={String(image.id)}>
                    {getGeneratedImageLabel(image, imageIndex)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label
              htmlFor={`${slotId}-file`}
              className="block text-[11px] font-medium text-[color:var(--wb-muted)]"
            >
              {t('tcg.art.orUpload')}
            </label>
            <FileUploadInput
              id={`${slotId}-file`}

              accept="image/*"
              onChange={(event) => {
                void handleArtworkUpload(index, event);
              }}
              className="block w-full text-xs text-[color:var(--wb-muted)] file:mr-2 file:rounded file:border file:border-[color:var(--wb-line)] file:bg-[color:var(--wb-bg)] file:px-2 file:py-1 file:text-xs file:text-[color:var(--wb-ink)]"
            />
            {choice?.kind === 'upload' ? (
              <p className="text-[10px] text-[color:var(--wb-dim)]">
                {t('tcg.art.localFile', { file: choice.fileName })}
              </p>
            ) : null}
            <details className="pt-1">
              <summary className="cursor-pointer text-[11px] font-medium text-[color:var(--wb-muted)]">
                {t('tcg.art.editData')}
              </summary>
              <div className="mt-2 space-y-2">
                <label
                  htmlFor={`${slotId}-name`}
                  className="block text-[10px] font-medium text-[color:var(--wb-muted)]"
                >
                  {t('tcg.art.name')}
                </label>
                <Input
                  id={`${slotId}-name`}
                  value={cardFields[index]?.name ?? ''}
                  maxLength={90}
                  onChange={(event) => updateCardField(index, 'name', event.currentTarget.value)}
                  className="w-full rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-2 py-1.5 text-xs text-[color:var(--wb-ink)]"
                />
                <label
                  htmlFor={`${slotId}-type`}
                  className="block text-[10px] font-medium text-[color:var(--wb-muted)]"
                >
                  {t('tcg.art.type')}
                </label>
                <Input
                  id={`${slotId}-type`}
                  value={cardFields[index]?.type ?? ''}
                  maxLength={90}
                  onChange={(event) => updateCardField(index, 'type', event.currentTarget.value)}
                  className="w-full rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-2 py-1.5 text-xs text-[color:var(--wb-ink)]"
                />
                <label
                  htmlFor={`${slotId}-rules`}
                  className="block text-[10px] font-medium text-[color:var(--wb-muted)]"
                >
                  {t('tcg.art.rules')}
                </label>
                <Textarea
                  id={`${slotId}-rules`}
                  value={cardFields[index]?.rules ?? ''}
                  maxLength={600}
                  rows={3}
                  onChange={(event) => updateCardField(index, 'rules', event.currentTarget.value)}
                  className="w-full resize-y rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] px-2 py-1.5 text-xs text-[color:var(--wb-ink)]"
                />
              </div>
            </details>
          </fieldset>
        );
      })}
      {layoutId === 'TCG-L012' ? (
        <p className="text-[10px] text-[color:var(--wb-dim)]">{t('tcg.art.artPlateNote')}</p>
      ) : null}
    </section>
  );
}

function TcgMaskInputs({
  model,
}: {
  model: Pick<
    TcgComponentStudioViewModel,
    'requiredMaskKeys' | 'layoutId' | 'handleMaskUpload' | 'maskAssets' | 'fileError'
  >;
}): React.ReactElement {
  const { requiredMaskKeys, layoutId, handleMaskUpload, maskAssets, fileError } = model;
  const { t } = useT();

  return (
    <section
      aria-labelledby="tcg-masks-heading"
      className="space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="tcg-masks-heading" className="text-sm font-semibold text-[color:var(--wb-ink)]">
          {t('tcg.mask.heading')}
        </h3>
        <span className="text-[10px] text-[color:var(--wb-dim)]">
          {requiredMaskKeys.length} PNG
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-[color:var(--wb-muted)]">
        {t('tcg.mask.intro')}
      </p>
      {layoutId === 'TCG-L005' ? (
        <p className="rounded border border-amber-700/30 bg-amber-50 px-2 py-1.5 text-[10px] leading-relaxed text-amber-950">
          {t('tcg.mask.frameBreak')}
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {requiredMaskKeys.map((key) => {
          const id = `tcg-mask-${key}`;
          return (
            <div key={key} className="space-y-1 rounded border border-[color:var(--wb-line)] p-2">
              <label
                htmlFor={id}
                className="block text-[11px] font-medium text-[color:var(--wb-ink)]"
              >
                {t('tcg.mask.required', { key })}
              </label>
              <FileUploadInput
                id={id}

                accept="image/png,.png"
                onChange={(event) => {
                  void handleMaskUpload(key, event);
                }}
                className="block w-full text-[10px] text-[color:var(--wb-muted)] file:mr-1 file:rounded file:border file:border-[color:var(--wb-line)] file:bg-[color:var(--wb-bg)] file:px-1.5 file:py-1 file:text-[10px] file:text-[color:var(--wb-ink)]"
              />
              {maskAssets[key] ? (
                <p className="text-[10px] text-emerald-800">
                  {t('tcg.mask.loaded', { file: maskAssets[key].fileName })}
                </p>
              ) : (
                <p className="text-[10px] text-[color:var(--wb-dim)]">{t('tcg.mask.none')}</p>
              )}
            </div>
          );
        })}
      </div>
      {fileError ? (
        <p role="alert" className="text-xs text-red-700">
          {fileError}
        </p>
      ) : null}
    </section>
  );
}

function TcgCompositionPreview({
  model,
}: {
  model: React.ComponentProps<typeof TcgComponentStudioView>['model'];
}) {
  const {
    layoutId,
    activeFace,
    exportPng,
    canExport,
    selectedReasons,
    canvasRef,
    rendering,
    renderError,
  } = model;
  const { t } = useT();
  return (
    <section
      aria-labelledby="tcg-preview-heading"
      className="space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="tcg-preview-heading" className="text-sm font-semibold text-[color:var(--wb-ink)]">
          {t('tcg.preview.heading')}
        </h3>
        <Button
          variant="ghost"
          type="button"
          onClick={exportPng}
          disabled={!canExport}
          data-tooltip={canExport ? t('tcg.preview.exportTitle') : selectedReasons.join('\n')}
          className="rounded border border-[color:var(--wb-ink)] px-3 py-2 text-xs font-semibold text-[color:var(--wb-ink)] disabled:cursor-not-allowed "
        >
          {t('tcg.preview.export')}
        </Button>
      </div>
      <p className="text-[11px] leading-relaxed text-[color:var(--wb-muted)]">
        {layoutId === 'TCG-L007'
          ? t('tcg.preview.diptych')
          : layoutId === 'TCG-L008'
            ? t('tcg.preview.panorama')
            : layoutId === 'TCG-L009'
              ? t('tcg.preview.face', { face: activeFace === 0 ? 'A' : 'B' })
              : t('tcg.preview.default')}
      </p>
      <div className="flex min-h-64 items-center justify-center overflow-auto rounded border border-[color:var(--wb-line)] bg-[#20252b] p-3">
        <canvas
          ref={canvasRef}
          aria-label={t('tcg.preview.canvasLabel')}
          className="block h-auto max-h-[72vh] max-w-full rounded shadow-lg"
        />
      </div>
      {rendering ? (
        <p role="status" className="text-xs text-[color:var(--wb-muted)]">
          {t('tcg.preview.updating')}
        </p>
      ) : null}
      {renderError ? (
        <p role="alert" className="text-xs text-red-700">
          {renderError}
        </p>
      ) : null}
      {!renderError && !canExport ? (
        <div
          role="status"
          className="space-y-1 rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-bg)] p-3"
        >
          <p className="text-xs font-medium text-[color:var(--wb-ink)]">
            {t('tcg.preview.completeAssets')}
          </p>
          <ul className="list-inside list-disc space-y-0.5 text-[10px] text-[color:var(--wb-muted)]">
            {selectedReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-[10px] leading-relaxed text-[color:var(--wb-dim)]">
        {t('tcg.preview.disclaimer')}
      </p>
    </section>
  );
}
