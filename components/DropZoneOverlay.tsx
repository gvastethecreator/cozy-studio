import React from 'react';
import { IconPaperclip as Paperclip } from '@tabler/icons-react';
import { useT } from '../lib/i18n';

interface DropZoneOverlayProps {
  isVisible: boolean;
}

const DropZoneOverlay: React.FC<DropZoneOverlayProps> = ({ isVisible }) => {
  const { t } = useT();

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-[color:var(--wb-line)] bg-accent-tint transition-opacity duration-(--motion-duration-fast) ease-(--motion-ease-out) motion-reduce:transition-none ${isVisible ? 'opacity-100' : 'opacity-0'}`}
    >
      <div className="text-center studio-ink">
        <Paperclip className="mx-auto size-8 text-[color:var(--wb-accent-ink)]" />
        <h2 className="mt-2 text-lg font-semibold studio-ink">{t('create.dropZone.title')}</h2>
      </div>
    </div>
  );
};

export default DropZoneOverlay;
