import type { CollectionCategory, ProjectRegistryBundle } from '../types/registry';
import type {
  CategoryDiffSummary,
  RecordDiffEntry,
  RegistryDiffSummary,
} from '../types/telemetry';

const DIFF_CATEGORIES: readonly CollectionCategory[] = [
  'pages',
  'components',
  'functionalities',
  'stylesheets',
  'assets',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      if (!deepEqual(a[key], b[key])) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function getChangedObjectFields(
  currentObj: Record<string, unknown>,
  snapshotObj: Record<string, unknown>
): string[] {
  const keys = new Set([...Object.keys(currentObj), ...Object.keys(snapshotObj)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (!deepEqual(currentObj[key], snapshotObj[key])) {
      changed.push(key);
    }
  }
  return changed.sort();
}

function readRecordDisplayName(record: Record<string, unknown>, fallbackId: string): string {
  return typeof record.name === 'string' && record.name.trim().length > 0
    ? record.name
    : fallbackId;
}

/**
 * Computes a deterministic pre-rollback diff describing what restoring `snapshot`
 * over `current` will add, remove, or modify across all 6 canonical registries.
 * `totalChanges` counts changed records across the 5 collections plus 1 when `project_info` differs.
 */
export function computeRegistryDiff(
  current: ProjectRegistryBundle,
  snapshot: ProjectRegistryBundle
): RegistryDiffSummary {
  const projectInfoChangedFields = getChangedObjectFields(
    (current.project_info ?? {}) as unknown as Record<string, unknown>,
    (snapshot.project_info ?? {}) as unknown as Record<string, unknown>
  );

  const categories: CategoryDiffSummary[] = DIFF_CATEGORIES.map((category) => {
    const currentRecords = (current[category]?.records ?? {}) as unknown as Record<
      string,
      Record<string, unknown>
    >;
    const snapshotRecords = (snapshot[category]?.records ?? {}) as unknown as Record<
      string,
      Record<string, unknown>
    >;

    const allIds = Array.from(
      new Set([...Object.keys(currentRecords), ...Object.keys(snapshotRecords)])
    ).sort();

    const entries: RecordDiffEntry[] = [];
    let added = 0;
    let removed = 0;
    let modified = 0;

    for (const id of allIds) {
      const curr = currentRecords[id];
      const snap = snapshotRecords[id];

      if (!curr && snap) {
        added += 1;
        entries.push({
          id,
          category,
          kind: 'added',
          changedFields: [],
          name: readRecordDisplayName(snap, id),
        });
        continue;
      }

      if (curr && !snap) {
        removed += 1;
        entries.push({
          id,
          category,
          kind: 'removed',
          changedFields: [],
          name: readRecordDisplayName(curr, id),
        });
        continue;
      }

      if (curr && snap) {
        const changedFields = getChangedObjectFields(curr, snap);
        if (changedFields.length > 0) {
          modified += 1;
          entries.push({
            id,
            category,
            kind: 'modified',
            changedFields,
            name: readRecordDisplayName(snap, id),
          });
        }
      }
    }

    return {
      category,
      added,
      removed,
      modified,
      entries,
    };
  });

  const totalAdded = categories.reduce((sum, item) => sum + item.added, 0);
  const totalRemoved = categories.reduce((sum, item) => sum + item.removed, 0);
  const totalModified = categories.reduce((sum, item) => sum + item.modified, 0);
  const totalChanges =
    totalAdded + totalRemoved + totalModified + (projectInfoChangedFields.length > 0 ? 1 : 0);

  return {
    projectInfoChangedFields,
    categories,
    totalAdded,
    totalRemoved,
    totalModified,
    totalChanges,
  };
}
