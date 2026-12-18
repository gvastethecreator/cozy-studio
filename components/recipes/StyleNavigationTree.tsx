import { IconChevronRight as NavArrowRight } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export interface StyleNavigationNode {
  id: string;
  label: string;
  count?: string;
  icon?: ReactNode;
  children?: readonly StyleNavigationNode[];
  onActivate?: () => void;
  onFocus?: () => void;
  onPointerEnter?: (pointerType: string) => void;
  onPointerLeave?: () => void;
}

interface TreeRow {
  node: StyleNavigationNode;
  parentId: string | null;
  level: number;
  position: number;
  siblings: number;
  expanded: boolean;
}

function containsSelection(node: StyleNavigationNode, selectedId: string | null): boolean {
  return (
    node.id === selectedId ||
    Boolean(node.children?.some((child) => containsSelection(child, selectedId)))
  );
}

function flattenStyleNavigationRows(
  nodes: readonly StyleNavigationNode[],
  expanded: Record<string, boolean>,
  selectedId: string | null,
  defaultExpandedDepth = 0,
): TreeRow[] {
  const visible: TreeRow[] = [];
  const addRows = (
    items: readonly StyleNavigationNode[],
    parentId: string | null,
    level: number,
  ) => {
    items.forEach((node, index) => {
      const isOpen =
        expanded[node.id] ?? (level <= defaultExpandedDepth || containsSelection(node, selectedId));
      visible.push({
        node,
        parentId,
        level,
        position: index + 1,
        siblings: items.length,
        expanded: isOpen,
      });
      if (isOpen && node.children) addRows(node.children, node.id, level + 1);
    });
  };
  addRows(nodes, null, 1);
  return visible;
}

export function StyleNavigationTree({
  label,
  nodes,
  selectedId,
  highlightedId,
  defaultExpandedDepth = 0,
}: {
  label: string;
  nodes: readonly StyleNavigationNode[];
  selectedId: string | null;
  highlightedId?: string | null;
  /** Branches at this level or above start open; the person's own toggles always win. */
  defaultExpandedDepth?: number;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [focused, setFocused] = useState<string | null>(null);
  const tree = useRef<HTMLDivElement>(null);
  const typeAhead = useRef({ text: '', at: 0 });
  const visible = useMemo(
    () => flattenStyleNavigationRows(nodes, expanded, selectedId, defaultExpandedDepth),
    [nodes, expanded, selectedId, defaultExpandedDepth],
  );
  const tabStop =
    visible.find(({ node }) => node.id === focused) ??
    visible.find(({ node }) => node.id === selectedId) ??
    visible[0];

  // Keep the selected row in view when the selection changes from outside the tree.
  useEffect(() => {
    if (!selectedId) return;
    tree.current
      ?.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  const focusRow = (index: number) => {
    tree.current?.querySelector<HTMLElement>(`[data-tree-row="${index}"]`)?.focus();
  };
  const toggle = (row: TreeRow) => {
    setExpanded((current) => ({ ...current, [row.node.id]: !row.expanded }));
  };
  const activate = (row: TreeRow) => {
    if (row.node.onActivate) row.node.onActivate();
    else if (row.node.children?.length) toggle(row);
  };
  const handleKey = (event: KeyboardEvent, row: TreeRow, index: number) => {
    const branch = Boolean(row.node.children?.length);
    switch (event.key) {
      case 'ArrowDown':
        focusRow(Math.min(visible.length - 1, index + 1));
        break;
      case 'ArrowUp':
        focusRow(Math.max(0, index - 1));
        break;
      case 'Home':
        focusRow(0);
        break;
      case 'End':
        focusRow(visible.length - 1);
        break;
      case 'ArrowRight':
        if (branch) {
          if (row.expanded) focusRow(index + 1);
          else toggle(row);
        }
        break;
      case 'ArrowLeft':
        if (branch && row.expanded) toggle(row);
        else if (row.parentId) focusRow(visible.findIndex(({ node }) => node.id === row.parentId));
        break;
      case 'Enter':
      case ' ':
        activate(row);
        break;
      case '*':
        setExpanded((current) => ({
          ...current,
          ...Object.fromEntries(
            visible
              .filter((item) => item.parentId === row.parentId && item.node.children?.length)
              .map((item) => [item.node.id, true]),
          ),
        }));
        break;
      default: {
        if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return;
        const now = Date.now();
        const letter = event.key.toLocaleLowerCase();
        const previous = now - typeAhead.current.at < 500 ? typeAhead.current.text : '';
        const query = previous === letter ? letter : previous + letter;
        typeAhead.current = { text: query, at: now };
        const next = [...visible.slice(index + 1), ...visible.slice(0, index + 1)].find((item) =>
          item.node.label.toLocaleLowerCase().startsWith(query),
        );
        if (next) focusRow(visible.indexOf(next));
        break;
      }
    }
    event.preventDefault();
  };

  return (
    <div
      ref={tree}
      role="tree"
      aria-label={label}
      className="style-navigation-tree custom-scrollbar"
    >
      {visible.map((row, index) => {
        const { node } = row;
        const branch = Boolean(node.children?.length);
        return (
          <div
            key={node.id}
            role="treeitem"
            tabIndex={tabStop === row ? 0 : -1}
            aria-label={node.count ? `${node.label}, ${node.count}` : node.label}
            aria-level={row.level}
            aria-posinset={row.position}
            aria-setsize={row.siblings}
            aria-selected={selectedId === node.id}
            aria-expanded={branch ? row.expanded : undefined}
            className="style-navigation-tree-row"
            data-level={row.level}
            data-branch={branch || undefined}
            data-highlighted={highlightedId === node.id || undefined}
            data-contains-selection={
              (branch && !row.expanded && containsSelection(node, selectedId)) || undefined
            }
            data-tree-row={index}
            onFocus={() => {
              setFocused(node.id);
              node.onFocus?.();
            }}
            onPointerEnter={(event) => node.onPointerEnter?.(event.pointerType)}
            onPointerLeave={node.onPointerLeave}
            onKeyDown={(event) => handleKey(event, row, index)}
            onClick={(event) => {
              event.currentTarget.focus();
              if (
                branch &&
                event.target instanceof Element &&
                event.target.closest('[data-style-tree-toggle]')
              )
                toggle(row);
              else activate(row);
            }}
          >
            {Array.from({ length: row.level - 1 }, (_, depth) => (
              <span key={depth} className="style-tree-guide" aria-hidden="true" />
            ))}
            <span className="style-tree-chevron" data-style-tree-toggle aria-hidden="true">
              {branch && <NavArrowRight width={14} height={14} />}
            </span>
            {node.icon && (
              <span className="style-tree-icon" aria-hidden="true">
                {node.icon}
              </span>
            )}
            <span className="style-tree-label" data-tooltip={node.label}>
              {node.label}
            </span>
            {node.count && <span className="style-tree-count">{node.count}</span>}
          </div>
        );
      })}
    </div>
  );
}
