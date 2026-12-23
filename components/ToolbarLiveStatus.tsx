import { CozyMascot } from './CozyMascot';
import { PromptEditor, type PromptEditorProps } from './prompt/PromptEditor';
import type { WildcardRankContext } from '../packages/shared/src/wildcards/types';
import { formatNumber, t } from '../lib/i18n';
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
  editorRef,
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
  onTokensConverted,
  insertTarget = false,
  actionContext,
  wildcardContext,
  id,
  label,
  placeholder,
  variant = 'dock',
}: {
  editorRef: React.RefObject<HTMLDivElement | null>;
  prompt: string;
  isScrambling: boolean;
  isHidden: boolean;
  onFocus: React.FocusEventHandler<HTMLDivElement>;
  onBlur: React.FocusEventHandler<HTMLDivElement>;
  onChange: (next: string) => void;
  onKeyDown: React.KeyboardEventHandler<HTMLDivElement>;
  onPaste: React.ClipboardEventHandler<HTMLDivElement>;
  onDrop: React.DragEventHandler<HTMLDivElement>;
  onDragOver: React.DragEventHandler<HTMLDivElement>;
  onTokensConverted?: (count: number) => void;
  insertTarget?: boolean;
  actionContext?: PromptEditorProps['actionContext'];
  wildcardContext?: WildcardRankContext;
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

  const scrambledPrompt = useMemo(() => {
    if (!isScrambling) return null;
    return buildScrambleText(prompt);
  }, [isScrambling, prompt, scrambleTick]);

  useLayoutEffect(() => {
    const target = editorRef.current;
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
  }, [prompt, scrambledPrompt, editorRef, variant]);

  return (
    <PromptEditor
      editorRef={editorRef}
      id={id}
      value={prompt}
      displayOverride={scrambledPrompt}
      label={label ?? t('composer.ui.promptInput')}
      primary={label === undefined}
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onTokensConverted={onTokensConverted}
      insertTarget={insertTarget}
      actionContext={actionContext}
      wildcardContext={wildcardContext}
      placeholder={
        placeholder ??
        (variant === 'rail' ? t('composer.ui.railPlaceholder') : t('composer.ui.dockPlaceholder'))
      }
      className={
        variant === 'rail'
          ? `create-prompt-input ${isScrambling ? 'is-scrambling' : ''} ${isHidden ? 'hidden' : ''}`
          : `custom-scrollbar max-h-[320px] min-w-0 flex-1 self-end overflow-y-auto border-none bg-transparent px-1.5 py-1 text-[13px] font-medium leading-normal tracking-tight text-[color:var(--wb-ink)] outline-none sm:min-w-[100px] ${isScrambling ? 'font-mono text-accent-400 opacity-80' : ''} ${isHidden ? 'hidden' : ''}`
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

  const elapsedTime = useMemo(
    () =>
      formatNumber(startTime ? (Date.now() - startTime) / 1000 : 0, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    [startTime, tick],
  );

  return (
    <div className="create-generate-status" data-generation-elapsed-status aria-hidden="true">
      <CozyMascot size={28} compact state="working" />
      <span className="create-generate-progress">{t('create.live.generating')}</span>
      <span className="create-generate-elapsed">
        {t('create.live.seconds', { value: elapsedTime })}
      </span>
      <span className="create-generate-queue-label">
        {t('create.live.addToQueue', { outputSummary })}
      </span>
    </div>
  );
}
