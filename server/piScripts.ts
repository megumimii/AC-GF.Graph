import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  DriftScanReport,
  OperationLogEntry,
  ValidationReport,
} from '../src/types/telemetry';

export const ALLOWED_PI_SCRIPTS = new Set(['registry_validator.py', 'project_scanner.py'] as const);
export type AllowedPiScript = 'registry_validator.py' | 'project_scanner.py';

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

function parseScannerReport(stdout: string, fallbackMode: string): DriftScanReport {
  const parsed = parseJsonStdout<Partial<Omit<DriftScanReport, 'checkedAt'>>>(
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

  return {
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
    checkedAt: new Date().toISOString(),
  };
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
  activeScans: Set<string>,
  config: PiScriptConfig = {}
): Promise<DriftScanReport> {
  if (activeScans.has(projectId)) {
    throw new PiScriptError(409, `Incremental scan already in progress for project "${projectId}"`);
  }

  activeScans.add(projectId);
  try {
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
  } finally {
    activeScans.delete(projectId);
  }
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
