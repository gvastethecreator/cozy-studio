import { IconX } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { WorkflowViewProps } from '../../lib/recipeModules/types';

/** Studio draws the first reference and handles removal without handing the view any asset. */
export function RecipeReferencePreview({
  attachments,
  updateConfig,
  removeLabel,
}: {
  attachments: WorkflowViewProps['config']['attachments'];
  updateConfig: WorkflowViewProps['updateConfig'];
  removeLabel: string;
}) {
  const first = attachments[0];
  if (!first) return null;
  return (
    <>
      <img
        src={first.dataUrl}
        alt=""
        className="pointer-events-none absolute inset-0 size-full object-cover opacity-20 blur-sm grayscale motion-safe:transition-[filter,opacity] motion-safe:duration-700 group-hover:grayscale-0"
      />
      <Button
        variant="ghost"
        type="button"
        aria-label={removeLabel}
        onClick={() =>
          updateConfig(
            'attachments',
            attachments.filter((attachment) => attachment.id !== first.id),
          )
        }
        className="pointer-events-auto absolute right-2 top-2 z-20 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-popover)] p-1.5 text-[color:var(--wb-ink)] transition-[background-color,color] hover:text-[color:var(--wb-danger)]"
      >
        <IconX width={14} height={14} />
      </Button>
    </>
  );
}
