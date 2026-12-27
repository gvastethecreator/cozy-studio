import type { ExtensionUiPrimitives } from '../../packages/shared/src/extensionApi/api';
// The Create prompt editor (ADR 0021): a contenteditable box that shows wildcard tokens as chips.
// The prompt string is the truth. The DOM is rebuilt only when the value changes from outside or
// the editor itself inserts a chip, so the caret never jumps while typing.
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from '../../lib/gsapMotion';
import { usePortalContainer } from '../../lib/portal-container';
import { t } from '../../lib/i18n';
import {
  parsePrompt,
  convertForeignTokens,
  hasWildcardPath,
  isPlainToken,
  serializeToken,
  tokenLabel,
} from '../../packages/shared/src/wildcards/syntax';
import type { WildcardRankContext, WildcardToken } from '../../packages/shared/src/wildcards/types';
import { useLatestRef } from '../../hooks/useLatestRef';
import {
  findWildcardList,
  refreshWildcardLists,
  useWildcardLists,
  useWildcardSettings,
  type WildcardListState,
} from '../../hooks/useWildcardLists';
import {
  revealWildcardsFolder,
  searchWildcards,
  type WildcardSearchResult,
} from '../../services/studio-api/wildcards';
import {
  caretRect,
  offsetFromDom,
  placeCaret,
  readSelection,
  refreshChips,
  renderPrompt,
  serializePrompt,
  serializeRange,
  wildcardOptionId,
  type ChipView,
} from './promptDom';
import { createPromptHistory } from './promptHistory';
import { registerPromptInsertTarget } from './promptInsertBridge';
import type { WildcardMenuItem } from './WildcardMenu';

