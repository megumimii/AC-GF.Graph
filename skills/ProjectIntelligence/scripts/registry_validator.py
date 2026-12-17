#!/usr/bin/env python3
"""Registry Validator for Project Intelligence.

Strictly read-only consistency validator for project registries.
Detects:
- Missing source files
- Invalid references
- Broken relationships (wrong target category, self-references)
- Duplicate identifiers (raw JSON duplicate keys, mismatched keys, cross-registry collisions)
- Unregistered files
- Outdated paths (non-relative paths, missing entry points, stale file hashes)
- Inconsistent bidirectional relationships
- Missing dependencies (registered files imported in source code but absent from registry links)
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import dependency_analyzer as da  # noqa: E402
import transaction_manager as tm  # noqa: E402

CODE_EXTENSIONS: Set[str] = {
    ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs",
    ".vue", ".svelte", ".astro",
    ".py",
    ".html", ".htm",
}
STYLE_EXTENSIONS: Set[str] = {".css", ".scss", ".sass", ".less"}
ASSET_EXTENSIONS: Set[str] = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico", ".svg",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".mp3", ".wav", ".ogg", ".flac", ".mp4", ".webm",
}
TRACKED_EXTENSIONS: Set[str] = CODE_EXTENSIONS | STYLE_EXTENSIONS | ASSET_EXTENSIONS

IMPORT_PATTERNS: Tuple[re.Pattern[str], ...] = (
    re.compile(r"""(?:import|export)\s+(?:[^;()'"]*?\s+from\s+)?['"]([^'"]+)['"]"""),
    re.compile(r"""require\(\s*['"]([^'"]+)['"]\s*\)"""),
    re.compile(r"""import\(\s*['"]([^'"]+)['"]\s*\)"""),
    re.compile(r"""@import\s+(?:url\()?\s*['"]([^'"]+)['"]"""),
    re.compile(r"""(?:href|src)=['"]([^'"]+)['"]"""),
)
PY_FROM_IMPORT_RE = re.compile(r"^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+", re.MULTILINE)


def _issue(
    severity: str,
    code: str,
    category: str,
    record_id: str,
    message: str,
) -> Dict[str, Any]:
    return {
        "severity": severity,  # "ERROR" | "WARNING"
        "code": code,
        "category": category,
        "record_id": record_id,
        "message": message,
    }


def _detect_raw_json_duplicate_keys(file_path: Path, category: str) -> List[Dict[str, Any]]:
    """Parse raw JSON with object_pairs_hook to catch duplicate keys before dict collapse."""
    issues: List[Dict[str, Any]] = []

    def hook(pairs: List[Tuple[str, Any]]) -> Dict[str, Any]:
        seen: Set[str] = set()
        out: Dict[str, Any] = {}
        for k, v in pairs:
            if k in seen:
                issues.append(
                    _issue(
                        "ERROR",
                        "DUPLICATE_IDENTIFIER",
                        category,
                        k,
                        f"Duplicate JSON key '{k}' in {file_path.name}.",
                    )
                )
            seen.add(k)
            out[k] = v
        return out

    try:
        raw = file_path.read_text(encoding="utf-8")
        json.loads(raw, object_pairs_hook=hook)
    except Exception as exc:
        issues.append(
            _issue("ERROR", "CORRUPTED_JSON", category, "-", f"Failed to parse {file_path.name}: {exc}")
        )
    return issues


LOCAL_PROBE_EXTS: Tuple[str, ...] = (
    "", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts",
    ".vue", ".svelte", ".astro", ".py", ".css", ".scss", ".sass", ".less", ".json",
)


