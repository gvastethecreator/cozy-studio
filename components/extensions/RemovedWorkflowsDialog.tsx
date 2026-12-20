import { useEffect, useState } from 'react';
import { useDialogPortalHost } from '../../hooks/useDialogFocus';
import { isRegisteredRecipeId } from '../../lib/recipeIds';
import { listCodeExtensions } from '../../services/studio-api/codeExtensions';
import { workflowOffers } from '../../services/studio-api/extensions';

async function readUpgrade() {
  const { pendingRecipeIds } = await workflowOffers();
  const removed = pendingRecipeIds.filter((id) => !isRegisteredRecipeId(id));
  if (!removed.length) return null;
  const { extensions } = await listCodeExtensions();
  const enabled = new Set(
    extensions
      .filter((item) => item.state === 'enabled')
      .flatMap((item) => item.workflows.map((workflow) => workflow.recipeId)),
  );
  const retired = removed.filter((id) => !enabled.has(id));
  if (!retired.length) return null;
  const { default: Dialog } = await import('./WorkflowOfferDialog');
  return { Dialog, retired, installed: extensions };
}

export function RemovedWorkflowsDialog({
  ready,
  onSettled,
}: {
  ready: boolean;
  onSettled: () => void;
}) {
  const otherDialog = useDialogPortalHost();
  const [offer, setOffer] = useState<Awaited<ReturnType<typeof readUpgrade>>>(null);
  useEffect(() => {
    if (!ready || otherDialog || offer) return;
    let active = true;
    // If startup loses the local server, leave the decision untouched for the next launch.
    const frame = requestAnimationFrame(() => {
      void readUpgrade()
        .catch(() => null)
        .then((result) => {
          if (!active) return;
          if (result) setOffer(result);
          else onSettled();
        });
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [ready, otherDialog, offer, onSettled]);

  if (!offer) return null;
  return <offer.Dialog retired={offer.retired} installed={offer.installed} onClose={onSettled} />;
}
