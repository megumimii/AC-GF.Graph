import type { CollectionCategory } from './registry';

export type ValidationSeverity = 'ERROR' | 'WARNING';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  category: string;
  record_id: string;
  message: string;
}

export interface ValidationReport {
  project: string;
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  checkedAt: string;
}

export type DriftTuple = [CollectionCategory, string, string];

export interface DriftScanReport {
  project: string;
  mode: string;
  new_files: DriftTuple[];
  modified_files: DriftTuple[];
  stale_records: DriftTuple[];
  unchanged_files: number;
  committed: boolean;
  updated_registries?: Record<string, number>;
  committed_files?: string[];
  checkedAt: string;
}

export interface OperationLogEntry {
  timestamp: string;
  project: string;
  operation: string;
  status: string;
  modified_files: string[];
  details: string;
}

export interface PiRegistryChangedPayload {
  projectIds: string[];
  files: string[];
  timestamp: string;
}

export interface PiOperationsUpdatedPayload {
  timestamp: string;
}

export type GraphLensMode = 'architecture' | 'blast-radius' | 'css-cascade' | 'health';

export interface GraphLensOverlay {
  nodeColorOverrides?: ReadonlyMap<string, string>;
  highlightedNodeIds?: ReadonlySet<string>;
  highlightedEdgeIds?: ReadonlySet<string>;
  edgeColorOverrides?: ReadonlyMap<string, string>;
  dimUnmatched?: boolean;
}

export type NodeHealthStatus = 'missing' | 'stale' | 'orphan' | 'valid' | 'virtual';

export type HealthIssueSeverity = 'error' | 'warning' | 'info';

export type HealthIssueSource = 'static' | 'validator' | 'drift' | 'orphan';

export interface HealthIssueItem {
  id: string;
  severity: HealthIssueSeverity;
  source: HealthIssueSource;
  code: string;
  nodeId: string | null;
  category: string;
  filePath?: string | null;
  message: string;
}

export interface NodeHealthSummary {
  status: NodeHealthStatus;
  issues: HealthIssueItem[];
}
