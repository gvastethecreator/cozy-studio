import { Button } from '@/components/ui/button';
import React from 'react';
import {
  IconKeyFilled as Key,
  IconExternalLink as ExternalLink,
  IconShieldCheckFilled as ShieldCheck,
  IconX as X,
} from '@tabler/icons-react';
import { Popover, PopoverContent } from '@/components/ui/popover';

interface KeyPopoverProps {
  isOpen: boolean;
  anchor: HTMLElement | null;
  onClose: () => void;
  onSelectKey: () => Promise<void>;
}

const KeyPopover: React.FC<KeyPopoverProps> = ({ isOpen, anchor, onClose, onSelectKey }) => {
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PopoverContent
        anchor={anchor ?? undefined}
        side="top"
        align="end"
        aria-label="Local Session"
        className="w-72 gap-0 p-0"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="p-4 border-b border-[color:var(--wb-line)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Key width={14} height={14} className="text-accent-400" />
            <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] tracking-normal">
              Local Session
            </span>
          </div>
          <Button
            variant="ghost"
            type="button"
            aria-label="Close local session help"
            onClick={onClose}
            className="text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] transition-colors"
          >
            <X width={14} height={14} />
          </Button>
        </div>

        <div className="p-4 space-y-4">
          <p className="text-[length:var(--wbp-label)] text-[color:var(--wb-muted)] leading-relaxed">
            Codex ImageGen uses your local session of{' '}
            <span className="text-accent-400 font-bold">Codex/ChatGPT</span>. No API key required;
            the local backend supervises codex app-server.
          </p>

          <Button
            variant="ghost"
            type="button"
            onClick={onSelectKey}
            className="w-full h-9 bg-accent-600 hover:bg-accent-500 text-[color:var(--wb-ink)] text-[length:var(--wbp-label)] font-semibold tracking-normal rounded-[var(--wb-radius)] transition-[color,background-color,border-color,opacity,box-shadow,scale] studio-pressable shadow-lg shadow-accent-900/20"
          >
            Verify Local Session
          </Button>

          <div className="pt-2 border-t border-[color:var(--wb-line)] flex flex-col gap-2">
            <div className="flex items-center gap-2 opacity-60">
              <ShieldCheck width={12} height={12} className="text-accent-500" />
              <span className="text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-muted)]">
                Local Management by Codex
              </span>
            </div>
            <a
              href="https://developers.openai.com/codex/app-server"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-[length:var(--wbp-label)] font-bold text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] transition-colors"
            >
              app-server Documentation <ExternalLink width={10} height={10} />
            </a>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default KeyPopover;
