import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { CATEGORY_HEX, type LayoutMode } from '../lib/graphLayout';
import { searchGraphNodes } from '../lib/graphQuery';
import type { GraphNode, NodeCategory } from '../types/registry';

export interface CanvasToolbarProps {
  nodes: GraphNode[];
  countsByCategory: Record<NodeCategory, number>;
  hiddenCategories: ReadonlySet<NodeCategory>;
  layoutMode: LayoutMode;
  selectedNodeId: string | null;
  focusDepth: null | 1 | 2;
  onToggleCategory: (category: NodeCategory) => void;
  onSelectAndFocusNode: (nodeId: string) => void;
  onChangeLayoutMode: (mode: LayoutMode) => void;
  onChangeFocusDepth: (depth: null | 1 | 2) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
}

const CATEGORY_META: ReadonlyArray<{
  key: NodeCategory;
  label: string;
}> = [
  { key: 'pages', label: 'Pages' },
  { key: 'components', label: 'Components' },
  { key: 'functionalities', label: 'Functionalities' },
  { key: 'stylesheets', label: 'Stylesheets' },
  { key: 'assets', label: 'Assets' },
  { key: 'external', label: 'External' },
];

const CATEGORY_TAG_MAP: Record<NodeCategory, string> = {
  pages: 'page',
  components: 'component',
  functionalities: 'functionality',
  stylesheets: 'stylesheet',
  assets: 'asset',
  external: 'external',
};

const SEARCH_DEBOUNCE_MS = 150;

const OVERLAY_ROOT_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  zIndex: 10,
};

const TOP_LEFT_WRAP_STYLE: CSSProperties = {
  position: 'absolute',
  top: '14px',
  left: '14px',
  maxWidth: 'calc(100% - 28px)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '8px',
  pointerEvents: 'none',
};

const SEARCH_SHELL_STYLE: CSSProperties = {
  position: 'relative',
  width: 'min(360px, calc(100vw - 96px))',
  pointerEvents: 'auto',
};

const SEARCH_BAR_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
  height: '34px',
  padding: '0 10px',
  backgroundColor: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-xs)',
};

const KBD_HINT_STYLE: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: '10.5px',
  color: 'var(--text-secondary)',
  backgroundColor: 'var(--bg-card)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-xs)',
  padding: '1px 5px',
  flexShrink: 0,
};

const LAYER_ROW_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '6px',
  pointerEvents: 'auto',
};

const BOTTOM_RIGHT_STYLE: CSSProperties = {
  position: 'absolute',
  right: '14px',
  bottom: '14px',
  maxWidth: 'calc(100% - 28px)',
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
  gap: '8px',
  padding: '4px',
  backgroundColor: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-md)',
  pointerEvents: 'auto',
};

const SEGMENT_GROUP_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2px',
  padding: '2px',
  backgroundColor: 'var(--bg-rail)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-xs)',
};

function getSegmentButtonStyle(active: boolean, disabled = false, usePurple = true): CSSProperties {
  return {
    height: '24px',
    padding: '0 8px',
    borderRadius: 'var(--radius-xs)',
    border: active
      ? `1px solid ${usePurple ? 'var(--accent-purple-border)' : 'var(--border-strong)'}`
      : '1px solid transparent',
    backgroundColor: active
      ? usePurple
        ? 'var(--accent-purple-dim)'
        : 'var(--bg-card-hover)'
      : 'transparent',
    color: disabled
      ? 'var(--text-muted)'
      : active
        ? 'var(--text-primary)'
        : 'var(--text-secondary)',
    fontSize: '11.5px',
    fontWeight: 500,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    transition: 'background-color 140ms ease, border-color 140ms ease, color 140ms ease',
  };
}

function getNodeSubtitle(node: GraphNode): string {
  if (node.fileLocation) return node.fileLocation;
  if (node.relevantFiles.length > 0) return node.relevantFiles[0];
  return node.category === 'external' ? 'external dependency' : node.id;
}

