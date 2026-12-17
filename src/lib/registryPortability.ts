import type {
  AssetRecord,
  CollectionCategory,
  CollectionRegistry,
  ComponentRecord,
  FileStatus,
  FunctionalityRecord,
  PageRecord,
  ProjectInfo,
  ProjectRegistryBundle,
  RegistryRecord,
  StylesheetRecord,
} from '../types/registry';

export type PortabilityFormat = 'md' | 'txt' | 'json';

export interface ImportedRegistryResult {
  bundle: ProjectRegistryBundle;
  mode: 'exact' | 'parsed';
  warnings: string[];
  format: PortabilityFormat;
}

const COLLECTION_CATEGORIES: readonly CollectionCategory[] = [
  'pages',
  'components',
  'functionalities',
  'stylesheets',
  'assets',
];

const CATEGORY_TITLES: Record<CollectionCategory, string> = {
  pages: 'Pages',
  components: 'Components',
  functionalities: 'Functionalities',
  stylesheets: 'Stylesheets',
  assets: 'Assets',
};

const MD_BUNDLE_RE = /<!--\s*AG-CF-GRAPH-BUNDLE:v1\r?\n([\s\S]*?)\r?\n-->/;
const TXT_BUNDLE_RE =
  /===\s*AG-CF-GRAPH-BUNDLE:v1\s*===\r?\n([\s\S]*?)\r?\n===\s*END AG-CF-GRAPH-BUNDLE\s*===/;

