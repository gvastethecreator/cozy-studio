/**
 * Named colors for the Library's color filter and sort. Studio reads each image's palette on this
 * computer, without a model, and files every palette color under one of these names.
 * The order is the color sort order: the hue wheel, then the neutrals from light to dark.
 */
export const CATALOG_COLORS = [
  'red',
  'orange',
  'brown',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'white',
  'gray',
  'black',
] as const;

export type CatalogColorName = (typeof CATALOG_COLORS)[number];

/** One swatch per name, for menus and chips. */
export const CATALOG_COLOR_SWATCHES: Record<CatalogColorName, string> = {
  red: '#d93636',
  orange: '#f08c2e',
  brown: '#8a5a36',
  yellow: '#f2cf3a',
  green: '#3fa34d',
  teal: '#22a6a0',
  blue: '#3a6fd8',
  purple: '#8a4fc9',
  pink: '#ef7fb3',
  white: '#f5f5f2',
  gray: '#8e8e8e',
  black: '#1d1d1d',
};

/** One color of an image's palette: `share` is the part of the image it covers, 0 to 1. */
export interface CatalogPaletteColor {
  hex: string;
  share: number;
  name: CatalogColorName;
}

export function isCatalogColorName(value: unknown): value is CatalogColorName {
  return typeof value === 'string' && (CATALOG_COLORS as readonly string[]).includes(value);
}

/** The bit of a color name in `catalog_images.color_mask`. */
export function catalogColorBit(name: CatalogColorName) {
  return 1 << CATALOG_COLORS.indexOf(name);
}
