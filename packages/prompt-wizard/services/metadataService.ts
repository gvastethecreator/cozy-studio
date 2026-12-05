import { logger } from '../lib/logger';

/**
 * Injects metadata (Prompt, Software version) into a JPEG Base64 string.
 * This ensures the generated assets carry their "DNA" even when downloaded.
 * `piexifjs` loads only here, on the first JPEG download.
 */
export const embedMetadata = async (base64Image: string, prompt: string): Promise<string> => {
  try {
    // 1. Validate Format
    if (!base64Image.startsWith('data:image/jpeg')) {
      // piexifjs only supports JPEG. If it's PNG/WebP, return as is.
      logger.warn('Metadata injection skipped: Not a JPEG image.');
      return base64Image;
    }

    const { default: piexif } = await import('piexifjs');

    // 2. Prepare EXIF Data Structure
    const zeroth: any = {};
    const exif: any = {};
    const gps: any = {};

    // 0th IFD: Basic Image Info
    zeroth[piexif.ImageIFD.Make] = 'Prompt Wizard AI';
    zeroth[piexif.ImageIFD.Model] = 'Generative Engine';
    zeroth[piexif.ImageIFD.Software] = 'Prompt Wizard v12.2';

    // Use ImageDescription for the full prompt text (widely supported)
    zeroth[piexif.ImageIFD.ImageDescription] = prompt;

    // Exif IFD: UserComment (Standard for metadata)
    // UserComment requires a specific encoding header
    exif[piexif.ExifIFD.UserComment] = prompt;

    const exifObj = { '0th': zeroth, Exif: exif, GPS: gps };

    // 3. Dump binary EXIF bytes
    const exifBytes = piexif.dump(exifObj);

    // 4. Insert into JPEG. piexif needs the whole data URL and returns one; bare base64 is
    // rejected as "not jpeg".
    return piexif.insert(exifBytes, base64Image);
  } catch (e) {
    logger.error('Failed to inject metadata:', e);
    return base64Image; // Fail safe: return original image
  }
};

/**
 * Trigger a browser download with the metadata-enriched image.
 * Supports both local Base64 strings and Remote HTTP URLs.
 */
export const downloadWithMetadata = async (imageUrl: string, filename: string, prompt: string) => {
  try {
    let finalData = imageUrl;

    // 1. Handle Remote URLs (Cloud Storage)
    // Browsers block cross-origin downloads on <a> tags. We must fetch as blob first.
    if (imageUrl.startsWith('http')) {
      const response = await fetch(imageUrl);
      if (!response.ok) throw new Error(`HTTP Error ${response.status}`);
      const blob = await response.blob();

      // Convert to Base64 to attempt metadata injection
      const reader = new FileReader();
      finalData = await new Promise((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }

    // 2. Inject Metadata (Only supports JPEG Base64)
    if (finalData.startsWith('data:image/jpeg')) {
      try {
        finalData = await embedMetadata(finalData, prompt);
      } catch (ex) {
        logger.warn('Metadata injection skipped due to error', ex);
      }
    }

    // 3. Trigger Download
    const a = document.createElement('a');
    a.href = finalData;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } catch (e) {
    logger.error('Download failed:', e);
    // Last Resort Fallback: Open in new tab if processing fails
    const a = document.createElement('a');
    a.href = imageUrl;
    a.target = '_blank';
    a.download = filename; // Try hint anyway
    a.click();
    throw e; // Propagate for UI handling
  }
};
