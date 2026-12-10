import {
  comfyImageMetadataReader,
  comfyOutputSourceDetector,
} from './providers/comfy/outputSource';

/** Generation metadata that an imported image carries in its own file. */
export interface ImportedImageMetadata {
  prompt: string | null;
  negativePrompt: string | null;
  seed: number | null;
  model: string | null;
}

/** Reads a tool's embedded generation metadata from an imported file (ADR 0017). */
export interface ImageMetadataReader {
  readonly id: string;
  read(filePath: string): ImportedImageMetadata | null;
}

export interface OutputSourceDetectorInput {
  libraryDir: string;
  env: Record<string, string | undefined>;
  homeDir: string;
  pathExists: (candidatePath: string) => boolean;
}

/** Finds a tool's output folders to offer as External Output Source candidates (ADR 0017). */
export interface OutputSourceDetector {
  readonly id: string;
  detectFolders(input: OutputSourceDetectorInput): string[];
}

const IMAGE_METADATA_READERS: readonly ImageMetadataReader[] = [comfyImageMetadataReader];

const OUTPUT_SOURCE_DETECTORS: readonly OutputSourceDetector[] = [comfyOutputSourceDetector];

/** The first reader that finds metadata wins. */
export function readImportedImageMetadata(filePath: string): ImportedImageMetadata | null {
  for (const reader of IMAGE_METADATA_READERS) {
    const metadata = reader.read(filePath);
    if (metadata) return metadata;
  }
  return null;
}

export function detectOutputSourceFolders(input: OutputSourceDetectorInput): string[] {
  return OUTPUT_SOURCE_DETECTORS.flatMap((detector) => detector.detectFolders(input));
}
