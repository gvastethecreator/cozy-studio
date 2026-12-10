import path from 'node:path';
import type { ImageMetadataReader, OutputSourceDetector } from '../../outputSourceAdapters';
import { detectComfyInstalls } from './comfyInstallDetection';
import { extractComfyPngMetadata } from './comfyPngMetadata';

/** Prompt, negative prompt, model and seed from the PNG `prompt` chunk; never widget values. */
export const comfyImageMetadataReader: ImageMetadataReader = {
  id: 'comfy',
  read: (filePath) =>
    path.extname(filePath).toLowerCase() === '.png' ? extractComfyPngMetadata(filePath) : null,
};

/** Install detection also scans ~/ComfyUI and ~/comfy, so a missing folder is never offered. */
export const comfyOutputSourceDetector: OutputSourceDetector = {
  id: 'comfy',
  detectFolders: ({ libraryDir, env, homeDir, pathExists }) =>
    detectComfyInstalls({ libraryDir, env, homeDir, pathExists })
      .map((install) => install.outputDir)
      .filter((dir): dir is string => Boolean(dir)),
};
