import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  exportRegistryToMarkdown,
  exportRegistryToText,
  parseImportedRegistry,
  type ImportedRegistryResult,
} from '../lib/registryPortability';
import type { CollectionCategory, ProjectRegistryBundle } from '../types/registry';

export interface PortabilityViewProps {
  bundle: ProjectRegistryBundle | null;
  isSnapshotReadOnly: boolean;
  onImportSnapshot: (result: ImportedRegistryResult) => void;
  onExitSnapshot: () => void;
}

type ExportFormat = 'md' | 'txt';

const CATEGORY_ORDER: ReadonlyArray<{ key: CollectionCategory; label: string }> = [
  { key: 'pages', label: 'Pages' },
  { key: 'components', label: 'Components' },
  { key: 'functionalities', label: 'Functionalities' },
  { key: 'stylesheets', label: 'Stylesheets' },
  { key: 'assets', label: 'Assets' },
];

function sanitizeFilenameId(rawId: string | undefined): string {
  const cleaned = (rawId ?? '').trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'project';
}

export function PortabilityView({
  bundle,
  isSnapshotReadOnly,
  onImportSnapshot,
  onExitSnapshot,
}: PortabilityViewProps) {
  const [exportFormat, setExportFormat] = useState<ExportFormat>('md');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'unavailable'>('idle');
  const [importText, setImportText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<ImportedRegistryResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setCopyStatus('idle');
  }, [exportFormat, bundle]);

  const exportedOutput = useMemo(() => {
    if (!bundle) return '';
    return exportFormat === 'md'
      ? exportRegistryToMarkdown(bundle)
      : exportRegistryToText(bundle);
  }, [bundle, exportFormat]);

  function handleDownloadFile() {
    if (!bundle || !exportedOutput) return;
    const filename = `${sanitizeFilenameId(bundle.project_info.id)}-registry.${exportFormat}`;
    const mimeType =
      exportFormat === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([exportedOutput], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopyOutput() {
    if (!exportedOutput) return;
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }

    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setCopyStatus('unavailable');
      copyTimerRef.current = window.setTimeout(() => setCopyStatus('idle'), 2000);
      return;
    }

    try {
      await navigator.clipboard.writeText(exportedOutput);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('unavailable');
    }

    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus('idle');
      copyTimerRef.current = null;
    }, 1600);
  }

  function runParse(rawText: string) {
    try {
      const result = parseImportedRegistry(rawText);
      setParsedResult(result);
      setParseError(null);
    } catch (err) {
      setParsedResult(null);
      setParseError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const content = await file.text();
      setUploadedFileName(file.name);
      setImportText(content);
      runParse(content);
    } catch (err) {
      setParsedResult(null);
      setParseError(
        `Failed to read file "${file.name}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return (
    <div className="ag-subview" aria-label="Registry Markdown and Plain Text Portability">
      <header className="ag-subview-header">
        <div className="ag-subview-title-block">
          <h1 className="ag-heading">Registry Import / Export (.md / .txt)</h1>
          <p className="ag-muted-line">
            Export portable human-readable architecture bundles with lossless v1 metadata, or import
            external documents for read-only graph inspection.
          </p>
        </div>

        {isSnapshotReadOnly ? (
          <button type="button" className="ag-btn" onClick={onExitSnapshot}>
            Exit Imported Snapshot
          </button>
        ) : null}
      </header>

      {isSnapshotReadOnly ? (
        <div className="ag-banner-warn" role="status">
          Inspecting an imported read-only snapshot. Live ProjectIntelligence mutations remain
          disabled until you exit snapshot mode.
        </div>
      ) : null}

      <div className="ag-subview-scroll">
        <div className="ag-portability-grid">
          <section className="ag-portability-pane" aria-label="Export Registry">
            <div className="ag-pane-header">
              <div className="ag-status-header">
                <h2 className="ag-panel-title">Export Registry</h2>
                {bundle ? (
                  <code className="ag-id-chip">{bundle.project_info.id}</code>
                ) : null}
              </div>

              <div className="ag-portability-toolbar">
                <div className="ag-seg-group" role="group" aria-label="Export file format">
                  <button
                    type="button"
                    className="ag-seg-btn"
                    data-active={exportFormat === 'md' ? 'true' : undefined}
                    aria-pressed={exportFormat === 'md'}
                    onClick={() => setExportFormat('md')}
                  >
                    Markdown (.md)
                  </button>
                  <button
                    type="button"
                    className="ag-seg-btn"
                    data-active={exportFormat === 'txt' ? 'true' : undefined}
                    aria-pressed={exportFormat === 'txt'}
                    onClick={() => setExportFormat('txt')}
                  >
                    Plain Text (.txt)
                  </button>
                </div>

                <button
                  type="button"
                  className="ag-btn"
                  onClick={handleCopyOutput}
                  disabled={!bundle || !exportedOutput}
                >
                  {copyStatus === 'copied'
                    ? 'Copied'
                    : copyStatus === 'unavailable'
                      ? 'Copy Unavailable'
                      : 'Copy Output'}
                </button>

                <button
                  type="button"
                  className="ag-btn"
                  onClick={handleDownloadFile}
                  disabled={!bundle || !exportedOutput}
                >
                  Download File
                </button>
              </div>
            </div>

            {!bundle ? (
              <p className="ag-lens-empty-note">
                Select or load a project bundle to preview and export its `.md` / `.txt` snapshot.
              </p>
            ) : (
              <pre className="ag-portability-preview" aria-label="Exported registry preview">
                <code>{exportedOutput}</code>
              </pre>
            )}
          </section>

          <section className="ag-portability-pane" aria-label="Import Snapshot">
            <div className="ag-pane-header">
              <div className="ag-status-header">
                <h2 className="ag-panel-title">Import Read-Only Snapshot</h2>
                {uploadedFileName ? (
                  <span className="ag-inspector-badge">{uploadedFileName}</span>
                ) : null}
              </div>

              <div className="ag-portability-toolbar">
                <label className="ag-btn ag-file-upload-btn">
                  <span>Choose .md / .txt</span>
                  <input
                    type="file"
                    className="ag-file-input"
                    accept=".md,.txt,.json,text/markdown,text/plain"
                    onChange={handleFileChange}
                  />
                </label>

                <button
                  type="button"
                  className="ag-btn"
                  onClick={() => runParse(importText)}
                  disabled={importText.trim().length === 0}
                >
                  Parse Preview
                </button>
              </div>
            </div>

            <textarea
              className="ag-textarea"
              value={importText}
              onChange={(event) => {
                setImportText(event.target.value);
                setParsedResult(null);
                setParseError(null);
              }}
              placeholder="Paste exported .md, .txt, or canonical registry JSON here, or choose a file above…"
              aria-label="Paste registry markdown or plain text content"
              rows={10}
            />

            {parseError ? (
              <div className="ag-banner-error" role="alert">
                {parseError}
              </div>
            ) : null}

            {parsedResult ? (
              <div className="ag-portability-summary" aria-label="Parsed import summary">
                <div className="ag-portability-summary-head">
                  <div className="ag-status-header">
                    <strong>{parsedResult.bundle.project_info.name}</strong>
                    <code className="ag-id-chip">{parsedResult.bundle.project_info.id}</code>
                  </div>

                  <div className="ag-backup-row-badges">
                    <span
                      className="ag-status-badge"
                      data-status={parsedResult.mode === 'exact' ? 'valid' : 'stale'}
                    >
                      {parsedResult.mode === 'exact' ? 'exact v1' : 'parsed'}
                    </span>
                    <span className="ag-inspector-badge">
                      {parsedResult.format.toUpperCase()}
                    </span>
                  </div>
                </div>

                <dl className="ag-portability-counts tabular-nums">
                  {CATEGORY_ORDER.map(({ key, label }) => (
                    <div key={key} className="ag-diff-stat">
                      <dt>{label}</dt>
                      <dd>{Object.keys(parsedResult.bundle[key].records ?? {}).length}</dd>
                    </div>
                  ))}
                </dl>

                {parsedResult.warnings.length > 0 ? (
                  <ul className="ag-portability-warnings" aria-label="Import parser warnings">
                    {parsedResult.warnings.map((warning, idx) => (
                      <li key={`${idx}-${warning}`} className="ag-banner-warn">
                        {warning}
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="ag-actions-row">
                  <button
                    type="button"
                    className="ag-btn ag-btn-primary"
                    onClick={() => onImportSnapshot(parsedResult)}
                  >
                    Inspect in Graph (Read-Only)
                  </button>
                  {isSnapshotReadOnly ? (
                    <button type="button" className="ag-btn" onClick={onExitSnapshot}>
                      Exit Imported Snapshot
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}
