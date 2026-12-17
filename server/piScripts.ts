import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  BackupCreateResult,
  BackupSnapshotSummary,
  DriftScanReport,
  OperationLogEntry,
  ReconcileReport,
  RollbackResult,
  ValidationReport,
} from '../src/types/telemetry';
import { CANONICAL_REGISTRY_FILES, PROJECT_ID_PATTERN } from './piWatcher';

export const ALLOWED_PI_SCRIPTS = new Set([
  'registry_validator.py',
  'project_scanner.py',
  'transaction_manager.py',
] as const);
export type AllowedPiScript =
  | 'registry_validator.py'
  | 'project_scanner.py'
  | 'transaction_manager.py';

export const BACKUP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const BACKUP_SLUG_PATTERN = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z(?:_(.+))?$/;

export interface PiProcessExecResult {
  stdout: string;
  stderr: string;
}

export type PiProcessExecError = Error & {
  code?: number | string | null;
  stdout?: string;
  stderr?: string;
  killed?: boolean;
  signal?: NodeJS.Signals | null;
};

export interface PiProcessRunOptions {
  timeoutMs: number;
  maxBuffer: number;
  env: NodeJS.ProcessEnv;
}

export type PiProcessRunner = (
  command: string,
  args: string[],
  options: PiProcessRunOptions
) => Promise<PiProcessExecResult>;

export interface PiScriptConfig {
  pythonExecutable?: string;
  scriptsDir?: string;
  runner?: PiProcessRunner;
}

export interface ResolvedPythonCommand {
  executable: string;
  prefixArgs: string[];
}

export class PiScriptError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'PiScriptError';
    this.statusCode = statusCode;
  }
}

const DEFAULT_MAX_BUFFER = 4 * 1024 * 1024;
const PYTHON_PROBE_TIMEOUT_MS = 5_000;
const VALIDATE_TIMEOUT_MS = 15_000;
const DRIFT_TIMEOUT_MS = 20_000;
const SCAN_TIMEOUT_MS = 30_000;
const BACKUP_TIMEOUT_MS = 15_000;
const ROLLBACK_TIMEOUT_MS = 20_000;
const RECONCILE_TIMEOUT_MS = 30_000;

const pythonCommandCache = new Map<string, ResolvedPythonCommand>();

function buildUtf8Env(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
  };
}

export function defaultExecRunner(
  command: string,
  args: string[],
  options: PiProcessRunOptions
): Promise<PiProcessExecResult> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        shell: false,
        windowsHide: true,
        timeout: options.timeoutMs,
        maxBuffer: options.maxBuffer,
        encoding: 'utf8',
        env: options.env,
      },
      (error, stdout, stderr) => {
        const out = typeof stdout === 'string' ? stdout : String(stdout ?? '');
        const errText = typeof stderr === 'string' ? stderr : String(stderr ?? '');
        if (error) {
          const execErr = error as PiProcessExecError;
          execErr.stdout = out;
          execErr.stderr = errText;
          reject(execErr);
          return;
        }
        resolve({ stdout: out, stderr: errText });
      }
    );
  });
}

export function clearPythonCommandCache(): void {
  pythonCommandCache.clear();
}

/**
 * Resolves and caches a working Python 3 runtime, rejecting Windows Store stubs.
 */
