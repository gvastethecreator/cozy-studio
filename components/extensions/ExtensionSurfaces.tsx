import { lazy, Suspense, useState } from 'react';
import {
  useCodeExtensions,
  useExtensionDock,
  closeExtensionDock,
} from '../../lib/codeExtensionState';
import { extensionIcon } from '../../lib/extensionIcons';
import { useT } from '../../lib/i18n';
import { ErrorBoundary } from '../ErrorBoundary';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '../ui/sheet';

const ExtensionView = lazy(() => import('./ExtensionView'));

export function ExtensionViews({ extensionViewId }: { extensionViewId: string | null }) {
  const { t } = useT();
  const extensions = useCodeExtensions();
  const [visited, setVisited] = useState<string[]>([]);
  const mounted = visited.filter((id) =>
    extensions.some((item) => item.id === id && item.state === 'enabled' && item.keepMounted),
  );
  if (extensionViewId && !mounted.includes(extensionViewId)) mounted.push(extensionViewId);
  if (visited.join() !== mounted.join()) setVisited(mounted);
  return mounted.map((id) => (
    <div
      key={id}
      hidden={id !== extensionViewId}
      className="workbench-canvas relative min-w-0 flex-1 overflow-hidden"
    >
      <ErrorBoundary fallbackMessage={t('errorBoundary.view')}>
        <Suspense fallback={<LazySurfaceFallback label={t('app.loading.extension')} />}>
          <ExtensionView extensionId={id} active={id === extensionViewId} />
        </Suspense>
      </ErrorBoundary>
    </div>
  ));
}

export function ExtensionDock({ selectedImageIds }: { selectedImageIds: readonly string[] }) {
  const dock = useExtensionDock();
  const extensions = useCodeExtensions();
  const { t, language } = useT();
  const [last, setLast] = useState(dock);
  const panel = dock ?? last;
  const extension = extensions.find(
    (item) => item.id === panel?.extensionId && item.state === 'enabled',
  );
  if (!extension || !panel) {
    if (last) setLast(null);
    return null;
  }
  if (dock && last !== dock) setLast(dock);
  const action = extension.viewActions?.find((item) => item.id === panel.handoff.action);
  const Icon = extensionIcon(extension);
  return (
    <Sheet
      key={extension.id}
      open={!!dock}
      modal={false}
      side="right"
      onOpenChange={(open) => {
        if (!open) closeExtensionDock();
      }}
    >
      <SheetContent backdrop={false} keepMounted className="w-full sm:max-w-md">
        <div className="flex items-center gap-3 pr-10">
          <Icon size={20} aria-hidden="true" />
          <div className="min-w-0">
            <SheetTitle className="break-words">
              {action?.labels[language] ?? extension.title}
            </SheetTitle>
            <SheetDescription>{extension.title}</SheetDescription>
          </div>
        </div>
        <ErrorBoundary fallbackMessage={t('errorBoundary.view')}>
          <Suspense fallback={<LazySurfaceFallback label={t('app.loading.extension')} />}>
            <ExtensionView
              extensionId={extension.id}
              active={!!dock}
              selectedImageIds={selectedImageIds}
            />
          </Suspense>
        </ErrorBoundary>
      </SheetContent>
    </Sheet>
  );
}
