import { CATEGORY_HEX } from './graphLayout';
import type {
  GraphNode,
  NormalizedGraph,
  StylesheetRecord,
} from '../types/registry';
import type { GraphLensOverlay } from '../types/telemetry';

export type CssCascadeSelection =
  | { kind: 'all' }
  | { kind: 'stylesheet'; stylesheetId: string }
  | { kind: 'variable'; variable: string }
  | { kind: 'selector'; selector: string }
  | { kind: 'override'; id: string };

export type CssOverrideKind =
  | 'explicit_override'
  | 'selector_collision'
  | 'shared_variable';

export interface CssStylesheetProfile {
  id: string;
  label: string;
  fileLocation: string | null;
  methodology: string | null;
  explicitAffectedIds: string[];
  inferredAffectedIds: string[];
  allAffectedIds: string[];
  relatedStylesheetIds: string[];
  variables: string[];
  selectors: string[];
  potentialOverrides: string[];
}

export interface CssVariableEntry {
  variable: string;
  stylesheetIds: string[];
  consumerIds: string[];
}

export interface CssSelectorEntry {
  selector: string;
  stylesheetIds: string[];
  matchedConsumerIds: string[];
}

export interface CssOverrideEntry {
  id: string;
  kind: CssOverrideKind;
  token: string;
  stylesheetIds: string[];
  affectedNodeIds: string[];
  detail: string;
}

export interface CssCascadeAnalysis {
  stylesheets: CssStylesheetProfile[];
  variables: CssVariableEntry[];
  selectors: CssSelectorEntry[];
  overrides: CssOverrideEntry[];
}

const PRIMARY_STYLESHEET_HEX = '#8b5cf6';
const SECONDARY_STYLESHEET_HEX = '#f472b6';
const COLLISION_HEX = '#f59e0b';

const TRIVIAL_SELECTORS = new Set([
  '*',
  ':root',
  'html',
  'body',
  'html, body',
  '*, *::before, *::after',
]);

const OVERRIDE_RANK: Record<CssOverrideKind, number> = {
  explicit_override: 0,
  selector_collision: 1,
  shared_variable: 2,
};

function uniqueStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function normalizePotentialOverrides(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of values) {
    let text = '';
    if (typeof item === 'string') {
      text = item.trim();
    } else if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      const candidate = record.selector ?? record.description ?? record.rule;
      text = typeof candidate === 'string' && candidate.trim()
        ? candidate.trim()
        : JSON.stringify(item);
    }
    if (text.length > 0 && !seen.has(text)) {
      seen.add(text);
      result.push(text);
    }
  }
  return result;
}

function extractClassTokens(selector: string): string[] {
  const tokens: string[] = [];
  for (const match of selector.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
    if (match[1]) tokens.push(match[1]);
  }
  return tokens;
}

function isTrivialSelector(selector: string): boolean {
  const normalized = selector.trim().replace(/\s+/g, ' ').toLowerCase();
  return normalized.length === 0 || TRIVIAL_SELECTORS.has(normalized);
}

