import { Textarea } from '@/components/ui/textarea';
import { CozyMascot } from './CozyMascot';
import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';

const SCRAMBLE_CHARACTERS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()_+';

function buildScrambleText(prompt: string) {
  const targetLength = prompt.length > 0 ? prompt.length : 50;
  let scrambled = '';
  for (let index = 0; index < targetLength; index += 1) {
    scrambled +=
      prompt[index] === ' '
        ? ' '
        : SCRAMBLE_CHARACTERS[Math.floor(Math.random() * SCRAMBLE_CHARACTERS.length)];
  }
  return scrambled;
}

export function LivePromptTextarea({
  textareaRef,
  prompt,
  isScrambling,
  isHidden,
  onFocus,
  onBlur,
  onChange,
  onKeyDown,
  onPaste,
  onDrop,
  onDragOver,
  id,
  label = 'Prompt input',
  placeholder,
  variant = 'dock',
}: {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  prompt: string;
  isScrambling: boolean;
  isHidden: boolean;
  onFocus: React.FocusEventHandler<HTMLTextAreaElement>;
  onBlur: React.FocusEventHandler<HTMLTextAreaElement>;
  onChange: React.ChangeEventHandler<HTMLTextAreaElement>;
  onKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement>;
  onPaste: React.ClipboardEventHandler<HTMLTextAreaElement>;
  onDrop: React.DragEventHandler<HTMLTextAreaElement>;
  onDragOver: React.DragEventHandler<HTMLTextAreaElement>;
  id?: string;
  label?: string;
  placeholder?: string;
  variant?: 'dock' | 'rail';
}) {
  const [scrambleTick, setScrambleTick] = useState(0);

  useEffect(() => {
    if (!isScrambling) return;
    const interval = window.setInterval(() => setScrambleTick((tick) => tick + 1), 30);
    return () => window.clearInterval(interval);
  }, [isScrambling]);

  const displayedPrompt = useMemo(() => {
    if (!isScrambling) return prompt;
    void scrambleTick;
    return buildScrambleText(prompt);
  }, [isScrambling, prompt, scrambleTick]);

  useLayoutEffect(() => {
    const target = textareaRef.current;
    if (!target) return;
    const resize = () => {
      const scrollPosition = target.scrollTop;
      const minimum = variant === 'rail' ? 192 : 28;
      target.style.height = `${minimum}px`;
      target.style.height = `${Math.min(Math.max(target.scrollHeight, minimum), 320)}px`;
      target.scrollTop = scrollPosition;
    };
    resize();
    let width = target.clientWidth;
    const observer = new ResizeObserver(() => {
      if (target.clientWidth === width) return;
      width = target.clientWidth;
      resize();
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [displayedPrompt, textareaRef, variant]);

  return (
    <Textarea
      variant="ghost"
      ref={textareaRef}
      id={id}
      value={displayedPrompt}
      readOnly={isScrambling}
      onFocus={onFocus}
      aria-label={label}
      onBlur={onBlur}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onDrop={onDrop}
      onDragOver={onDragOver}
      placeholder={
        placeholder ??
        (variant === 'rail'
          ? 'Describe the image you want to create…'
          : 'Describe what you want to create...')
      }
      rows={variant === 'rail' ? 6 : 1}
      className={
        variant === 'rail'
          ? `create-prompt-input ${isScrambling ? 'is-scrambling' : ''} ${isHidden ? 'hidden' : ''}`
          : `custom-scrollbar max-h-[320px] min-w-0 flex-1 self-end overflow-y-auto resize-none border-none bg-transparent px-1.5 py-1 text-[13px] font-medium leading-normal tracking-tight text-[color:var(--wb-ink)] outline-none placeholder:text-[color:var(--wb-muted)] sm:min-w-[100px] ${isScrambling ? 'font-mono text-accent-400 opacity-80' : ''} ${isHidden ? 'hidden' : ''}`
      }
      style={variant === 'rail' ? undefined : { minHeight: '28px' }}
    />
  );
}

export function GenerationElapsedStatus({
  startTime,
  outputSummary,
}: {
  startTime: number | null;
  outputSummary: string;
}) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!startTime) return;
    const interval = window.setInterval(() => setTick((value) => value + 1), 100);
    return () => window.clearInterval(interval);
  }, [startTime]);

  const elapsedTime = useMemo(() => {
    if (!startTime) return '0.0';
    void tick;
    return ((Date.now() - startTime) / 1000).toFixed(1);
  }, [startTime, tick]);

  return (
    <div className="create-generate-status" data-generation-elapsed-status aria-hidden="true">
      <CozyMascot size={28} compact state="working" />
      <span className="create-generate-progress">Generating</span>
      <span className="create-generate-elapsed">{elapsedTime}s</span>
      <span className="create-generate-queue-label">Add to queue {outputSummary}</span>
    </div>
  );
}
