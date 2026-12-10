// English texts for the shared depth model (Parallax, Relight). es.ts must have every key.
export const depthEn = {
  'depth.model.title': 'Depth model',
  'depth.model.ready': 'Ready',
  'depth.model.missing': 'Not downloaded',
  'depth.model.downloading': 'Downloading · {percent}%',
  'depth.model.failed': 'Download failed: {message}',
  'depth.model.about':
    '{model} · {license}. Runs in this browser and spends no image calls. Folder: {folder}',
  'depth.model.download': 'Download · {size}',
  'depth.model.downloadHint':
    'Downloads the depth model once from Hugging Face. Studio checks the file before it uses it.',
  'depth.model.cancel': 'Cancel',
  'depth.model.changeFolder': 'Change folder',
  'depth.model.defaultFolder': 'Use the default folder',
  'depth.model.remove': 'Remove the model',
  'depth.model.statusError': 'Depth model state unavailable: {message}',
  'depth.run.local': 'Estimate depth',
  'depth.run.localHint': 'Runs on this computer. Spends no image calls.',
  'depth.running': 'Estimating depth…',
  'depth.done': 'Depth ready · {backend} · {ms} ms',
} as const;

export type DepthMessages = typeof depthEn;