function addToSetMap(map: Map<string, Set<string>>, key: string, value: string): void {
  let set = map.get(key);
  if (!set) {
    set = new Set<string>();
    map.set(key, set);
  }
  set.add(value);
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedArray(values: Iterable<string>): string[] {
  return Array.from(values).sort();
}

/**
 * Analyzes stylesheet records, component CSS variables/classes, and graph edges
 * into stylesheet profiles, variable/selector indices, and override diagnostics.
 */
export function analyzeCssCascade(graph: NormalizedGraph): CssCascadeAnalysis {
  const nodeById = new Map<string, GraphNode>();
  const stylesheetNodes: GraphNode[] = [];
  const consumersByVariable = new Map<string, Set<string>>();
  const consumersByClass = new Map<string, Set<string>>();

  for (const node of graph.nodes) {
    nodeById.set(node.id, node);
    if (node.category === 'stylesheets') {
      stylesheetNodes.push(node);
      continue;
    }
    if (node.category === 'external') continue;

    const raw = node.raw as { css_variables?: unknown; css_classes?: unknown };
    for (const variable of uniqueStrings(raw.css_variables)) {
      addToSetMap(consumersByVariable, variable, node.id);
    }
    for (const rawClass of uniqueStrings(raw.css_classes)) {
      const className = rawClass.replace(/^\./, '');
      if (className) addToSetMap(consumersByClass, className, node.id);
    }
  }

  if (stylesheetNodes.length === 0) {
    return { stylesheets: [], variables: [], selectors: [], overrides: [] };
  }

  const explicitEdgesByStyle = new Map<string, Set<string>>();
  const relatedEdgesByStyle = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.source === edge.target || !nodeById.has(edge.source) || !nodeById.has(edge.target)) {
      continue;
    }
    if (edge.kind === 'uses_stylesheet') {
      addToSetMap(explicitEdgesByStyle, edge.target, edge.source);
    } else if (edge.kind === 'related_stylesheet') {
      addToSetMap(relatedEdgesByStyle, edge.source, edge.target);
      addToSetMap(relatedEdgesByStyle, edge.target, edge.source);
    }
  }

  const tokensBySelector = new Map<string, string[]>();
  const getClassTokens = (selector: string): string[] => {
    let tokens = tokensBySelector.get(selector);
    if (!tokens) {
      tokens = extractClassTokens(selector);
      tokensBySelector.set(selector, tokens);
    }
    return tokens;
  };

  const variableStylesheets = new Map<string, Set<string>>();
  const selectorStylesheets = new Map<string, Set<string>>();
  const stylesheets: CssStylesheetProfile[] = [];

  for (const styleNode of stylesheetNodes) {
    const raw = styleNode.raw as StylesheetRecord;
    const variables = uniqueStrings(raw.css_variables);
    const selectors = uniqueStrings(raw.css_selectors);
    const potentialOverrides = normalizePotentialOverrides(raw.potential_overrides);
    const methodology =
      typeof raw.styling_methodology === 'string' && raw.styling_methodology.trim()
        ? raw.styling_methodology.trim()
        : null;

    const explicitSet = new Set<string>(explicitEdgesByStyle.get(styleNode.id));
    for (const pageId of uniqueStrings(raw.pages_affected)) {
      if (pageId !== styleNode.id && nodeById.has(pageId)) explicitSet.add(pageId);
    }
    for (const compId of uniqueStrings(raw.components_affected)) {
      if (compId !== styleNode.id && nodeById.has(compId)) explicitSet.add(compId);
    }

    const relatedSet = new Set<string>(relatedEdgesByStyle.get(styleNode.id));
    for (const relId of uniqueStrings(raw.related_stylesheets)) {
      const relNode = nodeById.get(relId);
      if (relNode && relNode.id !== styleNode.id && relNode.category === 'stylesheets') {
        relatedSet.add(relNode.id);
      }
    }

    const inferredSet = new Set<string>();
    for (const variable of variables) {
      addToSetMap(variableStylesheets, variable, styleNode.id);
      const matched = consumersByVariable.get(variable);
      if (matched) {
        for (const consumerId of matched) {
          if (!explicitSet.has(consumerId)) inferredSet.add(consumerId);
        }
      }
    }

    for (const selector of selectors) {
      addToSetMap(selectorStylesheets, selector, styleNode.id);
      for (const token of getClassTokens(selector)) {
        const matched = consumersByClass.get(token);
        if (matched) {
          for (const consumerId of matched) {
            if (!explicitSet.has(consumerId)) inferredSet.add(consumerId);
          }
        }
      }
    }

    const explicitAffectedIds = sortedArray(explicitSet);
    const inferredAffectedIds = sortedArray(inferredSet);
    const allAffectedIds =
      explicitAffectedIds.length === 0
        ? [...inferredAffectedIds]
        : inferredAffectedIds.length === 0
          ? [...explicitAffectedIds]
          : sortedArray([...explicitAffectedIds, ...inferredAffectedIds]);

    stylesheets.push({
      id: styleNode.id,
      label: styleNode.label,
      fileLocation: styleNode.fileLocation,
      methodology,
      explicitAffectedIds,
      inferredAffectedIds,
      allAffectedIds,
      relatedStylesheetIds: sortedArray(relatedSet),
      variables,
      selectors,
      potentialOverrides,
    });
  }

  stylesheets.sort((a, b) => {
    const countDiff = b.allAffectedIds.length - a.allAffectedIds.length;
    return countDiff !== 0 ? countDiff : compareIds(a.id, b.id);
  });

  const variables: CssVariableEntry[] = Array.from(variableStylesheets.entries()).map(
    ([variable, styleIds]) => ({
      variable,
      stylesheetIds: sortedArray(styleIds),
      consumerIds: sortedArray(consumersByVariable.get(variable) ?? []),
    })
  );
  variables.sort((a, b) => {
    const weightDiff =
      b.consumerIds.length + b.stylesheetIds.length - (a.consumerIds.length + a.stylesheetIds.length);
    return weightDiff !== 0 ? weightDiff : compareIds(a.variable, b.variable);
  });

  const selectors: CssSelectorEntry[] = Array.from(selectorStylesheets.entries()).map(
    ([selector, styleIds]) => {
      const matched = new Set<string>();
      for (const token of getClassTokens(selector)) {
        const consumers = consumersByClass.get(token);
        if (consumers) {
          for (const consumerId of consumers) matched.add(consumerId);
        }
      }
      return {
        selector,
        stylesheetIds: sortedArray(styleIds),
        matchedConsumerIds: sortedArray(matched),
      };
    }
  );
  selectors.sort((a, b) => {
    const weightDiff =
      b.matchedConsumerIds.length +
      b.stylesheetIds.length -
      (a.matchedConsumerIds.length + a.stylesheetIds.length);
    return weightDiff !== 0 ? weightDiff : compareIds(a.selector, b.selector);
  });

  const overrides: CssOverrideEntry[] = [];
  for (const style of stylesheets) {
    style.potentialOverrides.forEach((token, idx) => {
      overrides.push({
        id: `explicit:${style.id}:${idx}`,
        kind: 'explicit_override',
        token,
        stylesheetIds: [style.id],
        affectedNodeIds: [...style.allAffectedIds],
        detail: `Declared override risk on ${style.label}: ${token}`,
      });
    });
  }

  for (const entry of selectors) {
    if (entry.stylesheetIds.length >= 2 && !isTrivialSelector(entry.selector)) {
      overrides.push({
        id: `collision:${entry.selector}`,
        kind: 'selector_collision',
        token: entry.selector,
        stylesheetIds: [...entry.stylesheetIds],
        affectedNodeIds: [...entry.matchedConsumerIds],
        detail: `Selector "${entry.selector}" appears in ${entry.stylesheetIds.length} stylesheets`,
      });
    }
  }

  for (const entry of variables) {
    if (entry.stylesheetIds.length >= 2) {
      overrides.push({
        id: `shared-var:${entry.variable}`,
        kind: 'shared_variable',
        token: entry.variable,
        stylesheetIds: [...entry.stylesheetIds],
        affectedNodeIds: [...entry.consumerIds],
        detail: `Shared variable "${entry.variable}" across ${entry.stylesheetIds.length} stylesheets`,
      });
    }
  }

  overrides.sort((a, b) => {
    const rankDiff = OVERRIDE_RANK[a.kind] - OVERRIDE_RANK[b.kind];
    if (rankDiff !== 0) return rankDiff;
    const countDiff = b.stylesheetIds.length - a.stylesheetIds.length;
    return countDiff !== 0 ? countDiff : compareIds(a.token, b.token);
  });

  return { stylesheets, variables, selectors, overrides };
}