const VALID_FILE_STATUSES = new Set<FileStatus>([
  'valid',
  'unverified',
  'missing',
  'virtual',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asCleanString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asSingleLine(value: unknown): string {
  return asCleanString(value).replace(/\r?\n+/g, ' ');
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const items: string[] = [];
  for (const entry of value) {
    const clean = asSingleLine(entry);
    if (clean) items.push(clean);
  }
  return items;
}

function sortedRecordEntries(
  records: Readonly<Record<string, unknown>> | undefined
): Array<[string, RegistryRecord]> {
  if (!records) return [];
  return Object.entries(records)
    .filter((entry): entry is [string, RegistryRecord] => isPlainObject(entry[1]))
    .sort(([a], [b]) => a.localeCompare(b));
}

function formatPropsSummary(props: ComponentRecord['props']): string {
  if (!props) return '';
  if (Array.isArray(props)) {
    const parts: string[] = [];
    for (const item of props) {
      if (typeof item === 'string') {
        const clean = asSingleLine(item);
        if (clean) parts.push(clean);
      } else if (isPlainObject(item)) {
        const key = asSingleLine(item.name ?? item.key);
        const typeVal = asSingleLine(item.type ?? item.value ?? item.default);
        if (key) parts.push(typeVal ? `${key}=${typeVal}` : key);
      }
    }
    return parts.join(', ');
  }
  if (isPlainObject(props)) {
    return Object.entries(props)
      .map(([key, value]) => {
        if (typeof value === 'string') {
          return `${key}=${asSingleLine(value)}`;
        }
        if (isPlainObject(value) && typeof value.type === 'string') {
          return `${key}=${asSingleLine(value.type)}`;
        }
        try {
          return `${key}=${JSON.stringify(value)}`;
        } catch {
          return key;
        }
      })
      .join(', ');
  }
  return '';
}

function formatApiEndpoints(endpoints: unknown[] | undefined): string {
  if (!Array.isArray(endpoints) || endpoints.length === 0) return '';
  const items: string[] = [];
  for (const entry of endpoints) {
    if (typeof entry === 'string') {
      const clean = asSingleLine(entry);
      if (clean) items.push(clean);
    } else if (isPlainObject(entry)) {
      const method = asSingleLine(entry.method).toUpperCase();
      const path = asSingleLine(entry.path ?? entry.endpoint ?? entry.url);
      if (method && path) {
        items.push(`${method} ${path}`);
      } else {
        try {
          items.push(JSON.stringify(entry));
        } catch {
          // ignore unserializable endpoint
        }
      }
    }
  }
  return items.join(', ');
}

function buildRecordLines(
  category: CollectionCategory,
  id: string,
  record: RegistryRecord
): Array<[string, string]> {
  const fields: Array<[string, string]> = [];
  const name = asSingleLine(record.name);
  if (name && name !== id) {
    fields.push(['Name', name]);
  }

  if (category === 'functionalities') {
    const fn = record as FunctionalityRecord;
    const files = asStringArray(fn.relevant_files);
    if (files.length === 1) {
      fields.push(['File', files[0]]);
    } else if (files.length > 1) {
      fields.push(['Files', files.join(', ')]);
    }
  } else {
    const fileLoc = asSingleLine(
      (record as PageRecord | ComponentRecord | StylesheetRecord | AssetRecord)
        .file_location
    );
    if (fileLoc) {
      fields.push(['File', fileLoc]);
    }
  }

  if (record.file_status) {
    fields.push(['Status', record.file_status]);
  }

  const description = asSingleLine(record.description);
  if (description) {
    fields.push(['Description', description]);
  }

  switch (category) {
    case 'pages': {
      const page = record as PageRecord;
      const comps = asStringArray(page.components_used);
      const funcs = asStringArray(page.functionalities_used);
      const styles = asStringArray(page.stylesheets_used);
      const assets = asStringArray(page.assets_used);
      const deps = asStringArray(page.dependencies);
      const exts = asStringArray(page.external_dependencies);
      if (comps.length > 0) fields.push(['Components Used', comps.join(', ')]);
      if (funcs.length > 0) fields.push(['Functionalities Used', funcs.join(', ')]);
      if (styles.length > 0) fields.push(['Stylesheets Used', styles.join(', ')]);
      if (assets.length > 0) fields.push(['Assets Used', assets.join(', ')]);
      if (deps.length > 0) fields.push(['Dependencies', deps.join(', ')]);
      if (exts.length > 0) fields.push(['External', exts.join(', ')]);
      break;
    }
    case 'components': {
      const comp = record as ComponentRecord;
      const propsSummary = formatPropsSummary(comp.props);
      const cssClasses = asStringArray(comp.css_classes);
      const cssVars = asStringArray(comp.css_variables);
      const children = asStringArray(comp.child_components);
      const funcs = asStringArray(comp.functionalities_used);
      const styles = asStringArray(comp.associated_stylesheets);
      const assets = asStringArray(comp.assets_used);
      const deps = asStringArray(comp.dependencies);
      const exts = asStringArray(comp.external_dependencies);
      if (propsSummary) fields.push(['Props', propsSummary]);
      if (cssClasses.length > 0) fields.push(['CSS Classes', cssClasses.join(', ')]);
      if (cssVars.length > 0) fields.push(['CSS Variables', cssVars.join(', ')]);
      if (children.length > 0) fields.push(['Child Components', children.join(', ')]);
      if (funcs.length > 0) fields.push(['Functionalities Used', funcs.join(', ')]);
      if (styles.length > 0) fields.push(['Stylesheets Used', styles.join(', ')]);
      if (assets.length > 0) fields.push(['Assets Used', assets.join(', ')]);
      if (deps.length > 0) fields.push(['Dependencies', deps.join(', ')]);
      if (exts.length > 0) fields.push(['External', exts.join(', ')]);
      break;
    }
    case 'functionalities': {
      const fn = record as FunctionalityRecord;
      const fnType = asSingleLine(fn.type);
      const endpoints = formatApiEndpoints(fn.api_endpoints);
      const dbEntities = asStringArray(fn.database_entities);
      const deps = asStringArray(fn.dependencies);
      const exts = asStringArray(fn.external_dependencies);
      if (fnType) fields.push(['Type', fnType]);
      if (endpoints) fields.push(['API Endpoints', endpoints]);
      if (dbEntities.length > 0) fields.push(['Database Entities', dbEntities.join(', ')]);
      if (deps.length > 0) fields.push(['Dependencies', deps.join(', ')]);
      if (exts.length > 0) fields.push(['External', exts.join(', ')]);
      break;
    }
    case 'stylesheets': {
      const style = record as StylesheetRecord;
      const methodology = asSingleLine(style.styling_methodology);
      const selectors = asStringArray(style.css_selectors);
      const vars = asStringArray(style.css_variables);
      const related = asStringArray(style.related_stylesheets);
      if (methodology) fields.push(['Styling', methodology]);
      if (selectors.length > 0) fields.push(['CSS Selectors', selectors.join(', ')]);
      if (vars.length > 0) fields.push(['CSS Variables', vars.join(', ')]);
      if (related.length > 0) fields.push(['Related Stylesheets', related.join(', ')]);
      break;
    }
    case 'assets': {
      const asset = record as AssetRecord;
      const assetType = asSingleLine(asset.asset_type);
      if (assetType) fields.push(['Asset Type', assetType]);
      break;
    }
  }

  const notes = asSingleLine(record.implementation_notes);
  if (notes) {
    fields.push(['Notes', notes]);
  }

  return fields;
}

function serializeMarkdownSafeBundle(bundle: ProjectRegistryBundle): string {
  return JSON.stringify(bundle)
    .replace(/-->/g, '--\\u003e')
    .replace(/<!--/g, '\\u003c!--');
}

function serializeTextSafeBundle(bundle: ProjectRegistryBundle): string {
  return JSON.stringify(bundle).replace(
    /=== END AG-CF-GRAPH-BUNDLE ===/g,
    '\\u003d== END AG-CF-GRAPH-BUNDLE ==='
  );
}

/**
 * Exports a canonical ProjectRegistryBundle to a structured Markdown document
 * with an embedded v1 JSON comment block for lossless round-trip import.
 */
export function exportRegistryToMarkdown(bundle: ProjectRegistryBundle): string {
  const info = bundle.project_info;
  const projectName = asSingleLine(info.name) || info.id || 'Project Registry';
  const projectId = asSingleLine(info.id) || 'project';
  const lines: string[] = [];

  lines.push(`# ${projectName} (${projectId})`);
  lines.push('');
  lines.push(`- Project ID: ${projectId}`);
  if (asSingleLine(info.root_path)) {
    lines.push(`- Root Path: ${asSingleLine(info.root_path)}`);
  }
  if (asSingleLine(info.description)) {
    lines.push(`- Description: ${asSingleLine(info.description)}`);
  }
  const languages = asStringArray(info.languages);
  if (languages.length > 0) {
    lines.push(`- Languages: ${languages.join(', ')}`);
  }
  const frameworks = asStringArray(info.frameworks);
  if (frameworks.length > 0) {
    lines.push(`- Frameworks: ${frameworks.join(', ')}`);
  }
  const entryPoints = asStringArray(info.entry_points);
  if (entryPoints.length > 0) {
    lines.push(`- Entry Points: ${entryPoints.join(', ')}`);
  }
  if (asSingleLine(info.updated_at)) {
    lines.push(`- Exported At: ${asSingleLine(info.updated_at)}`);
  }

  for (const category of COLLECTION_CATEGORIES) {
    lines.push('');
    lines.push(`## ${CATEGORY_TITLES[category]}`);
    const entries = sortedRecordEntries(bundle[category]?.records);
    if (entries.length === 0) {
      lines.push('');
      lines.push('_None_');
      continue;
    }

    for (const [key, record] of entries) {
      const recordId = asSingleLine(record.id) || key;
      lines.push('');
      lines.push(`### ${recordId}`);
      for (const [label, value] of buildRecordLines(category, recordId, record)) {
        lines.push(`- ${label}: ${value}`);
      }
    }
  }

  lines.push('');
  lines.push('<!-- AG-CF-GRAPH-BUNDLE:v1');
  lines.push(serializeMarkdownSafeBundle(bundle));
  lines.push('-->');
  lines.push('');

  return lines.join('\n');
}

/**
 * Exports a canonical ProjectRegistryBundle to a structured plain-text document
 * with an embedded v1 JSON block for lossless round-trip import.
 */
export function exportRegistryToText(bundle: ProjectRegistryBundle): string {
  const info = bundle.project_info;
  const projectName = asSingleLine(info.name) || info.id || 'Project Registry';
  const projectId = asSingleLine(info.id) || 'project';
  const lines: string[] = [];

  lines.push('=== PROJECT ===');
  lines.push(`Name: ${projectName}`);
  lines.push(`ID: ${projectId}`);
  if (asSingleLine(info.root_path)) {
    lines.push(`Root Path: ${asSingleLine(info.root_path)}`);
  }
  if (asSingleLine(info.description)) {
    lines.push(`Description: ${asSingleLine(info.description)}`);
  }
  const languages = asStringArray(info.languages);
  if (languages.length > 0) {
    lines.push(`Languages: ${languages.join(', ')}`);
  }
  const frameworks = asStringArray(info.frameworks);
  if (frameworks.length > 0) {
    lines.push(`Frameworks: ${frameworks.join(', ')}`);
  }
  const entryPoints = asStringArray(info.entry_points);
  if (entryPoints.length > 0) {
    lines.push(`Entry Points: ${entryPoints.join(', ')}`);
  }
  if (asSingleLine(info.updated_at)) {
    lines.push(`Exported At: ${asSingleLine(info.updated_at)}`);
  }

  for (const category of COLLECTION_CATEGORIES) {
    lines.push('');
    lines.push(`=== ${CATEGORY_TITLES[category].toUpperCase()} ===`);
    const entries = sortedRecordEntries(bundle[category]?.records);
    if (entries.length === 0) {
      lines.push('(none)');
      continue;
    }

    for (const [key, record] of entries) {
      const recordId = asSingleLine(record.id) || key;
      lines.push('');
      lines.push(`[${recordId}]`);
      for (const [label, value] of buildRecordLines(category, recordId, record)) {
        lines.push(`${label}: ${value}`);
      }
    }
  }

  lines.push('');
  lines.push('=== AG-CF-GRAPH-BUNDLE:v1 ===');
  lines.push(serializeTextSafeBundle(bundle));
  lines.push('=== END AG-CF-GRAPH-BUNDLE ===');
  lines.push('');

  return lines.join('\n');
}

function makeDefaultProjectInfo(overrides: Partial<ProjectInfo> = {}): ProjectInfo {
  const id = asCleanString(overrides.id) || 'imported-snapshot';
  const name = asCleanString(overrides.name) || id;
  return {
    schema_version:
      typeof overrides.schema_version === 'number' ? overrides.schema_version : 1,
    id,
    name,
    root_path: asCleanString(overrides.root_path),
    description: asCleanString(overrides.description),
    languages: asStringArray(overrides.languages),
    frameworks: asStringArray(overrides.frameworks),
    entry_points: asStringArray(overrides.entry_points),
    directory_structure: isPlainObject(overrides.directory_structure)
      ? overrides.directory_structure
      : {},
    coding_conventions: asStringArray(overrides.coding_conventions),
    architectural_decisions: asStringArray(overrides.architectural_decisions),
    development_instructions: isPlainObject(overrides.development_instructions)
      ? overrides.development_instructions
      : {},
    scanner_config: isPlainObject(overrides.scanner_config)
      ? overrides.scanner_config
      : {},
    updated_at: asCleanString(overrides.updated_at),
  };
}

function makeEmptyCollection<T>(category: CollectionCategory): CollectionRegistry<T> {
  return {
    schema_version: 1,
    category,
    records: {},
  };
}

function slugifyProjectId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'imported-snapshot';
}

function normalizeExactBundle(candidate: unknown): ProjectRegistryBundle {
  if (!isPlainObject(candidate)) {
    throw new Error('Invalid registry bundle: expected a JSON object.');
  }

  const rawInfo = candidate.project_info;
  if (!isPlainObject(rawInfo)) {
    throw new Error('Invalid registry bundle: missing or invalid project_info object.');
  }

  const rawId = asCleanString(rawInfo.id);
  const rawName = asCleanString(rawInfo.name);
  if (!rawId && !rawName) {
    throw new Error(
      'Invalid registry bundle: project_info must include a non-empty id or name.'
    );
  }

  let presentCollectionCount = 0;
  for (const category of COLLECTION_CATEGORIES) {
    const rawCol = candidate[category];
    if (rawCol === undefined) continue;
    presentCollectionCount += 1;
    if (!isPlainObject(rawCol)) {
      throw new Error(
        `Invalid registry bundle: "${category}" must be a collection object.`
      );
    }
    if (rawCol.records !== undefined && !isPlainObject(rawCol.records)) {
      throw new Error(
        `Invalid registry bundle: "${category}.records" must be a record map.`
      );
    }
  }

  if (presentCollectionCount === 0) {
    throw new Error(
      'Invalid registry bundle: expected at least one collection (pages, components, functionalities, stylesheets, or assets).'
    );
  }

  const normalizedInfo: ProjectInfo = {
    ...makeDefaultProjectInfo(),
    ...(rawInfo as Partial<ProjectInfo>),
    id: rawId || slugifyProjectId(rawName),
    name: rawName || rawId,
  };

  const rawRecord: Record<string, unknown> = candidate;

  function normalizeCol<T>(category: CollectionCategory): CollectionRegistry<T> {
    const rawCol = rawRecord[category] as Partial<CollectionRegistry<T>> | undefined;
    if (!rawCol) {
      return makeEmptyCollection<T>(category);
    }
    return {
      schema_version:
        typeof rawCol.schema_version === 'number' ? rawCol.schema_version : 1,
      category,
      records: isPlainObject(rawCol.records)
        ? (rawCol.records as Record<string, T>)
        : {},
    };
  }

  return {
    project_info: normalizedInfo,
    pages: normalizeCol<PageRecord>('pages'),
    components: normalizeCol<ComponentRecord>('components'),
    functionalities: normalizeCol<FunctionalityRecord>('functionalities'),
    stylesheets: normalizeCol<StylesheetRecord>('stylesheets'),
    assets: normalizeCol<AssetRecord>('assets'),
  };
}

function parseCategoryHeader(rawName: string): CollectionCategory | null {
  const normalized = rawName.trim().toLowerCase();
  if (normalized === 'pages' || normalized === 'page') return 'pages';
  if (normalized === 'components' || normalized === 'component') return 'components';
  if (normalized === 'functionalities' || normalized === 'functionality') {
    return 'functionalities';
  }
  if (
    normalized === 'stylesheets' ||
    normalized === 'stylesheet' ||
    normalized === 'styles'
  ) {
    return 'stylesheets';
  }
  if (normalized === 'assets' || normalized === 'asset') return 'assets';
  return null;
}

function stripBackticks(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('`') && trimmed.endsWith('`') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function splitCommaList(value: string): string[] {
  const items: string[] = [];
  for (const part of value.split(',')) {
    const clean = stripBackticks(part);
    if (!clean || clean.toLowerCase() === 'none' || clean === '(none)' || clean === '-') {
      continue;
    }
    items.push(clean);
  }
  return items;
}

function stripCategoryPrefix(token: string): string {
  const colonIdx = token.indexOf(':');
  if (colonIdx <= 0) return token;
  const prefix = token.slice(0, colonIdx).trim().toLowerCase();
  if (
    prefix === 'pages' ||
    prefix === 'components' ||
    prefix === 'functionalities' ||
    prefix === 'stylesheets' ||
    prefix === 'assets'
  ) {
    return token.slice(colonIdx + 1).trim();
  }
  return token;
}

function splitRefList(value: string): string[] {
  return splitCommaList(value).map(stripCategoryPrefix).filter(Boolean);
}

function parseKeyValueLine(line: string): { key: string; value: string } | null {
  const strippedBullet = line.trim().replace(/^[-*]\s+/, '');
  const boldColonInside = strippedBullet.match(/^\*\*([^*:]+?):\*\*\s*(.*)$/);
  if (boldColonInside) {
    return {
      key: boldColonInside[1].trim().toLowerCase().replace(/\s+/g, ' '),
      value: boldColonInside[2].trim(),
    };
  }
  const boldColonOutside = strippedBullet.match(/^\*\*([^*:]+?)\*\*:\s*(.*)$/);
  if (boldColonOutside) {
    return {
      key: boldColonOutside[1].trim().toLowerCase().replace(/\s+/g, ' '),
      value: boldColonOutside[2].trim(),
    };
  }
  const plainMatch = strippedBullet.match(/^([A-Za-z][A-Za-z0-9 _/-]*?):\s*(.*)$/);
  if (plainMatch) {
    return {
      key: plainMatch[1].trim().toLowerCase().replace(/\s+/g, ' '),
      value: plainMatch[2].trim(),
    };
  }
  return null;
}

function parseHeadingIdentity(rawHeading: string): { id: string; name?: string } {
  const cleaned = stripBackticks(rawHeading);
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const label = stripBackticks(parenMatch[1]);
    const id = stripBackticks(parenMatch[2]);
    return { id: id || label, name: label || id };
  }
  return { id: cleaned };
}

function parsePropsValue(value: string): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const part of splitCommaList(value)) {
    const eqIdx = part.indexOf('=');
    const colonIdx = part.indexOf(':');
    const splitIdx = eqIdx > 0 ? eqIdx : colonIdx;
    if (splitIdx > 0) {
      const k = part.slice(0, splitIdx).trim();
      const v = part.slice(splitIdx + 1).trim();
      if (k) props[k] = v;
    } else if (part) {
      props[part] = 'unknown';
    }
  }
  return props;
}

