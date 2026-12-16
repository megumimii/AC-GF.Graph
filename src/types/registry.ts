export type CollectionCategory =
  | 'pages'
  | 'components'
  | 'functionalities'
  | 'stylesheets'
  | 'assets';

export type NodeCategory = CollectionCategory | 'external';

export type FileStatus = 'valid' | 'unverified' | 'missing' | 'virtual';

export interface ScannerConfig {
  exclude_dirs?: string[];
  page_dirs?: string[];
  component_dirs?: string[];
  functionality_dirs?: string[];
  style_dirs?: string[];
  asset_dirs?: string[];
  [key: string]: unknown;
}

export interface ProjectInfo {
  schema_version: number;
  id: string;
  name: string;
  root_path: string;
  description: string;
  languages: string[];
  frameworks: string[];
  entry_points: string[];
  directory_structure: Record<string, unknown>;
  coding_conventions: string[];
  architectural_decisions: string[];
  development_instructions: Record<string, unknown>;
  scanner_config: ScannerConfig;
  updated_at: string;
}

export interface CollectionRegistry<T> {
  schema_version: number;
  category: CollectionCategory;
  records: Record<string, T>;
}

export interface BaseRegistryRecord {
  id: string;
  name: string;
  description?: string;
  implementation_notes?: string;
  auto_discovered?: boolean;
  file_status?: FileStatus;
}

export interface PageRecord extends BaseRegistryRecord {
  file_location: string;
  components_used?: string[];
  functionalities_used?: string[];
  stylesheets_used?: string[];
  assets_used?: string[];
  dependencies?: string[];
  external_dependencies?: string[];
  pages_depending_on_it?: string[];
  file_hash?: string;
}

export interface ComponentRecord extends BaseRegistryRecord {
  file_location: string;
  props?: Record<string, unknown> | unknown[];
  child_components?: string[];
  dependencies?: string[];
  external_dependencies?: string[];
  components_depending_on_it?: string[];
  pages_using_it?: string[];
  functionalities_used?: string[];
  associated_stylesheets?: string[];
  css_classes?: string[];
  css_variables?: string[];
  assets_used?: string[];
  file_hash?: string;
}

export interface FunctionalityRecord extends BaseRegistryRecord {
  type?: string;
  relevant_files?: string[];
  dependencies?: string[];
  external_dependencies?: string[];
  functionalities_depending_on_it?: string[];
  pages_using_it?: string[];
  components_using_it?: string[];
  api_endpoints?: unknown[];
  database_entities?: string[];
  file_hashes?: Record<string, string>;
}

export interface StylesheetRecord extends BaseRegistryRecord {
  file_location: string;
  components_affected?: string[];
  pages_affected?: string[];
  css_selectors?: string[];
  css_variables?: string[];
  potential_overrides?: unknown[];
  related_stylesheets?: string[];
  styling_methodology?: string;
  file_hash?: string;
}

export interface AssetRecord extends BaseRegistryRecord {
  file_location: string;
  asset_type?: string;
  components_using_it?: string[];
  pages_using_it?: string[];
  file_hash?: string;
}

export type RegistryRecord =
  | PageRecord
  | ComponentRecord
  | FunctionalityRecord
  | StylesheetRecord
  | AssetRecord;

export interface ExternalDependencyRaw {
  id: string;
  name: string;
  packageName: string;
  external: true;
}

export interface ProjectRegistryBundle {
  project_info: ProjectInfo;
  pages: CollectionRegistry<PageRecord>;
  components: CollectionRegistry<ComponentRecord>;
  functionalities: CollectionRegistry<FunctionalityRecord>;
  stylesheets: CollectionRegistry<StylesheetRecord>;
  assets: CollectionRegistry<AssetRecord>;
}

export interface ProjectRecordCounts {
  pages: number;
  components: number;
  functionalities: number;
  stylesheets: number;
  assets: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  root_path: string;
  updated_at: string;
  counts: ProjectRecordCounts;
}

export interface GraphNode {
  id: string;
  label: string;
  category: NodeCategory;
  fileLocation: string | null;
  relevantFiles: string[];
  fileStatus: FileStatus;
  inDegree: number;
  outDegree: number;
  radius: number;
  hasAiDescription: boolean;
  raw: RegistryRecord | ExternalDependencyRaw;
}

export type EdgeKind =
  | 'uses_component'
  | 'uses_functionality'
  | 'uses_stylesheet'
  | 'uses_asset'
  | 'child_component'
  | 'depends_on'
  | 'related_stylesheet'
  | 'external_dep';

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
}

export type DiagnosticType = 'broken_reference' | 'missing_file';

export interface RegistryDiagnostic {
  type: DiagnosticType;
  recordId: string;
  category: CollectionCategory;
  targetId?: string;
  message: string;
}

export interface GraphStats {
  nodeCount: number;
  edgeCount: number;
  issueCount: number;
  byCategory: Record<NodeCategory, number>;
  missingFileCount: number;
  brokenRefCount: number;
}

export interface NormalizedGraph {
  projectInfo: ProjectInfo;
  nodes: GraphNode[];
  edges: GraphEdge[];
  issues: RegistryDiagnostic[];
  stats: GraphStats;
}
