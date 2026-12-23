import { z } from 'zod';
import type { CodeExtensionListItem, CodeExtensionsResponse } from './extensionApi/api';

// Studio reads these two fixed files from the package root. Neither is a manifest contribution.
export const EXTENSION_GUIDE_BYTES = 16 * 1024;
const steps = z
  .array(
    z
      .string()
      .min(1)
      .max(90)
      .regex(/^[^\r\n\u2028\u2029]+$/)
      .refine((step) => step === step.trim()),
  )
  .min(2)
  .max(4);
export const extensionUsageSchema = z.strictObject({
  schemaVersion: z.literal(1),
  en: steps,
  es: steps,
});
type ExtensionUsage = z.infer<typeof extensionUsageSchema>;

export type StudioExtensionListItem = CodeExtensionListItem & { usage?: ExtensionUsage };
export type StudioExtensionList = Omit<CodeExtensionsResponse, 'extensions'> & {
  extensions: StudioExtensionListItem[];
};