function createEmptyRecord(
  category: CollectionCategory,
  id: string,
  name?: string
): RegistryRecord {
  const resolvedName = name || id;
  if (category === 'functionalities') {
    return {
      id,
      name: resolvedName,
      relevant_files: [],
      file_status: 'unverified',
    };
  }
  return {
    id,
    name: resolvedName,
    file_location: '',
    file_status: 'unverified',
  };
}

function applyRecordField(
  category: CollectionCategory,
  record: RegistryRecord,
  key: string,
  value: string,
  warnings: string[]
): void {
  if (!value) return;

  switch (key) {
    case 'id': {
      record.id = stripBackticks(value);
      break;
    }
    case 'name': {
      record.name = value;
      break;
    }
    case 'file':
    case 'file location':
    case 'path': {
      const cleanPath = stripBackticks(value);
      if (category === 'functionalities') {
        const fn = record as FunctionalityRecord;
        fn.relevant_files = cleanPath ? [cleanPath] : [];
      } else {
        (
          record as PageRecord | ComponentRecord | StylesheetRecord | AssetRecord
        ).file_location = cleanPath;
      }
      break;
    }
    case 'files':
    case 'relevant files': {
      const files = splitCommaList(value);
      if (category === 'functionalities') {
        (record as FunctionalityRecord).relevant_files = files;
      } else if (files[0]) {
        (
          record as PageRecord | ComponentRecord | StylesheetRecord | AssetRecord
        ).file_location = files[0];
      }
      break;
    }
    case 'status':
    case 'file status': {
      const candidateStatus = value.toLowerCase() as FileStatus;
      if (VALID_FILE_STATUSES.has(candidateStatus)) {
        record.file_status = candidateStatus;
      } else {
        warnings.push(
          `Unknown file status "${value}" on ${category}:${record.id}; defaulted to "unverified".`
        );
      }
      break;
    }
    case 'description': {
      record.description = value;
      break;
    }
    case 'notes':
    case 'implementation notes': {
      record.implementation_notes = value;
      break;
    }
    case 'type':
    case 'functionality type': {
      if (category === 'functionalities') {
        (record as FunctionalityRecord).type = value;
      } else if (category === 'assets') {
        (record as AssetRecord).asset_type = value;
      }
      break;
    }
    case 'asset type': {
      if (category === 'assets') {
        (record as AssetRecord).asset_type = value;
      }
      break;
    }
    case 'styling':
    case 'styling methodology': {
      if (category === 'stylesheets') {
        (record as StylesheetRecord).styling_methodology = value;
      }
      break;
    }
    case 'props': {
      if (category === 'components') {
        (record as ComponentRecord).props = parsePropsValue(value);
      }
      break;
    }
    case 'api endpoints': {
      if (category === 'functionalities') {
        (record as FunctionalityRecord).api_endpoints = splitCommaList(value);
      }
      break;
    }
    case 'database entities': {
      if (category === 'functionalities') {
        (record as FunctionalityRecord).database_entities = splitCommaList(value);
      }
      break;
    }
    case 'components used':
    case 'components': {
      if (category === 'pages') {
        (record as PageRecord).components_used = splitRefList(value);
      }
      break;
    }
    case 'child components': {
      if (category === 'components') {
        (record as ComponentRecord).child_components = splitRefList(value);
      }
      break;
    }
    case 'functionalities used':
    case 'functionalities': {
      if (category === 'pages') {
        (record as PageRecord).functionalities_used = splitRefList(value);
      } else if (category === 'components') {
        (record as ComponentRecord).functionalities_used = splitRefList(value);
      }
      break;
    }
    case 'stylesheets used':
    case 'stylesheets':
    case 'associated stylesheets': {
      if (category === 'pages') {
        (record as PageRecord).stylesheets_used = splitRefList(value);
      } else if (category === 'components') {
        (record as ComponentRecord).associated_stylesheets = splitRefList(value);
      }
      break;
    }
    case 'assets used':
    case 'assets': {
      if (category === 'pages') {
        (record as PageRecord).assets_used = splitRefList(value);
      } else if (category === 'components') {
        (record as ComponentRecord).assets_used = splitRefList(value);
      }
      break;
    }
    case 'dependencies':
    case 'deps': {
      if (category === 'pages') {
        (record as PageRecord).dependencies = splitRefList(value);
      } else if (category === 'components') {
        (record as ComponentRecord).dependencies = splitRefList(value);
      } else if (category === 'functionalities') {
        (record as FunctionalityRecord).dependencies = splitRefList(value);
      }
      break;
    }
    case 'related stylesheets': {
      if (category === 'stylesheets') {
        (record as StylesheetRecord).related_stylesheets = splitRefList(value);
      }
      break;
    }
    case 'external':
    case 'external dependencies': {
      const exts = splitCommaList(value);
      if (category === 'pages') {
        (record as PageRecord).external_dependencies = exts;
      } else if (category === 'components') {
        (record as ComponentRecord).external_dependencies = exts;
      } else if (category === 'functionalities') {
        (record as FunctionalityRecord).external_dependencies = exts;
      }
      break;
    }
    case 'css classes': {
      if (category === 'components') {
        (record as ComponentRecord).css_classes = splitCommaList(value);
      }
      break;
    }
    case 'css selectors': {
      if (category === 'stylesheets') {
        (record as StylesheetRecord).css_selectors = splitCommaList(value);
      }
      break;
    }
    case 'css variables': {
      if (category === 'components') {
        (record as ComponentRecord).css_variables = splitCommaList(value);
      } else if (category === 'stylesheets') {
        (record as StylesheetRecord).css_variables = splitCommaList(value);
      }
      break;
    }
    case 'potential overrides': {
      if (category === 'stylesheets') {
        (record as StylesheetRecord).potential_overrides = splitCommaList(value);
      }
      break;
    }
  }
}

