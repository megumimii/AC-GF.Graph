---
phase: 4
plan: 3
wave: 1
depends_on: []
gap_closure: false
files_modified:
  - src/lib/agentContext.ts
  - src/lib/registryPortability.ts
  - src/lib/__tests__/agentContext.test.ts
  - src/lib/__tests__/registryPortability.test.ts
autonomous: true

must_haves:
  truths:
    - "src/lib/agentContext.ts generates compact Level 1-2 Markdown context snippets for a node + direct 1-hop neighbors, valid registry_manager.py batch-get CLI commands (excluding external nodes), and safe vscode://file/ URIs rejecting traversal or missing root_path"
    - "src/lib/registryPortability.ts exports canonical ProjectRegistryBundle objects to clean .md and .txt documents with embedded v1 bundle blocks for lossless round-trip import, plus deterministic fallback parsing for plain human-authored .md/.txt documents"
    - "parseImportedRegistry rejects empty or unrecognized documents with clear errors and returns mode ('exact' | 'parsed') and warnings"
  artifacts:
    - "src/lib/agentContext.ts and src/lib/__tests__/agentContext.test.ts"
    - "src/lib/registryPortability.ts and src/lib/__tests__/registryPortability.test.ts"
  key_links:
    - "agentContext.ts consumes projectNodeInspector() from src/lib/inspectorProjection.ts to avoid duplicating Level 1-3 extraction logic"
    - "registryPortability.ts produces ProjectRegistryBundle values directly consumable by normalizeProjectRegistries()"
---

# Plan 4.3: Agent Context Export, Safe IDE URI Builder & Portable `.md`/`.txt` Registry Serializer/Parser

## Objective
Implement the pure client-side modules powering `REQ-10` (Copy Context for Agent, `batch-get` CLI command builder, and safe Open-in-IDE URI builder) and `REQ-12` (`.md` / `.txt` Project Registry export and read-only import parsing) with comprehensive unit tests.

## Context
- .gsd/phases/4/RESEARCH.md
- src/types/registry.ts
- src/lib/inspectorProjection.ts
- src/lib/normalizeGraph.ts

## Tasks

<task type="auto">
  <name>Implement Agent Context Builder &amp; Safe IDE URI Helpers with Unit Tests</name>
  <files>
    src/lib/agentContext.ts
    src/lib/__tests__/agentContext.test.ts
  </files>
  <action>
    1. Create `src/lib/agentContext.ts`:
       - Reuse `projectNodeInspector(node, graph)` from `src/lib/inspectorProjection.ts` so L1–L3 fields aren't re-parsed.
       - Export `buildBatchGetCommand(node: GraphNode, graph: NormalizedGraph, piRoot?: string | null): string`:
         - Resolves `<PI_SCRIPTS>` path (using `${piRoot}/scripts/registry_manager.py` normalized when `piRoot` is provided, else `~/.gemini/config/skills/ProjectIntelligence/scripts/registry_manager.py`).
         - Collects the selected node (`category:id`, skipping if `category === 'external'`) plus up to 12 direct 1-hop internal neighbor `category:id` tokens (deduplicated).
         - Returns `python "<scriptPath>" batch-get <projectId> all <tokens...> --level 2`. If selected node is `external` with no internal callers/targets or only external targets, falls back cleanly to internal neighbors or `--level 1` search hint.
       - Export `buildCompactContextMarkdown(node: GraphNode, graph: NormalizedGraph, health?: NodeHealthSummary | null): string`:
         - Emits a compact, token-efficient Markdown block with `# <label> (<category>:<id>)`, `Files`, `Status`, `Description`, key interface tokens (props/endpoints/CSS classes/selectors capped concisely), `Direct Incoming` / `Direct Outgoing` lists, and active `Diagnostics` if present.
       - Export `buildIdeFileUri(rootPath: string | null | undefined, relPath: string | null | undefined, scheme: 'vscode' | 'vscode-insiders' | 'cursor' = 'vscode'): string | null`:
         - Rejects blank `rootPath` or `relPath`, URL protocols, Windows drive letters in `relPath`, or any `..` path segment.
         - Normalizes backslashes to forward slashes and strips leading `./` or `/` on `relPath`.
         - Produces `vscode://file/${normalizedRoot}/${normalizedRel}` (ensuring single slash between root and relPath, handling Windows `C:/...` cleanly).

    2. Create `src/lib/__tests__/agentContext.test.ts` testing:
       - `buildBatchGetCommand` on internal component with 1-hop neighbors and on `external` node (never passes `external:` to `registry_manager.py`).
       - `buildCompactContextMarkdown` includes description, props, incoming/outgoing links, and diagnostics.
       - `buildIdeFileUri` converts Windows paths (`C:\Users\dev\app` + `src\App.tsx` → `vscode://file/C:/Users/dev/app/src/App.tsx`), POSIX paths, and returns `null` for empty root, `../secret`, or `C:/escape`.
  </action>
  <verify>
    npx vitest run src/lib/__tests__/agentContext.test.ts
  </verify>
  <done>
    All tests in `agentContext.test.ts` pass, verifying compact context generation, `batch-get` syntax, Windows/POSIX path normalization, and traversal rejection.
  </done>