export async function resolvePythonCommand(
  explicitExecutable?: string,
  probeRunner?: PiProcessRunner
): Promise<ResolvedPythonCommand> {
  const override = explicitExecutable?.trim() || process.env.PI_PYTHON?.trim() || undefined;
  const useCache = probeRunner === undefined;
  const cacheKey = override ?? '__auto__';

  if (useCache) {
    const cached = pythonCommandCache.get(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const runner = probeRunner ?? defaultExecRunner;
  const candidates: ResolvedPythonCommand[] = override
    ? [{ executable: override, prefixArgs: [] }]
    : process.platform === 'win32'
      ? [
          { executable: 'python', prefixArgs: [] },
          { executable: 'py', prefixArgs: ['-3'] },
          { executable: 'python3', prefixArgs: [] },
        ]
      : [
          { executable: 'python3', prefixArgs: [] },
          { executable: 'python', prefixArgs: [] },
        ];

  const env = buildUtf8Env();
  const failures: string[] = [];

  for (const candidate of candidates) {
    try {
      const { stdout, stderr } = await runner(
        candidate.executable,
        [...candidate.prefixArgs, '--version'],
        {
          timeoutMs: PYTHON_PROBE_TIMEOUT_MS,
          maxBuffer: 64 * 1024,
          env,
        }
      );
      const versionOutput = `${stdout}\n${stderr}`.trim();
      if (/^Python 3\./im.test(versionOutput)) {
        if (useCache) {
          pythonCommandCache.set(cacheKey, candidate);
        }
        return candidate;
      }
      failures.push(`${candidate.executable}: unexpected output "${versionOutput}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failures.push(`${candidate.executable}: ${msg}`);
    }
  }

  throw new PiScriptError(
    500,
    `Python 3 runtime not found (probed: ${failures.join('; ')}). Set PI_PYTHON to a valid Python 3 executable.`
  );
}

/**
 * Resolves an allowlisted ProjectIntelligence Python script path.
 */
export async function resolveScriptPath(
  piRoot: string,
  scriptName: AllowedPiScript,
  scriptsDir?: string
): Promise<string> {
  if (!ALLOWED_PI_SCRIPTS.has(scriptName)) {
    throw new PiScriptError(500, `Script "${scriptName}" is not allowlisted`);
  }

  const candidates = scriptsDir
    ? [path.join(path.resolve(scriptsDir), scriptName)]
    : [
        path.join(path.resolve(piRoot), 'scripts', scriptName),
        path.join(os.homedir(), '.gemini', 'config', 'skills', 'ProjectIntelligence', 'scripts', scriptName),
      ];

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try next candidate
    }
  }

  throw new PiScriptError(
    500,
    `ProjectIntelligence script "${scriptName}" not found (checked: ${candidates.join(', ')})`
  );
}

async function resolveCommandForExecution(config: PiScriptConfig): Promise<ResolvedPythonCommand> {
  if (config.runner) {
    const override = config.pythonExecutable?.trim() || process.env.PI_PYTHON?.trim();
    return {
      executable: override || 'python',
      prefixArgs: [],
    };
  }
  return resolvePythonCommand(config.pythonExecutable);
}

function parseJsonStdout<T>(stdout: string, scriptName: string): T {
  const trimmed = stdout.trim();
  if (!trimmed) {
    throw new PiScriptError(500, `${scriptName} returned empty stdout instead of JSON`);
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new PiScriptError(500, `Failed to parse JSON from ${scriptName}: ${detail}`);
  }
}

async function executePiScript(
  piRoot: string,
  scriptName: AllowedPiScript,
  scriptArgs: string[],
  timeoutMs: number,
  config: PiScriptConfig,
  acceptedExitCodes: readonly number[] = []
): Promise<string> {
  const [python, scriptPath] = await Promise.all([
    resolveCommandForExecution(config),
    resolveScriptPath(piRoot, scriptName, config.scriptsDir),
  ]);
  const runner = config.runner ?? defaultExecRunner;
  const fullArgs = [...python.prefixArgs, scriptPath, ...scriptArgs];

  try {
    const { stdout } = await runner(python.executable, fullArgs, {
      timeoutMs,
      maxBuffer: DEFAULT_MAX_BUFFER,
      env: buildUtf8Env(),
    });
    return stdout;
  } catch (err) {
    const execErr = err as PiProcessExecError;
    const numericCode =
      typeof execErr.code === 'number'
        ? execErr.code
        : typeof execErr.code === 'string' && /^\d+$/.test(execErr.code)
          ? Number(execErr.code)
          : null;

    if (numericCode !== null && acceptedExitCodes.includes(numericCode) && execErr.stdout?.trim()) {
      return execErr.stdout;
    }

    const detail = execErr.stderr?.trim() || execErr.message || `exit code ${String(execErr.code ?? 'unknown')}`;
    throw new PiScriptError(500, `${scriptName} execution failed: ${detail}`);
  }
}

/**
 * Runs registry_validator.py --json (read-only). Exit code 2 returns valid JSON with valid=false.
 */
export async function runValidation(
  piRoot: string,
  projectId: string,
  config: PiScriptConfig = {}
): Promise<ValidationReport> {
  const stdout = await executePiScript(
    piRoot,
    'registry_validator.py',
    [projectId, '--root', piRoot, '--json'],
    VALIDATE_TIMEOUT_MS,
    config,
    [2]
  );

  const parsed = parseJsonStdout<Partial<Omit<ValidationReport, 'checkedAt'>>>(
    stdout,
    'registry_validator.py'
  );
  if (
    typeof parsed.valid !== 'boolean' ||
    !Array.isArray(parsed.errors) ||
    !Array.isArray(parsed.warnings)
  ) {
    throw new PiScriptError(500, 'registry_validator.py returned an unexpected JSON schema');
  }

  return {
    project: typeof parsed.project === 'string' ? parsed.project : projectId,
    valid: parsed.valid,
    errors: parsed.errors,
    warnings: parsed.warnings,
    checkedAt: new Date().toISOString(),
  };
}

function parseKeyValueStdout(stdout: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rawLine of stdout.split(/\r?\n/)) {
    const idx = rawLine.indexOf(':');
    if (idx <= 0) continue;
    const key = rawLine.slice(0, idx).trim().toUpperCase();
    const value = rawLine.slice(idx + 1).trim();
    if (key) {
      map[key] = value;
    }
  }
  return map;
}

function validateProjectIdArg(projectId: string): string {
  if (
    typeof projectId !== 'string' ||
    !PROJECT_ID_PATTERN.test(projectId) ||
    projectId === '.' ||
    projectId === '..'
  ) {
    throw new PiScriptError(400, 'Invalid project ID');
  }
  return projectId;
}

/**
 * Validates a backup snapshot ID strictly against path traversal and unsafe characters.
 */
export function validateBackupId(rawId: string): string {
  if (typeof rawId !== 'string') {
    throw new PiScriptError(400, 'Invalid backup ID');
  }
  const trimmed = rawId.trim();
  if (
    !trimmed ||
    trimmed !== rawId ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    !BACKUP_ID_PATTERN.test(trimmed)
  ) {
    throw new PiScriptError(400, 'Invalid backup ID');
  }
  return trimmed;
}

/**
 * Resolves a snapshot directory inside backups/<projectId>/<backupId> safely.
 */
export function resolveSafeBackupDir(piRoot: string, projectId: string, backupId: string): string {
  const safeProjectId = validateProjectIdArg(projectId);
  const safeBackupId = validateBackupId(backupId);
  const projBackupsDir = path.resolve(piRoot, 'backups', safeProjectId);
  const backupDir = path.resolve(projBackupsDir, safeBackupId);
  const relative = path.relative(projBackupsDir, backupDir);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
    throw new PiScriptError(400, 'Invalid backup ID');
  }
  return backupDir;
}

/**
 * Sanitizes a user-supplied backup label to ^[A-Za-z0-9_-]{1,48}$ with no leading dash.
 */
export function sanitizeBackupLabel(rawLabel?: string): string {
  if (typeof rawLabel !== 'string') return 'manual';
  const cleaned = rawLabel
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^[-_]+|_+$/g, '')
    .slice(0, 48);
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(cleaned) ? cleaned : 'manual';
}

function parseBackupFolderMeta(
  folderName: string,
  fallbackIso: string
): { createdAt: string; label: string } {
  const match = folderName.match(BACKUP_SLUG_PATTERN);
  if (match) {
    const [, year, month, day, hour, minute, second, rawLabel] = match;
    const isoCandidate = `${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`;
    const parsedTime = Date.parse(isoCandidate);
    if (!Number.isNaN(parsedTime)) {
      return {
        createdAt: new Date(parsedTime).toISOString(),
        label: rawLabel || 'snapshot',
      };
    }
  }
  return {
    createdAt: fallbackIso,
    label: folderName,
  };
}

async function withProjectMutationLock<T>(
  activeMutations: Set<string>,
  projectId: string,
  task: () => Promise<T>
): Promise<T> {
  if (activeMutations.has(projectId)) {
    throw new PiScriptError(
      409,
      `Another mutating operation is already in progress for project "${projectId}"`
    );
  }
  activeMutations.add(projectId);
  try {
    return await task();
  } finally {
    activeMutations.delete(projectId);
  }
}

function parseScannerReport<T extends DriftScanReport = DriftScanReport>(
  stdout: string,
  fallbackMode: string
): T {
  const parsed = parseJsonStdout<Partial<Omit<ReconcileReport, 'checkedAt'>>>(
    stdout,
    'project_scanner.py'
  );
  if (
    !Array.isArray(parsed.new_files) ||
    !Array.isArray(parsed.modified_files) ||
    !Array.isArray(parsed.stale_records)
  ) {
    throw new PiScriptError(500, 'project_scanner.py returned an unexpected JSON schema');
  }

  const report: ReconcileReport = {
    project: typeof parsed.project === 'string' ? parsed.project : '',
    mode: typeof parsed.mode === 'string' ? parsed.mode : fallbackMode,
    new_files: parsed.new_files,
    modified_files: parsed.modified_files,
    stale_records: parsed.stale_records,
    unchanged_files: typeof parsed.unchanged_files === 'number' ? parsed.unchanged_files : 0,
    committed: Boolean(parsed.committed),
    ...(parsed.updated_registries !== undefined
      ? { updated_registries: parsed.updated_registries }
      : {}),
    ...(parsed.committed_files !== undefined ? { committed_files: parsed.committed_files } : {}),
    ...(parsed.summary !== undefined ? { summary: parsed.summary } : {}),
    ...(parsed.broken_imports !== undefined ? { broken_imports: parsed.broken_imports } : {}),
    ...(parsed.circular_dependencies !== undefined
      ? { circular_dependencies: parsed.circular_dependencies }
      : {}),
    ...(parsed.missing_headers !== undefined ? { missing_headers: parsed.missing_headers } : {}),
    ...(parsed.malformed_headers !== undefined
      ? { malformed_headers: parsed.malformed_headers }
      : {}),
    ...(parsed.css_analysis !== undefined ? { css_analysis: parsed.css_analysis } : {}),
    ...(parsed.reclassification_candidates !== undefined
      ? { reclassification_candidates: parsed.reclassification_candidates }
      : {}),
    ...(parsed.reconciliation !== undefined ? { reconciliation: parsed.reconciliation } : {}),
    checkedAt: new Date().toISOString(),
  };

  return report as T;
}

/**
 * Runs read-only drift detection via project_scanner.py --incremental --dry-run --json.
 */
export async function runDriftScan(
  piRoot: string,
  projectId: string,
  config: PiScriptConfig = {}
): Promise<DriftScanReport> {
  const stdout = await executePiScript(
    piRoot,
    'project_scanner.py',
    [projectId, '--root', piRoot, '--incremental', '--dry-run', '--json'],
    DRIFT_TIMEOUT_MS,
    config
  );
  const report = parseScannerReport(stdout, 'DRY_RUN');
  return {
    ...report,
    project: report.project || projectId,
  };
}

/**
 * Runs mutating incremental scan via project_scanner.py --incremental --json under per-project lock.
 */
export async function runIncrementalScan(
  piRoot: string,
  projectId: string,
  activeMutations: Set<string>,
  config: PiScriptConfig = {}
): Promise<DriftScanReport> {
  return withProjectMutationLock(activeMutations, projectId, async () => {
    const stdout = await executePiScript(
      piRoot,
      'project_scanner.py',
      [projectId, '--root', piRoot, '--incremental', '--json'],
      SCAN_TIMEOUT_MS,
      config
    );
    const report = parseScannerReport(stdout, 'INCREMENTAL');
    return {
      ...report,
      project: report.project || projectId,
    };
  });
}

/**
 * Lists backup snapshots in backups/<projectId>/ newest-first with 6-file completeness checks.
 */
export async function listProjectBackups(
  piRoot: string,
  projectId: string
): Promise<BackupSnapshotSummary[]> {
  const safeProjectId = validateProjectIdArg(projectId);
  const projBackupsDir = path.join(path.resolve(piRoot), 'backups', safeProjectId);

  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(projBackupsDir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const summaries: BackupSnapshotSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      validateBackupId(entry.name);
    } catch {
      continue;
    }

    const snapDir = path.join(projBackupsDir, entry.name);
    const dirStat = await fs.stat(snapDir).catch(() => null);
    if (!dirStat || !dirStat.isDirectory()) continue;

    const filesPresent: string[] = [];
    await Promise.all(
      CANONICAL_REGISTRY_FILES.map(async (filename) => {
        const stat = await fs.stat(path.join(snapDir, filename)).catch(() => null);
        if (stat?.isFile()) {
          filesPresent.push(filename);
        }
      })
    );

    const orderedFiles = CANONICAL_REGISTRY_FILES.filter((name) => filesPresent.includes(name));
    const { createdAt, label } = parseBackupFolderMeta(entry.name, dirStat.mtime.toISOString());

    summaries.push({
      id: entry.name,
      createdAt,
      label,
      filesPresent: orderedFiles,
      isComplete: orderedFiles.length === CANONICAL_REGISTRY_FILES.length,
    });
  }

  summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  return summaries;
}

/**
 * Creates a named backup snapshot via transaction_manager.py under per-project lock.
 */
export async function createProjectBackup(
  piRoot: string,
  projectId: string,
  label: string | undefined,
  activeMutations: Set<string>,
  config: PiScriptConfig = {}
): Promise<BackupCreateResult> {
  const safeProjectId = validateProjectIdArg(projectId);
  const safeLabel = sanitizeBackupLabel(label);

  return withProjectMutationLock(activeMutations, safeProjectId, async () => {
    const stdout = await executePiScript(
      piRoot,
      'transaction_manager.py',
      ['--root', piRoot, 'backup', safeProjectId, '--label', safeLabel],
      BACKUP_TIMEOUT_MS,
      config
    );

    const trimmed = stdout.trim();
    if (!trimmed) {
      throw new PiScriptError(500, 'transaction_manager.py returned empty stdout on backup');
    }

    if (trimmed.startsWith('{')) {
      const parsed = parseJsonStdout<Partial<BackupCreateResult> & { backup_id?: string }>(
        trimmed,
        'transaction_manager.py'
      );
      const rawId = parsed.backupId ?? parsed.backup_id ?? '';
      const backupId = validateBackupId(rawId);
      const fallbackNow = new Date().toISOString();
      return {
        project: typeof parsed.project === 'string' && parsed.project ? parsed.project : safeProjectId,
        backupId,
        status: typeof parsed.status === 'string' && parsed.status ? parsed.status : 'CREATED',
        createdAt:
          typeof parsed.createdAt === 'string' && parsed.createdAt
            ? parsed.createdAt
            : parseBackupFolderMeta(backupId, fallbackNow).createdAt,
      };
    }

    const kv = parseKeyValueStdout(trimmed);
    const backupId = validateBackupId(kv.BACKUP_ID ?? '');
    const fallbackNow = new Date().toISOString();
    return {
      project: kv.PROJECT || safeProjectId,
      backupId,
      status: kv.STATUS || 'CREATED',
      createdAt: parseBackupFolderMeta(backupId, fallbackNow).createdAt,
    };
  });
}

/**
 * Atomically restores a project from a validated backup snapshot via transaction_manager.py.
 */
export async function runProjectRollback(
  piRoot: string,
  projectId: string,
  backupId: string,
  activeMutations: Set<string>,
  config: PiScriptConfig = {}
): Promise<RollbackResult> {
  const safeProjectId = validateProjectIdArg(projectId);
  const safeBackupId = validateBackupId(backupId);

  return withProjectMutationLock(activeMutations, safeProjectId, async () => {
    const stdout = await executePiScript(
      piRoot,
      'transaction_manager.py',
      ['--root', piRoot, 'rollback', safeProjectId, '--backup-id', safeBackupId],
      ROLLBACK_TIMEOUT_MS,
      config
    );

    const trimmed = stdout.trim();
    if (!trimmed) {
      throw new PiScriptError(500, 'transaction_manager.py returned empty stdout on rollback');
    }

    if (trimmed.startsWith('{')) {
      const parsed = parseJsonStdout<
        Partial<RollbackResult> & { backup_id?: string; restored_files?: unknown }
      >(trimmed, 'transaction_manager.py');
      const rawId = parsed.backupId ?? parsed.backup_id ?? safeBackupId;
      const chosenId = validateBackupId(rawId);
      const rawRestored = parsed.restoredFiles ?? parsed.restored_files;
      const restoredFiles = Array.isArray(rawRestored)
        ? rawRestored.filter((item): item is string => typeof item === 'string')
        : [];
      return {
        project: typeof parsed.project === 'string' && parsed.project ? parsed.project : safeProjectId,
        backupId: chosenId,
        restoredFiles,
        committed: Boolean(parsed.committed),
        rolledBackAt:
          typeof parsed.rolledBackAt === 'string' && parsed.rolledBackAt
            ? parsed.rolledBackAt
            : new Date().toISOString(),
      };
    }

    const kv = parseKeyValueStdout(trimmed);
    const chosenId = validateBackupId(kv.BACKUP_ID || safeBackupId);
    const committed = (kv.TRANSACTION || '').toUpperCase() === 'COMMITTED';
    const rawCountOrList = kv.RESTORED_FILES ?? '';
    let restoredFiles: string[] = [];
    if (/^\d+$/.test(rawCountOrList)) {
      const count = Math.min(Number(rawCountOrList), CANONICAL_REGISTRY_FILES.length);
      restoredFiles = CANONICAL_REGISTRY_FILES.slice(0, count);
    } else if (rawCountOrList) {
      restoredFiles = rawCountOrList
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (committed) {
      restoredFiles = [...CANONICAL_REGISTRY_FILES];
    }

    return {
      project: kv.PROJECT || safeProjectId,
      backupId: chosenId,
      restoredFiles,
      committed,
      rolledBackAt: new Date().toISOString(),
    };
  });
}

/**
 * Runs read-only reconciliation preview via project_scanner.py --reconcile --dry-run --json.
 */
export async function runReconcileDryRun(
  piRoot: string,
  projectId: string,
  config: PiScriptConfig = {}
): Promise<ReconcileReport> {
  const safeProjectId = validateProjectIdArg(projectId);
  const stdout = await executePiScript(
    piRoot,
    'project_scanner.py',
    [safeProjectId, '--root', piRoot, '--reconcile', '--dry-run', '--json'],
    RECONCILE_TIMEOUT_MS,
    config
  );
  const report = parseScannerReport<ReconcileReport>(stdout, 'RECONCILE_DRY_RUN');
  return {
    ...report,
    project: report.project || safeProjectId,
  };
}

/**
 * Runs mutating reconciliation via project_scanner.py --reconcile --apply --json under per-project lock.
 */
export async function runReconcileApply(
  piRoot: string,
  projectId: string,
  pruneMissing: boolean,
  activeMutations: Set<string>,
  config: PiScriptConfig = {}
): Promise<ReconcileReport> {
  const safeProjectId = validateProjectIdArg(projectId);
  return withProjectMutationLock(activeMutations, safeProjectId, async () => {
    const args = [safeProjectId, '--root', piRoot, '--reconcile', '--apply'];
    if (pruneMissing) {
      args.push('--prune-missing');
    }
    args.push('--json');

    const stdout = await executePiScript(
      piRoot,
      'project_scanner.py',
      args,
      RECONCILE_TIMEOUT_MS,
      config
    );
    const report = parseScannerReport<ReconcileReport>(stdout, 'RECONCILE_APPLY');
    return {
      ...report,
      project: report.project || safeProjectId,
    };
  });
}

/**
 * Reads backups/operations.log JSONL entries newest-first, ignoring empty or corrupt lines.
 */
export async function readOperationsLog(
  piRoot: string,
  options: { projectId?: string; limit?: number } = {}
): Promise<OperationLogEntry[]> {
  const logPath = path.join(path.resolve(piRoot), 'backups', 'operations.log');
  let rawContent: string;
  try {
    rawContent = await fs.readFile(logPath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const entries: OperationLogEntry[] = [];
  for (const rawLine of rawContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      continue;
    }

    const candidate = parsed as Partial<OperationLogEntry>;
    if (
      typeof candidate.timestamp !== 'string' ||
      typeof candidate.project !== 'string' ||
      typeof candidate.operation !== 'string'
    ) {
      continue;
    }

    if (options.projectId && candidate.project !== options.projectId) {
      continue;
    }

    entries.push({
      timestamp: candidate.timestamp,
      project: candidate.project,
      operation: candidate.operation,
      status: typeof candidate.status === 'string' ? candidate.status : 'UNKNOWN',
      modified_files: Array.isArray(candidate.modified_files)
        ? candidate.modified_files.filter((file): file is string => typeof file === 'string')
        : [],
      details: typeof candidate.details === 'string' ? candidate.details : '',
    });
  }

  entries.reverse();
  const rawLimit = options.limit ?? 50;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(200, Math.max(1, Math.floor(rawLimit)))
    : 50;

  return entries.slice(0, limit);
}