def _local_specifier_candidates(importer_rel: str, specifier: str) -> List[str]:
    """Generate normalized project-relative candidate paths for a local/alias specifier."""
    spec = specifier.strip().split("?", 1)[0].split("#", 1)[0]
    if not spec or spec.startswith(("http://", "https://", "data:", "mailto:")):
        return []

    importer_parent = Path(importer_rel).parent
    candidates_base: List[str] = []

    if spec.startswith("."):
        joined = os.path.normpath(str(importer_parent / spec)).replace("\\", "/")
        candidates_base.append(tm.normalize_rel_path(joined))
    elif spec.startswith("@/") or spec.startswith("~/"):
        tail = spec[2:]
        candidates_base.append(tm.normalize_rel_path(f"src/{tail}"))
        candidates_base.append(tm.normalize_rel_path(tail))
    elif spec.startswith("/"):
        tail = spec.lstrip("/")
        candidates_base.append(tm.normalize_rel_path(tail))
        candidates_base.append(tm.normalize_rel_path(f"public/{tail}"))
    else:
        return []

    candidates: List[str] = []
    for base in candidates_base:
        if not base or base.startswith(".."):
            continue
        for ext in LOCAL_PROBE_EXTS:
            candidates.append(f"{base}{ext}")
        for ext in LOCAL_PROBE_EXTS[1:]:
            candidates.append(f"{base}/index{ext}")
    return candidates


def _resolve_local_specifier(
    project_root: Path,
    importer_rel: str,
    specifier: str,
    known_paths: Set[str],
) -> Optional[str]:
    """Resolve a relative or alias import specifier to a known project-relative file path."""
    for cand in _local_specifier_candidates(importer_rel, specifier):
        if cand in known_paths:
            return cand
    return None


def resolve_local_specifier_on_disk(
    project_root: Path,
    importer_rel: str,
    specifier: str,
) -> Optional[str]:
    """Resolve a local/alias import specifier directly against files existing on disk."""
    root_str = str(project_root)
    for cand in _local_specifier_candidates(importer_rel, specifier):
        phys = tm.resolve_physical_path(root_str, cand)
        if phys is not None and phys.is_file():
            return cand
    return None