</task>

<task type="auto">
  <name>Implement Portable `.md`/`.txt` Registry Exporter &amp; Importer with Round-Trip Tests</name>
  <files>
    src/lib/registryPortability.ts
    src/lib/__tests__/registryPortability.test.ts
  </files>
  <action>
    1. Create `src/lib/registryPortability.ts`:
       - Define `ImportedRegistryResult` (`bundle: ProjectRegistryBundle`, `mode: 'exact' | 'parsed'`, `warnings: string[]`, `format: 'md' | 'txt' | 'json'`).
       - Export `exportRegistryToMarkdown(bundle: ProjectRegistryBundle): string`:
         - Formats readable Markdown headings (`# <Project Name> (<id>)`, project metadata bullets, `## Pages`, `## Components`, `## Functionalities`, `## Stylesheets`, `## Assets` with each record's ID, file(s), status, description, interface details, and outgoing relationships).
         - Appends `<!-- AG-CF-GRAPH-BUNDLE:v1\n${JSON.stringify(bundle)}\n-->` at the end (safely escaping `-->` if present inside JSON strings).
       - Export `exportRegistryToText(bundle: ProjectRegistryBundle): string`:
         - Formats clean plain-text sections (`=== PROJECT ===`, `=== PAGES ===`, etc., with `Key: Value` lines per record) and appends `=== AG-CF-GRAPH-BUNDLE:v1 ===\n${JSON.stringify(bundle)}\n=== END AG-CF-GRAPH-BUNDLE ===`.
       - Export `parseImportedRegistry(rawText: string): ImportedRegistryResult`:
         - Rejects blank input with a clear `Error`.
         - Checks for `.md` embedded block or `.txt` embedded block (or raw canonical JSON bundle if pasted directly) → validates `project_info` + 5 collection shapes → returns `mode: 'exact'` with normalized empty collections for any missing optional fields.
         - Fallback deterministic parser (`mode: 'parsed'`) when no embedded block exists: parses `#` / `===` category sections (`Pages`, `Components`, `Functionalities`, `Stylesheets`, `Assets`), record headings (`### ID` / `[ID]`), and `Key: Value` lines (`File`, `Files`, `Status`, `Description`, `Components Used`, `Functionalities Used`, `Stylesheets Used`, `Assets Used`, `Child Components`, `Dependencies`, `External`, `CSS Classes`, `CSS Selectors`, `CSS Variables`, `Type`).
         - Normalizes parsed records into a valid `ProjectRegistryBundle` ready for `normalizeProjectRegistries()`, collecting non-fatal `warnings` (e.g., `"Imported via structured text parser (exact v1 metadata block not present)."`). Throws an `Error` if neither a valid bundle block nor any recognizable sections/records are found.

    2. Create `src/lib/__tests__/registryPortability.test.ts` testing:
       - Lossless `.md` export → `parseImportedRegistry` round-trip (`mode: 'exact'`, deep equality on records & relationships).
       - Lossless `.txt` export → `parseImportedRegistry` round-trip (`mode: 'exact'`).
       - Plain human-written `.md` and `.txt` (stripped of embedded v1 block) parse via `mode: 'parsed'` and pass cleanly through `normalizeProjectRegistries()`.
       - Empty string, corrupted embedded JSON falling back or failing clearly, and completely unrecognized gibberish throw descriptive errors.
  </action>
  <verify>
    npx vitest run src/lib/__tests__/registryPortability.test.ts && npx tsc --noEmit
  </verify>
  <done>
    `agentContext.test.ts` and `registryPortability.test.ts` pass completely, and `npx tsc --noEmit` exits 0.
  </done>
</task>

## Success Criteria
- [ ] `src/lib/agentContext.ts` and `src/lib/registryPortability.ts` compile without errors and share types with `src/types/registry.ts`.
- [ ] Round-trip `.md` and `.txt` export/import + fallback parsing + safe IDE URI validation pass all unit tests.
