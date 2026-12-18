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
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[var(--wb-radius)]">
        <img
          src={first.dataUrl}
          alt=""
          className="size-full object-cover opacity-20 blur-sm grayscale motion-safe:transition-[filter,opacity] motion-safe:duration-700 group-hover:grayscale-0"
        />
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        type="button"
        aria-label={removeLabel}
        data-tooltip={removeLabel}
        onClick={() =>
          updateConfig(
            'attachments',
            attachments.filter((attachment) => attachment.id !== first.id),
          )
        }
        className="pointer-events-auto absolute right-0 bottom-full mb-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-popover)] text-[color:var(--wb-ink)] transition-[background-color,color] hover:text-[color:var(--wb-danger)]"
      >
        <IconX width={14} height={14} />
      </Button>
    </>
  );
}