const PromptActions = React.lazy(() =>
  import('../extensions/ExtensionView').then((m) => ({ default: m.ExtensionPromptActions })),
);
const loadWildcardMenu = () => import('./WildcardMenu');
const WildcardChipPopover = React.lazy(() =>
  import('./WildcardChipPopover').then((m) => ({ default: m.WildcardChipPopover })),
);
const WildcardMenu = React.lazy(() =>
  loadWildcardMenu().then((m) => ({ default: m.WildcardMenu })),
);
const WildcardBrowserSheet = React.lazy(() =>
  import('./WildcardBrowserSheet').then((m) => ({ default: m.WildcardBrowserSheet })),
);
/** `@` followed by a letter, digit, `/` or `$`, at the start or after a space or `(,;`. */
const TRIGGER = /(?:^|[\s(,;])@([\p{L}\p{N}/$][\p{L}\p{N}_\-./$]*)$/u;
const MENU_LIMIT = 8;

export function describeChip(token: WildcardToken, lists: WildcardListState | null): ChipView {
  const label = tokenLabel(token);
  if (token.reuse) {
    const ariaLabel = t('wildcards.chip.ariaVariable', { name: token.variable ?? '' });
    return {
      label,
      ariaLabel,
      tooltip: t('wildcards.chip.reuse', { name: token.variable ?? '' }),
      state: 'known',
    };
  }
  const list = findWildcardList(lists, token);
  const name = token.folder ? `${token.path}/*` : token.path;
  const state = !lists ? 'pending' : list || token.value !== null ? 'known' : 'unknown';
  const ariaLabel =
    token.value !== null
      ? t('wildcards.chip.ariaPinned', { list: name, value: token.value })
      : t('wildcards.chip.aria', { list: name });
  const count = token.min === token.max ? String(token.max) : `${token.min}–${token.max}`;
  const tooltip =
    state === 'unknown'
      ? t('wildcards.chip.unknown', { list: name })
      : token.variable
        ? t('wildcards.chip.variable', { name: token.variable, list: name })
        : token.folder
          ? t('wildcards.chip.fromFolder', { list: name })
          : token.max > 1
            ? t('wildcards.chip.fromMulti', { count, list: name })
            : list
              ? t('wildcards.chip.from', { list: list.path, source: list.source })
              : name;
  return { label, ariaLabel, tooltip, state };
}

interface MenuState {
  /** Offset of the `@` and of the caret: the text the pick replaces. */
  start: number;
  end: number;
  query: string;
  rect: DOMRect;
}

interface ChipTarget {
  key: number;
  start: number;
  end: number;
  token: WildcardToken;
  rect: DOMRect;
}

export interface PromptEditorProps {
  maxLength?: number;
  editorRef: React.RefObject<HTMLDivElement | null>;
  value: string;
  /** Shown instead of the value, read-only (the scramble animation). */
  displayOverride?: string | null;
  onChange: (next: string) => void;
  onFocus?: React.FocusEventHandler<HTMLDivElement>;
  onBlur?: React.FocusEventHandler<HTMLDivElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  onPaste?: React.ClipboardEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  /** Pasted `__list__` or `<wildcard:list>` became chips. */
  onTokensConverted?: (count: number) => void;
  /** Registers as the target of `page_insert_wildcard` (the main Create prompt). */
  insertTarget?: boolean;
  actionContext?: { hasReference: boolean; workflow?: string; scope: string };
  /** The applied styles: their pack lists rank first in the `@` menu and the browser. */
  wildcardContext?: WildcardRankContext;
  id?: string;
  label: string;
  /** Marks the main composer prompt, so code can find it whatever the language. */
  primary?: boolean;
  placeholder: string;
  className?: string;
  style?: React.CSSProperties;
}

export function PromptEditor({
  maxLength,
  editorRef,
  value,
  displayOverride = null,
  onChange,
  onFocus,
  onBlur,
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
  primary = false,
  placeholder,
  className,
  style,
}: PromptEditorProps) {
  const lists = useWildcardLists();
  const container = usePortalContainer();
  const listsRef = useLatestRef(lists);
  const onChangeRef = useLatestRef(onChange);
  const valueRef = useRef<string | null>(null);
  const caretRef = useRef(value.length);
  const composingRef = useRef(false);
  const revision = useRef(0);
  const [renderedRevision, setRenderedRevision] = useState(0);
  const [replacement, setReplacement] = useState<number | null>(null);
  const [history] = useState(() => createPromptHistory());
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [results, setResults] = useState<{ query: string; found: WildcardSearchResult } | null>(
    null,
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [chip, setChip] = useState<ChipTarget | null>(null);
  const chipKey = useRef(0);
  // Dismissal works even while the first chip's action panel is loading.
  useEffect(() => {
    if (!chip) return;
    const close = (event: Event) => {
      const target = event.target as Element | null;
      if (!target?.closest?.('[data-wildcard-chip-popover]')) setChip(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      setChip(null);
      const root = editorRef.current;
      if (root) {
        root.focus();
        placeCaret(root, chip.end);
      }
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', escape);
    };
  }, [chip, editorRef]);
  // The browser sheet replaces this range (the `@query` or a chip), or inserts at the caret.
  const [browse, setBrowse] = useState<{
    start: number;
    end: number;
    focusListId: string | null;
  } | null>(null);
  // The sheet's code loads on first open and stays mounted so it can animate closed.
  const [sheetSeen, setSheetSeen] = useState(false);
  useEffect(() => {
    if (browse) setSheetSeen(true);
  }, [browse]);
  // Offset after an inserted space. Absorb a typed space or put a comma before this space.
  const autoSpaceRef = useRef<number | null>(null);
  const { enabled: menuEnabled } = useWildcardSettings();
  const menuEnabledRef = useLatestRef(menuEnabled);
  const menuId = useId();

  const describe = useCallback(
    (token: WildcardToken) => describeChip(token, listsRef.current),
    [listsRef],
  );

  const closeMenu = useCallback(() => {
    setMenu(null);
    setResults(null);
  }, []);

  // An outside change (load recipe, workflow store, another writer) rebuilds the DOM.
  useLayoutEffect(() => {
    const root = editorRef.current;
    if (!root) return;
    if (displayOverride !== null) {
      root.textContent = displayOverride;
      valueRef.current = null;
      // Read-only text owns the editor: any open menu, chip or sheet points at stale offsets.
      closeMenu();
      setChip(null);
      setBrowse(null);
      return;
    }
    if (valueRef.current === value) return;
    autoSpaceRef.current = null;
    closeMenu();
    setChip(null);
    setBrowse(null);
    const focused = root.ownerDocument.activeElement === root;
    valueRef.current = value;
    renderPrompt(root, value, describe);
    setRenderedRevision(++revision.current);
    history.reset(value);
    caretRef.current = Math.min(caretRef.current, value.length);
    if (focused) placeCaret(root, value.length);
  }, [value, displayOverride, describe, editorRef, history, closeMenu]);

  useEffect(() => {
    const root = editorRef.current;
    if (root && displayOverride === null) refreshChips(root, describe);
  }, [lists, describe, editorRef, displayOverride]);

  const updateMenu = useCallback(
    (next: string, caret: number) => {
      const root = editorRef.current;
      const match = menuEnabledRef.current ? TRIGGER.exec(next.slice(0, caret)) : null;
      if (!root || !match) {
        closeMenu();
        return;
      }
      const query = match[1]!;
      const rect = caretRect(root);
      if (!rect) return;
      setMenu({ start: caret - query.length - 1, end: caret, query, rect });
    },
    [closeMenu, editorRef, menuEnabledRef],
  );

  /** Writes a new value: the DOM is rebuilt when `render` (an inserted chip, paste, undo). */
  const commit = useCallback(
    (next: string, caret: number, kind: 'typing' | 'edit' | 'history', render: boolean) => {
      const root = editorRef.current;
      if (!root) return;
      if (maxLength !== undefined && next.length > maxLength) {
        renderPrompt(root, valueRef.current ?? '', describe);
        placeCaret(root, caretRef.current);
        closeMenu();
        return;
      }
      setRenderedRevision(++revision.current);
      valueRef.current = next;
      caretRef.current = caret;
      autoSpaceRef.current = null;
      if (render) {
        renderPrompt(root, next, describe);
        placeCaret(root, caret);
      }
      if (kind !== 'history') history.record(next, caret, kind);
      onChangeRef.current(next);
      if (kind === 'typing') updateMenu(next, caret);
      else {
        // A programmatic insert (agent bridge, helper popover) never rebuilds through the
        // layout effect, so the sheet and the chip popover would keep their stale offsets.
        closeMenu();
        setChip(null);
        setBrowse(null);
      }
    },
    [closeMenu, describe, editorRef, history, onChangeRef, updateMenu, maxLength],
  );

  const replaceRange = useCallback(
    (start: number, end: number, text: string) => {
      const current = valueRef.current ?? value;
      commit(
        current.slice(0, start) + text + current.slice(end),
        start + text.length,
        'edit',
        true,
      );
    },
    [commit, value],
  );

  const insertText = useCallback(
    (text: string) => {
      const root = editorRef.current;
      const current = valueRef.current ?? value;
      const selection = root ? readSelection(root) : null;
      const start = selection?.start ?? Math.min(caretRef.current, current.length);
      const end = selection?.end ?? start;
      if (maxLength !== undefined && text) {
        // Match textarea paste: keep the selection's surroundings and fit as much as possible.
        const room = maxLength - current.length + end - start;
        if (room <= 0) return;
        if (text.length > room) {
          text = text.slice(0, room).replace(/[\uD800-\uDBFF]$/, '');
          if (!text) return;
        }
      }
      replaceRange(start, end, text);
    },
    [editorRef, maxLength, replaceRange, value],
  );

  /**
   * Puts a chip in place of `start…end`, with a space before it when text touches it and one
   * after it unless whitespace follows. That added space swallows the next typed space.
   */
  const insertChip = useCallback(
    (start: number, end: number, token: string, spaceBefore: boolean) => {
      const current = valueRef.current ?? value;
      const before = spaceBefore && start > 0 && !/\s$/.test(current.slice(0, start)) ? ' ' : '';
      const after = /^[\s,]/.test(current.slice(end)) ? '' : ' ';
      replaceRange(start, end, `${before}${token}${after}`);
      if (after) autoSpaceRef.current = start + before.length + token.length + 1;
    },
    [replaceRange, value],
  );

  useEffect(() => {
    if (!insertTarget) return;
    return registerPromptInsertTarget((text) => {
      const current = valueRef.current ?? value;
      const at = Math.min(caretRef.current, current.length);
      insertChip(at, at, text, true);
    });
  }, [insertChip, insertTarget, value]);

  const contextRef = useLatestRef(wildcardContext);
  // Menu results follow the typed query.
  const query = menu?.query ?? null;
  useEffect(() => {
    if (query === null) return;
    // Fetch the panel during the search debounce. The editable and its caret stay mounted.
    void loadWildcardMenu().catch(() => undefined);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchWildcards(query.replace(/^\$/, ''), {
        limit: MENU_LIMIT,
        signal: controller.signal,
        context: contextRef.current,
      })
        .then((found) => {
          setResults({ query, found });
          setActiveIndex(0);
        })
        .catch((reason: unknown) => {
          // A failed search must not keep the stale rows: Enter and Tab stay refused while
          // results are missing, but the menu closes instead of swallowing the keys forever.
          if (
            !controller.signal.aborted &&
            !(reason instanceof DOMException && reason.name === 'AbortError')
          )
            setResults(null);
        });
    }, 60);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const found = results?.found ?? null;
  // Results only answer the menu while they were fetched for its exact query: typing `@a`,
  // arrowing and adding `b` must never insert `@a`'s rows into `@ab`.
  const resultsFresh = Boolean(menu && results && results.query === menu.query);
  const noLists = Boolean(found && found.sources.every((source) => source.listCount === 0));
  const items: WildcardMenuItem[] = noLists
    ? [{ kind: 'browse' }, { kind: 'folder' }]
    : found
      ? [
          ...(found.forStyles ?? []).map((list) => ({
            kind: 'list' as const,
            list,
            group: 'styles' as const,
          })),
          ...found.lists.map((list) => ({ kind: 'list' as const, list, group: 'lists' as const })),
          ...found.keywords.map((keyword) => ({ kind: 'keyword' as const, keyword })),
          { kind: 'browse' as const },
        ]
      : [];
  const menuOpen = Boolean(menu && items.length);

  const pick = (index: number, plain: boolean) => {
    const item = items[index];
    if (!menu || !item || !resultsFresh) return;
    if (item.kind === 'folder') {
      closeMenu();
      void revealWildcardsFolder().catch(() => {});
      return;
    }
    if (item.kind === 'browse') {
      setBrowse({ start: menu.start, end: menu.end, focusListId: null });
      closeMenu();
      return;
    }
    const text =
      item.kind === 'list'
        ? serializeToken({ source: item.list.source, path: item.list.path })
        : plain || item.keyword.template
          ? item.keyword.value
          : serializeToken({
              source: item.keyword.source,
              path: item.keyword.path,
              value: item.keyword.value,
            });
    insertChip(menu.start, menu.end, text, false);
  };

  /** Tab on a list in a category drills into the category instead of inserting. */
  const completeCategory = (index: number) => {
    const item = items[index];
    if (!menu || item?.kind !== 'list' || !item.list.path.includes('/')) return false;
    const folder = item.list.path.slice(0, item.list.path.lastIndexOf('/') + 1);
    if (menu.query.startsWith(folder)) return false;
    const current = valueRef.current ?? value;
    const next = `${current.slice(0, menu.start)}@${folder}${current.slice(menu.end)}`;
    const caret = menu.start + folder.length + 1;
    commit(next, caret, 'typing', true);
    return true;
  };

  const applyHistory = (entry: { value: string; caret: number } | null) => {
    if (entry) commit(entry.value, entry.caret, 'history', true);
  };

  /** Backspace or Delete next to a chip removes the whole chip. */
  const removeChipAtCaret = (direction: 'back' | 'forward') => {
    const root = editorRef.current;
    const selection = root ? readSelection(root) : null;
    if (!root || !selection || selection.start !== selection.end) return false;
    const current = valueRef.current ?? value;
    const segment = parsePrompt(current).find(
      (item) =>
        item.type === 'token' &&
        (direction === 'back' ? item.end === selection.start : item.start === selection.start),
    );
    if (!segment) return false;
    commit(
      current.slice(0, segment.start) + current.slice(segment.end),
      segment.start,
      'edit',
      true,
    );
    return true;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || displayOverride !== null) return;
    if (event.target !== event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openChip(event.target);
      return;
    }
    if (menuOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((index) => (index + step + items.length) % items.length);
        return;
      }
      if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
        event.preventDefault();
        // The rows still answer the previous keystrokes: inserting now would pick the wrong list.
        if (!resultsFresh) return;
        if (event.key === 'Tab' && completeCategory(activeIndex)) return;
        pick(activeIndex, event.altKey);
        return;
      }
    }
    if (menu && event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.altKey && (event.key === 'z' || event.key === 'Z')) {
      event.preventDefault();
      applyHistory(event.shiftKey ? history.redo() : history.undo());
      return;
    }
    if (mod && (event.key === 'y' || event.key === 'Y')) {
      event.preventDefault();
      applyHistory(history.redo());
      return;
    }
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      removeChipAtCaret(event.key === 'Backspace' ? 'back' : 'forward')
    ) {
      event.preventDefault();
      return;
    }
    onKeyDown?.(event);
    // Ctrl/Cmd+Enter belongs to the global Generate shortcut.
    if (!event.defaultPrevented && event.key === 'Enter' && !mod && !event.altKey) {
      event.preventDefault();
      insertText('\n');
    }
  };

  // beforeinput: refuse formatting, own undo and line breaks.
  useEffect(() => {
    const root = editorRef.current;
    if (!root) return;
    const handle = (event: InputEvent) => {
      const type = event.inputType;
      if (type.startsWith('format')) event.preventDefault();
      else if (
        type === 'insertText' &&
        !event.isComposing &&
        (event.data === ' ' || event.data === ',') &&
        autoSpaceRef.current !== null
      ) {
        const selection = readSelection(root);
        const at = autoSpaceRef.current;
        autoSpaceRef.current = null;
        if (
          selection &&
          selection.start === at &&
          selection.end === at &&
          valueRef.current?.[at - 1] === ' ' &&
          serializePrompt(root) === valueRef.current
        ) {
          event.preventDefault();
          if (event.data === ',') {
            replaceRange(at - 1, at, ', ');
            autoSpaceRef.current = at + 1;
          }
        }
      } else if (type === 'historyUndo' || type === 'historyRedo') {
        event.preventDefault();
        applyHistory(type === 'historyUndo' ? history.undo() : history.redo());
      } else if (type === 'insertParagraph' || type === 'insertLineBreak') {
        event.preventDefault();
        insertText('\n');
      }
    };
    root.addEventListener('beforeinput', handle);
    return () => root.removeEventListener('beforeinput', handle);
  });

  const handleInput = () => {
    const root = editorRef.current;
    if (!root || composingRef.current || displayOverride !== null) return;
    let next = serializePrompt(root);
    // An emptied editor keeps one <br> in some engines.
    if (next === '\n' && root.childNodes.length === 1) next = '';
    const caret = readSelection(root)?.end ?? next.length;
    // A token typed by hand, or a block the browser inserted, needs the DOM rebuilt.
    const tokens = parsePrompt(next).filter((segment) => segment.type === 'token').length;
    const render =
      tokens !== root.querySelectorAll('[data-token]').length ||
      root.querySelector('div, p, b, i, u, font') !== null;
    commit(next, caret, 'typing', render);
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    onPaste?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    if (!text) return;
    const lists = listsRef.current;
    const converted = convertForeignTokens(text, (path, folder) =>
      Boolean(lists && hasWildcardPath(lists.byPath, path, folder)),
    );
    insertText(converted.text);
    if (converted.converted) onTokensConverted?.(converted.converted);
  };

  const handleCopy = (event: React.ClipboardEvent<HTMLDivElement>, cut: boolean) => {
    const selection = event.currentTarget.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', serializeRange(selection.getRangeAt(0)));
    if (cut) insertText('');
  };

  const openChip = (element: EventTarget) => {
    const root = editorRef.current;
    const target = (element as HTMLElement).closest<HTMLElement>('[data-token]');
    if (!root || !target || !root.contains(target)) return;
    const index = [...root.childNodes].indexOf(target);
    const start = offsetFromDom(root, root, index);
    const segment = parsePrompt(valueRef.current ?? value).find(
      (item) => item.type === 'token' && item.start === start,
    );
    if (segment?.type !== 'token') return;
    closeMenu();
    setChip({
      key: ++chipKey.current,
      start: segment.start,
      end: segment.end,
      token: segment.token,
      rect: target.getBoundingClientRect(),
    });
  };

  const rememberCaret = () => {
    const root = editorRef.current;
    const selection = root ? readSelection(root) : null;
    if (selection) caretRef.current = selection.end;
  };

  const chipList = chip && isPlainToken(chip.token) ? findWildcardList(lists, chip.token) : null;
  const replaceChip = (text: string) => {
    if (!chip) return;
    editorRef.current?.focus();
    replaceRange(chip.start, chip.end, text);
    setChip(null);
  };
  const current = () =>
    editorRef.current &&
    !composingRef.current &&
    valueRef.current === value &&
    revision.current === renderedRevision;
  const activeId = menuOpen ? wildcardOptionId(menuId, activeIndex) : undefined;

  return (
    <>
      <div
        ref={editorRef}
        id={id}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-prompt-input={primary ? '' : undefined}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        aria-activedescendant={activeId}
        aria-readonly={displayOverride !== null || undefined}
        contentEditable={displayOverride === null ? 'true' : 'false'}
        suppressContentEditableWarning
        spellCheck
        data-prompt-editor
        data-placeholder={placeholder}
        data-empty={displayOverride === null && !value ? 'true' : undefined}
        className={className}
        style={style}
        onFocus={(event) => {
          void refreshWildcardLists();
          onFocus?.(event);
        }}
        onBlur={(event) => {
          rememberCaret();
          closeMenu();
          onBlur?.(event);
        }}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onKeyUp={rememberCaret}
        onMouseUp={rememberCaret}
        onClick={(event) => openChip(event.target)}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
          handleInput();
        }}
        onPaste={handlePaste}
        onCopy={(event) => handleCopy(event, false)}
        onCut={(event) => handleCopy(event, true)}
        onDrop={onDrop}
        onDragOver={onDragOver}
      />
      {actionContext && displayOverride === null && (
        <React.Suspense fallback={null}>
          <PromptActions
            key={actionContext.scope}
            prompt={value}
            workflow={actionContext.workflow}
            hasReference={actionContext.hasReference}
            hasStyles={Boolean(wildcardContext?.presetIds?.length)}
            replace={(next) => {
              if (!current() || typeof next !== 'string' || !next.trim() || next === value)
                return false;
              editorRef.current?.focus();
              commit(next, next.length, 'edit', true);
              setReplacement(revision.current);
              return true;
            }}
            undo={
              replacement === renderedRevision
                ? () => {
                    if (!current()) return;
                    editorRef.current?.focus();
                    applyHistory(history.undo());
                  }
                : undefined
            }
          />
        </React.Suspense>
      )}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {menuOpen && menu ? (
              <React.Suspense key="menu" fallback={null}>
                <WildcardMenu
                  id={menuId}
                  rect={menu.rect}
                  items={items}
                  activeIndex={activeIndex}
                  empty={noLists}
                  onPick={pick}
                  onHover={setActiveIndex}
                />
              </React.Suspense>
            ) : null}
            {chip ? (
              <React.Suspense key={chip.key} fallback={null}>
                <WildcardChipPopover
                  token={chip.token}
                  list={chipList}
                  rect={chip.rect}
                  onEdit={replaceChip}
                  onDismiss={() => setChip(null)}
                  onPin={(pinned) =>
                    replaceChip(
                      chipList?.kind === 'template'
                        ? pinned
                        : serializeToken({ ...chip.token, value: pinned }),
                    )
                  }
                  onRandom={() => replaceChip(serializeToken({ ...chip.token, value: null }))}
                  onText={() => replaceChip(chip.token.value ?? chip.token.path)}
                  onOpenList={
                    chipList
                      ? () => {
                          setBrowse({ start: chip.start, end: chip.end, focusListId: chipList.id });
                          setChip(null);
                        }
                      : undefined
                  }
                />
              </React.Suspense>
            ) : null}
          </AnimatePresence>,
          container ?? document.body,
        )}
      {sheetSeen ? (
        <React.Suspense fallback={null}>
          <WildcardBrowserSheet
            open={browse !== null}
            onOpenChange={(next) => {
              if (!next) setBrowse(null);
            }}
            focusListId={browse?.focusListId ?? null}
            context={wildcardContext}
            prompt={
              browse && !browse.focusListId
                ? value.slice(0, browse.start) + value.slice(browse.end)
                : value
            }
            onInsert={(token) => {
              const target = browse;
              setBrowse(null);
              if (!target) return;
              // Open list replaces its chip; the menu's entry replaces the typed `@query`.
              if (target.focusListId) replaceRange(target.start, target.end, token);
              else insertChip(target.start, target.end, token, target.start === target.end);
              editorRef.current?.focus();
            }}
          />
        </React.Suspense>
      ) : null}
    </>
  );
}

/** Preserve the height and scrolling of the workflow's original textarea. */
export function WorkflowInstructionEditor({
  rows,
  disabled,
  ...props
}: Parameters<ExtensionUiPrimitives['InstructionEditor']>[0]) {
  const editorRef = useRef<HTMLDivElement>(null);
  return (
    <PromptEditor
      {...props}
      editorRef={editorRef}
      displayOverride={disabled ? props.value : null}
      style={{
        height: 'calc(' + rows + 'lh + var(--instruction-padding, 22px))',
        overflowY: 'auto',
      }}
    />
  );
}