function parseStructuredTextFallback(rawText: string): ImportedRegistryResult {
  const lines = rawText.split(/\r?\n/);
  const warnings: string[] = [
    'Imported via structured text parser (exact v1 metadata block not present).',
  ];

  const collections: Record<CollectionCategory, Record<string, RegistryRecord>> = {
    pages: {},
    components: {},
    functionalities: {},
    stylesheets: {},
    assets: {},
  };

  const projectOverrides: Partial<ProjectInfo> = {};
  let hasProjectSection = false;
  let recognizedCategorySections = 0;
  let parsedRecordCount = 0;
  let txtScore = 0;
  let mdScore = 0;

  let currentCategory: CollectionCategory | null = null;
  let inProjectHeader = false;
  let currentRecord: RegistryRecord | null = null;

  function commitCurrentRecord(): void {
    if (!currentCategory || !currentRecord) return;
    const key = currentRecord.id.trim();
    if (!key) return;
    collections[currentCategory][key] = currentRecord;
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const txtBanner = line.match(/^===\s*([A-Za-z0-9 _-]+?)\s*===$/);
    if (txtBanner) {
      txtScore += 1;
      const sectionName = txtBanner[1].trim();
      if (
        sectionName.toUpperCase() === 'PROJECT' ||
        sectionName.toUpperCase() === 'PROJECT INFO'
      ) {
        commitCurrentRecord();
        currentRecord = null;
        currentCategory = null;
        inProjectHeader = true;
        hasProjectSection = true;
        continue;
      }
      const cat = parseCategoryHeader(sectionName);
      if (cat) {
        commitCurrentRecord();
        currentRecord = null;
        currentCategory = cat;
        inProjectHeader = false;
        recognizedCategorySections += 1;
        continue;
      }
    }

    const h1Match = line.match(/^#\s+(.+)$/);
    if (h1Match) {
      mdScore += 1;
      const h1Cat = parseCategoryHeader(h1Match[1]);
      if (h1Cat) {
        commitCurrentRecord();
        currentRecord = null;
        currentCategory = h1Cat;
        inProjectHeader = false;
        recognizedCategorySections += 1;
        continue;
      }
      const identity = parseHeadingIdentity(h1Match[1]);
      if (identity.name) {
        projectOverrides.name = identity.name;
        projectOverrides.id = identity.id;
      } else if (!projectOverrides.name) {
        projectOverrides.name = identity.id;
      }
      inProjectHeader = true;
      continue;
    }

    const h2Match = line.match(/^##\s+(.+)$/);
    if (h2Match) {
      mdScore += 1;
      const cat = parseCategoryHeader(h2Match[1]);
      if (cat) {
        commitCurrentRecord();
        currentRecord = null;
        currentCategory = cat;
        inProjectHeader = false;
        recognizedCategorySections += 1;
        continue;
      }
    }

    const h3Match = line.match(/^###\s+(.+)$/);
    if (h3Match && currentCategory) {
      mdScore += 1;
      commitCurrentRecord();
      const identity = parseHeadingIdentity(h3Match[1]);
      currentRecord = createEmptyRecord(currentCategory, identity.id, identity.name);
      parsedRecordCount += 1;
      continue;
    }

    const bracketMatch = line.match(/^\[([^\]]+)\]$/);
    if (bracketMatch && currentCategory) {
      txtScore += 1;
      commitCurrentRecord();
      const identity = parseHeadingIdentity(bracketMatch[1]);
      currentRecord = createEmptyRecord(currentCategory, identity.id, identity.name);
      parsedRecordCount += 1;
      continue;
    }

    const kv = parseKeyValueLine(line);
    if (!kv) continue;

    if (currentCategory && currentRecord) {
      applyRecordField(currentCategory, currentRecord, kv.key, kv.value, warnings);
    } else if (inProjectHeader || !currentCategory) {
      switch (kv.key) {
        case 'project id':
        case 'id':
          projectOverrides.id = kv.value;
          break;
        case 'project':
        case 'project name':
        case 'name':
          projectOverrides.name = kv.value;
          break;
        case 'root path':
        case 'root':
          projectOverrides.root_path = kv.value;
          break;
        case 'description':
          projectOverrides.description = kv.value;
          break;
        case 'languages':
          projectOverrides.languages = splitCommaList(kv.value);
          break;
        case 'frameworks':
          projectOverrides.frameworks = splitCommaList(kv.value);
          break;
        case 'entry points':
          projectOverrides.entry_points = splitCommaList(kv.value);
          break;
        case 'exported at':
        case 'updated at':
          projectOverrides.updated_at = kv.value;
          break;
      }
    }
  }

  commitCurrentRecord();

  if (parsedRecordCount === 0 && recognizedCategorySections === 0 && !hasProjectSection) {
    throw new Error(
      'Unrecognized registry document: no AG-CF-GRAPH-BUNDLE:v1 block or recognizable category/record sections found.'
    );
  }

  if (!projectOverrides.id) {
    if (projectOverrides.name) {
      projectOverrides.id = slugifyProjectId(projectOverrides.name);
      warnings.push(
        `Project ID header missing; derived "${projectOverrides.id}" from project name.`
      );
    } else {
      projectOverrides.id = 'imported-snapshot';
      projectOverrides.name = 'Imported Snapshot';
      warnings.push(
        'Project metadata header missing; defaulted project identity to "imported-snapshot".'
      );
    }
  }

  const bundle: ProjectRegistryBundle = {
    project_info: makeDefaultProjectInfo(projectOverrides),
    pages: {
      schema_version: 1,
      category: 'pages',
      records: collections.pages as Record<string, PageRecord>,
    },
    components: {
      schema_version: 1,
      category: 'components',
      records: collections.components as Record<string, ComponentRecord>,
    },
    functionalities: {
      schema_version: 1,
      category: 'functionalities',
      records: collections.functionalities as Record<string, FunctionalityRecord>,
    },
    stylesheets: {
      schema_version: 1,
      category: 'stylesheets',
      records: collections.stylesheets as Record<string, StylesheetRecord>,
    },
    assets: {
      schema_version: 1,
      category: 'assets',
      records: collections.assets as Record<string, AssetRecord>,
    },
  };

  return {
    bundle,
    mode: 'parsed',
    warnings,
    format: txtScore > mdScore ? 'txt' : 'md',
  };
}

/**
 * Parses an imported `.md`, `.txt`, or raw JSON ProjectIntelligence registry
 * document into a validated ProjectRegistryBundle. Returns `mode: 'exact'`
 * when an embedded v1 bundle block or canonical JSON bundle is decoded, or
 * `mode: 'parsed'` via deterministic structured-text fallback parsing.
 */
export function parseImportedRegistry(rawText: string): ImportedRegistryResult {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    throw new Error('Imported registry content cannot be empty.');
  }

  const trimmed = rawText.trim();

  const mdMatch = rawText.match(MD_BUNDLE_RE);
  if (mdMatch) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(mdMatch[1].trim());
    } catch (err) {
      throw new Error(
        `Corrupted embedded Markdown v1 bundle JSON: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
    return {
      bundle: normalizeExactBundle(parsedJson),
      mode: 'exact',
      warnings: [],
      format: 'md',
    };
  }

  const txtMatch = rawText.match(TXT_BUNDLE_RE);
  if (txtMatch) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(txtMatch[1].trim());
    } catch (err) {
      throw new Error(
        `Corrupted embedded plain-text v1 bundle JSON: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
    return {
      bundle: normalizeExactBundle(parsedJson),
      mode: 'exact',
      warnings: [],
      format: 'txt',
    };
  }

  if (trimmed.startsWith('{')) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(
        `Invalid JSON registry bundle: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    return {
      bundle: normalizeExactBundle(parsedJson),
      mode: 'exact',
      warnings: [],
      format: 'json',
    };
  }

  return parseStructuredTextFallback(rawText);
}