def validate_registries_in_memory(
    registries: Dict[str, Dict[str, Any]],
    check_disk: bool = True,
    strict_missing_files: bool = True,
    check_unregistered: bool = False,
    check_source_imports: bool = False,
    check_cycles: bool = True,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Validate loaded registries in memory without mutating them.

    Returns (errors, warnings).
    """
    errors: List[Dict[str, Any]] = []
    warnings: List[Dict[str, Any]] = []

    proj_info = registries.get("project_info")
    if not isinstance(proj_info, dict) or not proj_info.get("id"):
        errors.append(
            _issue("ERROR", "INVALID_PROJECT_INFO", "project_info", "-", "Missing valid project_info object.")
        )
        return errors, warnings

    project_root_str = str(proj_info.get("root_path") or "")
    project_root = Path(project_root_str) if project_root_str else None
    root_exists = bool(project_root and project_root.is_dir())

    if check_disk and project_root_str and not root_exists:
        warnings.append(
            _issue(
                "WARNING",
                "MISSING_PROJECT_ROOT",
                "project_info",
                proj_info["id"],
                f"Project root_path does not exist on disk: {project_root_str}",
            )
        )

    # Check entry points in project_info
    if check_disk and root_exists:
        for ep in proj_info.get("entry_points") or []:
            phys_ep = tm.resolve_physical_path(project_root_str, ep)
            if phys_ep is None:
                errors.append(
                    _issue("ERROR", "OUTDATED_PATH", "project_info", "entry_points", f"Non-relative or unsafe entry point '{ep}'.")
                )
            elif not phys_ep.is_file():
                warnings.append(
                    _issue("WARNING", "OUTDATED_PATH", "project_info", "entry_points", f"Entry point file missing: '{ep}'.")
                )

    # 1. Duplicate Identifiers & Schema Key Integrity
    seen_ids: Dict[str, str] = {}
    for cat in tm.COLLECTION_CATEGORIES:
        cat_obj = registries.get(cat)
        if not isinstance(cat_obj, dict) or not isinstance(cat_obj.get("records"), dict):
            errors.append(
                _issue("ERROR", "INVALID_SCHEMA", cat, "-", f"Registry '{cat}' lacks a 'records' object.")
            )
            continue
        for key_id, rec in cat_obj["records"].items():
            if not isinstance(rec, dict):
                errors.append(_issue("ERROR", "INVALID_SCHEMA", cat, key_id, "Record must be an object."))
                continue
            inner_id = rec.get("id")
            if inner_id != key_id:
                errors.append(
                    _issue(
                        "ERROR",
                        "DUPLICATE_IDENTIFIER",
                        cat,
                        key_id,
                        f"Record key '{key_id}' does not match inner id '{inner_id}'.",
                    )
                )
            if key_id in seen_ids:
                errors.append(
                    _issue(
                        "ERROR",
                        "DUPLICATE_IDENTIFIER",
                        cat,
                        key_id,
                        f"Identifier '{key_id}' is duplicated across '{seen_ids[key_id]}' and '{cat}'.",
                    )
                )
            else:
                seen_ids[key_id] = cat

    # 2. File Path Validity, Missing Source Files, and Outdated Paths
    registered_paths: Dict[str, List[Tuple[str, str]]] = {}
    for cat in tm.COLLECTION_CATEGORIES:
        records = registries.get(cat, {}).get("records", {})
        for rec_id, rec in records.items():
            if not isinstance(rec, dict):
                continue
            file_status = rec.get("file_status", "")
            paths_to_check: List[Tuple[str, Optional[str]]] = []
            if cat == "functionalities":
                f_hashes = rec.get("file_hashes") if isinstance(rec.get("file_hashes"), dict) else {}
                for rf in rec.get("relevant_files") or []:
                    paths_to_check.append((rf, f_hashes.get(rf)))
            else:
                floc = rec.get("file_location", "")
                if floc:
                    paths_to_check.append((floc, rec.get("file_hash")))
                elif file_status != "missing":
                    warnings.append(
                        _issue("WARNING", "MISSING_SOURCE_FILE", cat, rec_id, "Record has empty file_location.")
                    )

            for rel_path, stored_hash in paths_to_check:
                norm = tm.normalize_rel_path(rel_path)
                if norm != rel_path or norm.startswith("/") or ".." in norm.split("/") or re.match(r"^[A-Za-z]:/", norm):
                    errors.append(
                        _issue(
                            "ERROR",
                            "OUTDATED_PATH",
                            cat,
                            rec_id,
                            f"Path '{rel_path}' must be a clean project-relative forward-slash path.",
                        )
                    )
                    continue

                registered_paths.setdefault(norm, []).append((cat, rec_id))

                if check_disk and root_exists:
                    phys = tm.resolve_physical_path(project_root_str, norm)
                    if phys is None or not phys.is_file():
                        if file_status == "missing" or not strict_missing_files:
                            warnings.append(
                                _issue(
                                    "WARNING",
                                    "MISSING_SOURCE_FILE",
                                    cat,
                                    rec_id,
                                    f"Source file '{norm}' does not exist on disk (marked '{file_status or 'unverified'}').",
                                )
                            )
                        else:
                            errors.append(
                                _issue(
                                    "ERROR",
                                    "MISSING_SOURCE_FILE",
                                    cat,
                                    rec_id,
                                    f"Source file '{norm}' is missing on disk and not explicitly marked as missing.",
                                )
                            )
                    elif stored_hash:
                        live_hash = tm.compute_file_hash(phys)
                        if live_hash != stored_hash:
                            warnings.append(
                                _issue(
                                    "WARNING",
                                    "OUTDATED_PATH",
                                    cat,
                                    rec_id,
                                    f"Source file '{norm}' changed on disk since last registry sync (hash mismatch).",
                                )
                            )

    # 3. Referential Integrity: Invalid References & Broken Relationships
    for cat in tm.COLLECTION_CATEGORIES:
        rel_fields = tm.CATEGORY_RELATION_FIELDS.get(cat, {})
        records = registries.get(cat, {}).get("records", {})
        for rec_id, rec in records.items():
            if not isinstance(rec, dict):
                continue
            for field_name, expected_cat in rel_fields.items():
                val_list = rec.get(field_name)
                if val_list is None:
                    continue
                if not isinstance(val_list, list):
                    errors.append(
                        _issue(
                            "ERROR",
                            "BROKEN_RELATIONSHIP",
                            cat,
                            rec_id,
                            f"Field '{field_name}' must be a list.",
                        )
                    )
                    continue
                for target_id in val_list:
                    if not isinstance(target_id, str) or not target_id.strip():
                        errors.append(
                            _issue(
                                "ERROR",
                                "MISSING_DEPENDENCY",
                                cat,
                                rec_id,
                                f"Empty reference inside '{field_name}'.",
                            )
                        )
                        continue
                    if target_id.startswith("ext:"):
                        if expected_cat != "*":
                            errors.append(
                                _issue(
                                    "ERROR",
                                    "BROKEN_RELATIONSHIP",
                                    cat,
                                    rec_id,
                                    f"External dependency '{target_id}' is not valid in typed field '{field_name}'.",
                                )
                            )
                        continue
                    if target_id == rec_id:
                        errors.append(
                            _issue(
                                "ERROR",
                                "BROKEN_RELATIONSHIP",
                                cat,
                                rec_id,
                                f"Self-reference on '{rec_id}' in field '{field_name}'.",
                            )
                        )
                        continue

                    actual_cat = seen_ids.get(target_id)
                    if actual_cat is None:
                        code = "MISSING_DEPENDENCY" if field_name == "dependencies" else "INVALID_REFERENCE"
                        errors.append(
                            _issue(
                                "ERROR",
                                code,
                                cat,
                                rec_id,
                                f"Field '{field_name}' references non-existent record '{target_id}'.",
                            )
                        )
                    elif expected_cat != "*" and actual_cat != expected_cat:
                        errors.append(
                            _issue(
                                "ERROR",
                                "BROKEN_RELATIONSHIP",
                                cat,
                                rec_id,
                                f"Field '{field_name}' expects category '{expected_cat}', "
                                f"but '{target_id}' belongs to '{actual_cat}'.",
                            )
                        )

    # 4. Bidirectional Relationship Consistency
    for src_cat, src_field, tgt_cat, tgt_field in tm.BIDIRECTIONAL_PAIRS:
        src_records = registries.get(src_cat, {}).get("records", {})
        tgt_records = registries.get(tgt_cat, {}).get("records", {})
        for s_id, s_rec in src_records.items():
            for t_id in s_rec.get(src_field) or []:
                t_rec = tgt_records.get(t_id)
                if isinstance(t_rec, dict) and s_id not in (t_rec.get(tgt_field) or []):
                    errors.append(
                        _issue(
                            "ERROR",
                            "BIDIRECTIONAL_MISMATCH",
                            src_cat,
                            s_id,
                            f"'{s_id}.{src_field}' includes '{t_id}', "
                            f"but '{t_id}.{tgt_field}' is missing '{s_id}'.",
                        )
                    )
        for t_id, t_rec in tgt_records.items():
            for s_id in t_rec.get(tgt_field) or []:
                s_rec = src_records.get(s_id)
                if isinstance(s_rec, dict) and t_id not in (s_rec.get(src_field) or []):
                    errors.append(
                        _issue(
                            "ERROR",
                            "BIDIRECTIONAL_MISMATCH",
                            tgt_cat,
                            t_id,
                            f"'{t_id}.{tgt_field}' includes '{s_id}', "
                            f"but '{s_id}.{src_field}' is missing '{t_id}'.",
                        )
                    )

    # Symmetric stylesheets.related_stylesheets
    style_records = registries.get("stylesheets", {}).get("records", {})
    for s_id, s_rec in style_records.items():
        for peer_id in s_rec.get("related_stylesheets") or []:
            peer_rec = style_records.get(peer_id)
            if isinstance(peer_rec, dict) and s_id not in (peer_rec.get("related_stylesheets") or []):
                errors.append(
                    _issue(
                        "ERROR",
                        "BIDIRECTIONAL_MISMATCH",
                        "stylesheets",
                        s_id,
                        f"'{s_id}.related_stylesheets' includes '{peer_id}', "
                        f"but '{peer_id}.related_stylesheets' is missing '{s_id}'.",
                    )
                )

    # Component child/dependencies <-> components_depending_on_it
    comp_records = registries.get("components", {}).get("records", {})
    for c_id, c_rec in comp_records.items():
        outgoing_comp_refs = {
            ref
            for ref in (list(c_rec.get("child_components") or []) + list(c_rec.get("dependencies") or []))
            if seen_ids.get(ref) == "components" and ref != c_id
        }
        for target_cid in outgoing_comp_refs:
            t_rec = comp_records.get(target_cid)
            if isinstance(t_rec, dict) and c_id not in (t_rec.get("components_depending_on_it") or []):
                errors.append(
                    _issue(
                        "ERROR",
                        "BIDIRECTIONAL_MISMATCH",
                        "components",
                        c_id,
                        f"Component '{c_id}' depends on '{target_cid}', "
                        f"but '{target_cid}.components_depending_on_it' lacks '{c_id}'.",
                    )
                )
        for dependent_cid in c_rec.get("components_depending_on_it") or []:
            d_rec = comp_records.get(dependent_cid)
            if isinstance(d_rec, dict):
                d_outgoing = set(d_rec.get("child_components") or []) | set(d_rec.get("dependencies") or [])
                if c_id not in d_outgoing:
                    errors.append(
                        _issue(
                            "ERROR",
                            "BIDIRECTIONAL_MISMATCH",
                            "components",
                            c_id,
                            f"'{c_id}.components_depending_on_it' lists '{dependent_cid}', "
                            f"but '{dependent_cid}' does not list '{c_id}' in child_components or dependencies.",
                        )
                    )

    # Functionalities dependencies <-> functionalities_depending_on_it
    func_records = registries.get("functionalities", {}).get("records", {})
    for f_id, f_rec in func_records.items():
        outgoing_func_refs = {
            ref
            for ref in (f_rec.get("dependencies") or [])
            if seen_ids.get(ref) == "functionalities" and ref != f_id
        }
        for target_fid in outgoing_func_refs:
            tf_rec = func_records.get(target_fid)
            if isinstance(tf_rec, dict) and f_id not in (tf_rec.get("functionalities_depending_on_it") or []):
                errors.append(
                    _issue(
                        "ERROR",
                        "BIDIRECTIONAL_MISMATCH",
                        "functionalities",
                        f_id,
                        f"Functionality '{f_id}' depends on '{target_fid}', "
                        f"but '{target_fid}.functionalities_depending_on_it' lacks '{f_id}'.",
                    )
                )
        for caller_fid in f_rec.get("functionalities_depending_on_it") or []:
            cf_rec = func_records.get(caller_fid)
            if isinstance(cf_rec, dict) and f_id not in (cf_rec.get("dependencies") or []):
                errors.append(
                    _issue(
                        "ERROR",
                        "BIDIRECTIONAL_MISMATCH",
                        "functionalities",
                        f_id,
                        f"'{f_id}.functionalities_depending_on_it' lists '{caller_fid}', "
                        f"but '{caller_fid}.dependencies' lacks '{f_id}'.",
                    )
                )

    # 5. Optional Disk Checks: Unregistered Files & Missing Source Import Dependencies
    if check_disk and root_exists and project_root is not None:
        known_paths_set = set(registered_paths.keys())
        entry_points_set = {tm.normalize_rel_path(ep) for ep in (proj_info.get("entry_points") or [])}

        if check_unregistered:
            scanner_cfg = proj_info.get("scanner_config") or tm.DEFAULT_SCANNER_CONFIG
            exclude_dirs = set(scanner_cfg.get("exclude_dirs") or tm.DEFAULT_SCANNER_CONFIG["exclude_dirs"])
            for cur_root, dirs, files in os.walk(str(project_root)):
                dirs[:] = [d for d in dirs if d not in exclude_dirs and not d.startswith(".")]
                for fname in files:
                    ext = Path(fname).suffix.lower()
                    if ext not in TRACKED_EXTENSIONS:
                        continue
                    full_p = Path(cur_root) / fname
                    rel_p = tm.normalize_rel_path(str(full_p.relative_to(project_root)))
                    if rel_p not in known_paths_set and rel_p not in entry_points_set:
                        warnings.append(
                            _issue(
                                "WARNING",
                                "UNREGISTERED_FILE",
                                "filesystem",
                                rel_p,
                                f"Tracked project file '{rel_p}' is not registered.",
                            )
                        )

        if check_source_imports and known_paths_set:
            idx = tm.ReferenceIndex(registries)
            for rel_p, owners in registered_paths.items():
                ext = Path(rel_p).suffix.lower()
                if ext not in (CODE_EXTENSIONS | STYLE_EXTENSIONS):
                    continue
                phys_p = tm.resolve_physical_path(project_root_str, rel_p)
                if not phys_p or not phys_p.is_file() or phys_p.stat().st_size > 524288:
                    continue
                try:
                    text = phys_p.read_text(encoding="utf-8", errors="ignore")
                except OSError:
                    continue

                specifiers: Set[str] = set()
                for pat in IMPORT_PATTERNS:
                    for m in pat.finditer(text):
                        specifiers.add(m.group(1))
                if ext == ".py":
                    for m in PY_FROM_IMPORT_RE.finditer(text):
                        mod = m.group(1)
                        if not mod.startswith("."):
                            cand_py = mod.replace(".", "/") + ".py"
                            if cand_py in known_paths_set:
                                specifiers.add("/" + cand_py)

                for spec in sorted(specifiers):
                    resolved_target_path = _resolve_local_specifier(
                        project_root, rel_p, spec, known_paths_set
                    )
                    if not resolved_target_path:
                        if spec.startswith(("./", "../", "@/", "~/")):
                            if not resolve_local_specifier_on_disk(project_root, rel_p, spec):
                                for src_cat, src_id in owners:
                                    warnings.append(
                                        _issue(
                                            "WARNING",
                                            "BROKEN_IMPORT",
                                            src_cat,
                                            src_id,
                                            f"Source '{rel_p}' has broken local import '{spec}'.",
                                        )
                                    )
                        continue
                    if resolved_target_path == rel_p:
                        continue
                    target_owners = registered_paths.get(resolved_target_path) or []
                    for src_cat, src_id in owners:
                        declared_targets = {t_id for _, _, t_id in idx.outgoing_refs.get(src_id, [])}
                        for _, tgt_id in target_owners:
                            if tgt_id != src_id and tgt_id not in declared_targets:
                                warnings.append(
                                    _issue(
                                        "WARNING",
                                        "MISSING_DEPENDENCY",
                                        src_cat,
                                        src_id,
                                        f"Source '{rel_p}' imports '{resolved_target_path}' ('{tgt_id}'), "
                                        f"which is missing from '{src_id}' relationships.",
                                    )
                                )

    # 6. Circular dependency detection across registry graph
    if check_cycles and not any(e["code"] == "INVALID_SCHEMA" for e in errors):
        cycles = da.DependencyGraph(registries).find_circular_dependencies()
        for cycle in cycles:
            anchor_id = cycle[0]
            anchor_cat = seen_ids.get(anchor_id, "registry")
            warnings.append(
                _issue(
                    "WARNING",
                    "CIRCULAR_DEPENDENCY",
                    anchor_cat,
                    anchor_id,
                    f"Circular dependency detected: {' -> '.join(cycle)}.",
                )
            )

    return errors, warnings


def validate_project_on_disk(
    project_id: str,
    base_dir: Optional[Path] = None,
    check_unregistered: bool = True,
    check_source_imports: bool = True,
    check_cycles: bool = True,
) -> Dict[str, Any]:
    """Run complete read-only validation against a project's on-disk JSON registries."""
    proj_dir = tm.get_project_dir(project_id, base_dir=base_dir, must_exist=True)
    raw_issues: List[Dict[str, Any]] = []

    for cat, filename in tm.REGISTRY_FILENAMES.items():
        fpath = proj_dir / filename
        if not fpath.is_file():
            raw_issues.append(
                _issue("ERROR", "MISSING_REGISTRY_FILE", cat, "-", f"Missing registry file {filename}.")
            )
        else:
            raw_issues.extend(_detect_raw_json_duplicate_keys(fpath, cat))

    if any(i["code"] in {"MISSING_REGISTRY_FILE", "CORRUPTED_JSON"} for i in raw_issues):
        return {
            "project": project_id,
            "valid": False,
            "errors": raw_issues,
            "warnings": [],
        }

    registries = tm.load_project_registries(project_id, base_dir=base_dir)
    mem_errors, mem_warnings = validate_registries_in_memory(
        registries,
        check_disk=True,
        strict_missing_files=True,
        check_unregistered=check_unregistered,
        check_source_imports=check_source_imports,
        check_cycles=check_cycles,
    )
    all_errors = raw_issues + mem_errors
    return {
        "project": project_id,
        "valid": len(all_errors) == 0,
        "errors": all_errors,
        "warnings": mem_warnings,
    }


def make_transaction_validator(strict_missing_files: bool = True):
    """Return a fast in-memory validator callback suitable for RegistryTransaction."""

    def _validator(registries: Dict[str, Dict[str, Any]]) -> List[Dict[str, Any]]:
        errors, _ = validate_registries_in_memory(
            registries,
            check_disk=True,
            strict_missing_files=strict_missing_files,
            check_unregistered=False,
            check_source_imports=False,
            check_cycles=False,
        )
        return errors

    return _validator


def format_validation_report(report: Dict[str, Any], as_json: bool = False) -> str:
    if as_json:
        return json.dumps(report, indent=2, ensure_ascii=False)

    status = "PASSED" if report["valid"] else "FAILED"
    errors: List[Dict[str, Any]] = report["errors"]
    warnings: List[Dict[str, Any]] = report["warnings"]
    lines = [
        f"PROJECT: {report['project']}",
        f"VALIDATION: {status}",
        f"ERRORS: {len(errors)}",
        f"WARNINGS: {len(warnings)}",
    ]
    for err in errors:
        lines.append(f"- [ERROR:{err['code']}] ({err['category']}:{err['record_id']}) {err['message']}")
    for warn in warnings:
        lines.append(f"- [WARN:{warn['code']}] ({warn['category']}:{warn['record_id']}) {warn['message']}")
    return "\n".join(lines)


def _build_cli() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Project Intelligence Read-Only Registry Validator"
    )
    parser.add_argument("project", help="Registered project identifier")
    parser.add_argument("--root", type=Path, default=None, help="Override ProjectIntelligence root")
    parser.add_argument(
        "--no-unregistered",
        action="store_true",
        help="Skip scanning disk for unregistered source/asset files",
    )
    parser.add_argument(
        "--no-imports",
        action="store_true",
        help="Skip checking source file imports for undeclared dependencies",
    )
    parser.add_argument("--json", action="store_true", help="Output compact JSON report")
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = _build_cli()
    args = parser.parse_args(argv)
    try:
        report = validate_project_on_disk(
            args.project,
            base_dir=args.root,
            check_unregistered=not args.no_unregistered,
            check_source_imports=not args.no_imports,
        )
        print(format_validation_report(report, as_json=args.json))
        return 0 if report["valid"] else 2
    except tm.RegistryError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