/**
 * Builds a non-mutating Sigma lens overlay for the current CSS Cascade selection.
 * Returns `null` when no stylesheets exist or the selected item cannot be found.
 */
export function buildCssCascadeOverlay(
  graph: NormalizedGraph,
  analysis: CssCascadeAnalysis,
  selection: CssCascadeSelection
): GraphLensOverlay | null {
  if (analysis.stylesheets.length === 0) return null;

  const nodeById = new Map<string, GraphNode>();
  for (const node of graph.nodes) {
    nodeById.set(node.id, node);
  }

  const stylesheetColorById = new Map<string, string>();
  const affectedIds = new Set<string>();

  switch (selection.kind) {
    case 'all': {
      for (const profile of analysis.stylesheets) {
        stylesheetColorById.set(profile.id, PRIMARY_STYLESHEET_HEX);
        for (const id of profile.allAffectedIds) affectedIds.add(id);
      }
      break;
    }
    case 'stylesheet': {
      const profile = analysis.stylesheets.find((s) => s.id === selection.stylesheetId);
      if (!profile) return null;
      stylesheetColorById.set(profile.id, PRIMARY_STYLESHEET_HEX);
      for (const relId of profile.relatedStylesheetIds) {
        if (!stylesheetColorById.has(relId)) {
          stylesheetColorById.set(relId, SECONDARY_STYLESHEET_HEX);
        }
      }
      for (const id of profile.allAffectedIds) affectedIds.add(id);
      break;
    }
    case 'variable': {
      const entry = analysis.variables.find((v) => v.variable === selection.variable);
      if (!entry) return null;
      entry.stylesheetIds.forEach((styleId, index) => {
        stylesheetColorById.set(
          styleId,
          index === 0 ? PRIMARY_STYLESHEET_HEX : SECONDARY_STYLESHEET_HEX
        );
      });
      for (const id of entry.consumerIds) affectedIds.add(id);
      break;
    }
    case 'selector': {
      const entry = analysis.selectors.find((s) => s.selector === selection.selector);
      if (!entry) return null;
      const isCollision = entry.stylesheetIds.length >= 2 && !isTrivialSelector(entry.selector);
      entry.stylesheetIds.forEach((styleId, index) => {
        stylesheetColorById.set(
          styleId,
          isCollision
            ? COLLISION_HEX
            : index === 0
              ? PRIMARY_STYLESHEET_HEX
              : SECONDARY_STYLESHEET_HEX
        );
      });
      for (const id of entry.matchedConsumerIds) affectedIds.add(id);
      break;
    }
    case 'override': {
      const entry = analysis.overrides.find((o) => o.id === selection.id);
      if (!entry) return null;
      const isConflict =
        entry.kind === 'selector_collision' || entry.kind === 'explicit_override';
      entry.stylesheetIds.forEach((styleId, index) => {
        stylesheetColorById.set(
          styleId,
          isConflict
            ? COLLISION_HEX
            : index === 0
              ? PRIMARY_STYLESHEET_HEX
              : SECONDARY_STYLESHEET_HEX
        );
      });
      for (const id of entry.affectedNodeIds) affectedIds.add(id);
      break;
    }
  }

  const nodeColorOverrides = new Map<string, string>();
  const highlightedNodeIds = new Set<string>();

  for (const [styleId, color] of stylesheetColorById) {
    if (!nodeById.has(styleId)) continue;
    nodeColorOverrides.set(styleId, color);
    highlightedNodeIds.add(styleId);
  }

  for (const nodeId of affectedIds) {
    const node = nodeById.get(nodeId);
    if (!node || stylesheetColorById.has(nodeId)) continue;
    nodeColorOverrides.set(nodeId, CATEGORY_HEX[node.category]);
    highlightedNodeIds.add(nodeId);
  }

  const highlightedEdgeIds = new Set<string>();
  const edgeColorOverrides = new Map<string, string>();

  for (const edge of graph.edges) {
    if (!highlightedNodeIds.has(edge.source) || !highlightedNodeIds.has(edge.target)) {
      continue;
    }
    if (edge.kind === 'uses_stylesheet') {
      highlightedEdgeIds.add(edge.id);
      edgeColorOverrides.set(
        edge.id,
        stylesheetColorById.get(edge.target) ?? PRIMARY_STYLESHEET_HEX
      );
    } else if (edge.kind === 'related_stylesheet') {
      highlightedEdgeIds.add(edge.id);
      edgeColorOverrides.set(edge.id, SECONDARY_STYLESHEET_HEX);
    }
  }

  return {
    nodeColorOverrides,
    highlightedNodeIds,
    highlightedEdgeIds,
    edgeColorOverrides,
    dimUnmatched: true,
  };
}