export function CanvasToolbar({
  nodes,
  countsByCategory,
  hiddenCategories,
  layoutMode,
  selectedNodeId,
  focusDepth,
  onToggleCategory,
  onSelectAndFocusNode,
  onChangeLayoutMode,
  onChangeFocusDepth,
  onZoomIn,
  onZoomOut,
  onFitView,
}: CanvasToolbarProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const listboxId = useId();
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!query.trim()) {
      setDebouncedQuery('');
      return;
    }

    const timerId = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timerId);
  }, [query]);

  const results = useMemo(
    () => searchGraphNodes(nodes, debouncedQuery, 12),
    [nodes, debouncedQuery]
  );

  const hasQuery = debouncedQuery.trim().length > 0;
  const isDropdownOpen = isFocused && hasQuery;

  useEffect(() => {
    setActiveIndex(results.length > 0 ? 0 : -1);
  }, [results]);

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        setIsFocused(true);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    const handleDocumentMouseDown = (event: MouseEvent) => {
      if (
        searchWrapRef.current &&
        !searchWrapRef.current.contains(event.target as Node)
      ) {
        setIsFocused(false);
      }
    };

    document.addEventListener('mousedown', handleDocumentMouseDown);
    return () => document.removeEventListener('mousedown', handleDocumentMouseDown);
  }, []);

  const chooseNode = (nodeId: string) => {
    onSelectAndFocusNode(nodeId);
    setIsFocused(false);
    searchInputRef.current?.blur();
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setQuery('');
      setDebouncedQuery('');
      setIsFocused(false);
      searchInputRef.current?.blur();
      return;
    }

    if (!isDropdownOpen || results.length === 0) {
      if (event.key === 'Enter' && query.trim()) {
        const immediateMatches = searchGraphNodes(nodes, query, 1);
        if (immediateMatches.length > 0) {
          event.preventDefault();
          chooseNode(immediateMatches[0].id);
        }
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = results[activeIndex >= 0 ? activeIndex : 0];
      if (target) {
        chooseNode(target.id);
      }
    }
  };

  const activeOptionId =
    isDropdownOpen && activeIndex >= 0 && results[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div style={OVERLAY_ROOT_STYLE}>
      <div style={TOP_LEFT_WRAP_STYLE}>
        <div ref={searchWrapRef} style={SEARCH_SHELL_STYLE}>
          <div
            style={{
              ...SEARCH_BAR_STYLE,
              borderColor: isFocused
                ? 'var(--accent-purple-border)'
                : 'var(--border-subtle)',
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              style={{ color: 'var(--text-secondary)', flexShrink: 0 }}
            >
              <circle cx="7" cy="7" r="4.75" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M10.75 10.75L14 14"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>

            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setIsFocused(true);
              }}
              onFocus={() => setIsFocused(true)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search nodes, files, props, tokens…"
              role="combobox"
              aria-label="Search circular graph nodes"
              aria-autocomplete="list"
              aria-expanded={isDropdownOpen}
              aria-controls={isDropdownOpen ? listboxId : undefined}
              aria-activedescendant={activeOptionId}
              style={{
                width: '100%',
                minWidth: 0,
                border: 'none',
                outline: 'none',
                background: 'transparent',
                fontSize: '12.5px',
                color: 'var(--text-primary)',
              }}
            />

            {query ? (
              <button
                type="button"
                aria-label="Clear node search"
                onClick={() => {
                  setQuery('');
                  setDebouncedQuery('');
                  searchInputRef.current?.focus();
                }}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  padding: '2px 4px',
                  fontSize: '12px',
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            ) : (
              <kbd style={KBD_HINT_STYLE}>Ctrl+K</kbd>
            )}
          </div>

          {isDropdownOpen ? (
            <div
              id={listboxId}
              role="listbox"
              aria-label="Matching circular graph nodes"
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                left: 0,
                right: 0,
                maxHeight: '320px',
                overflowY: 'auto',
                backgroundColor: 'var(--bg-panel)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius-xs)',
                padding: '4px',
              }}
            >
              {results.length === 0 ? (
                <div
                  style={{
                    padding: '10px 10px',
                    fontSize: '12px',
                    color: 'var(--text-secondary)',
                  }}
                >
                  No matching nodes in registry.
                </div>
              ) : (
                results.map((node, index) => {
                  const isActive = index === activeIndex;
                  return (
                    <button
                      key={node.id}
                      id={`${listboxId}-opt-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => chooseNode(node.id)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '7px 9px',
                        borderRadius: 'var(--radius-xs)',
                        border: isActive
                          ? '1px solid var(--accent-purple-border)'
                          : '1px solid transparent',
                        backgroundColor: isActive
                          ? 'var(--accent-purple-dim)'
                          : 'transparent',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <span
                          className="ag-node-circle"
                          style={{ backgroundColor: CATEGORY_HEX[node.category] }}
                          aria-hidden="true"
                        />
                        <span
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            minWidth: 0,
                            gap: '2px',
                          }}
                        >
                          <span
                            style={{
                              fontSize: '12.5px',
                              fontWeight: 500,
                              color: 'var(--text-primary)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {node.label}
                          </span>
                          <span
                            style={{
                              fontFamily: 'var(--font-mono)',
                              fontSize: '11px',
                              color: '#8a90a2',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {getNodeSubtitle(node)}
                          </span>
                        </span>
                      </span>

                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '10.5px',
                          color: 'var(--text-secondary)',
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-xs)',
                          padding: '1px 6px',
                          flexShrink: 0,
                        }}
                      >
                        {CATEGORY_TAG_MAP[node.category]}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          ) : null}
        </div>

        <div style={LAYER_ROW_STYLE} role="group" aria-label="Category layer visibility">
          {CATEGORY_META.map(({ key, label }) => {
            const isHidden = hiddenCategories.has(key);
            const count = countsByCategory[key] ?? 0;

            return (
              <button
                key={key}
                type="button"
                aria-pressed={!isHidden}
                onClick={() => onToggleCategory(key)}
                title={isHidden ? `Show ${label} nodes` : `Hide ${label} nodes`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '26px',
                  padding: '0 8px',
                  borderRadius: 'var(--radius-xs)',
                  backgroundColor: isHidden ? 'var(--bg-rail)' : 'var(--bg-panel)',
                  border: '1px solid var(--border-subtle)',
                  color: isHidden ? '#8a90a2' : 'var(--text-secondary)',
                  fontSize: '11.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'opacity 140ms ease, background-color 140ms ease',
                }}
              >
                <span
                  className="ag-dot"
                  style={{
                    backgroundColor: CATEGORY_HEX[key],
                    opacity: isHidden ? 0.45 : 1,
                  }}
                  aria-hidden="true"
                />
                <span
                  style={isHidden ? { textDecoration: 'line-through' } : undefined}
                >
                  {label}
                </span>
                <span
                  className="tabular-nums"
                  style={{ fontSize: '11px', color: '#8a90a2' }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div style={BOTTOM_RIGHT_STYLE}>
        <div style={SEGMENT_GROUP_STYLE} role="group" aria-label="Graph layout mode">
          <button
            type="button"
            aria-pressed={layoutMode === 'tiered'}
            onClick={() => onChangeLayoutMode('tiered')}
            style={getSegmentButtonStyle(layoutMode === 'tiered', false, true)}
          >
            Tiered
          </button>
          <button
            type="button"
            aria-pressed={layoutMode === 'radial'}
            onClick={() => onChangeLayoutMode('radial')}
            style={getSegmentButtonStyle(layoutMode === 'radial', false, true)}
          >
            Radial
          </button>
        </div>

        <div style={SEGMENT_GROUP_STYLE} role="group" aria-label="Focus mode neighborhood depth">
          <button
            type="button"
            aria-pressed={focusDepth === null}
            onClick={() => onChangeFocusDepth(null)}
            style={getSegmentButtonStyle(focusDepth === null, false, false)}
          >
            All
          </button>
          <button
            type="button"
            aria-pressed={focusDepth === 1}
            disabled={selectedNodeId === null}
            onClick={() => onChangeFocusDepth(1)}
            title={
              selectedNodeId === null
                ? 'Select a circular node first to isolate its 1-hop neighborhood'
                : 'Isolate 1-hop neighbors of selected node'
            }
            style={getSegmentButtonStyle(focusDepth === 1, selectedNodeId === null, true)}
          >
            1-hop
          </button>
          <button
            type="button"
            aria-pressed={focusDepth === 2}
            disabled={selectedNodeId === null}
            onClick={() => onChangeFocusDepth(2)}
            title={
              selectedNodeId === null
                ? 'Select a circular node first to isolate its 2-hop neighborhood'
                : 'Isolate 2-hop neighbors of selected node'
            }
            style={getSegmentButtonStyle(focusDepth === 2, selectedNodeId === null, true)}
          >
            2-hop
          </button>
        </div>

        <div style={SEGMENT_GROUP_STYLE} role="group" aria-label="Camera viewport controls">
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Zoom in"
            title="Zoom in"
            style={getSegmentButtonStyle(false)}
          >
            +
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Zoom out"
            title="Zoom out"
            style={getSegmentButtonStyle(false)}
          >
            −
          </button>
          <button
            type="button"
            onClick={onFitView}
            aria-label="Fit graph to view"
            title="Fit graph to view"
            style={getSegmentButtonStyle(false)}
          >
            Fit
          </button>
        </div>
      </div>
    </div>
  );
}
