#!/usr/bin/env python3
"""Transaction Manager for Project Intelligence.

Provides safe, atomic multi-file JSON registry modifications with:
- Deep-copied in-memory workspaces
- In-memory ReferenceIndex for O(1) relationship lookups
- Automatic bidirectional relationship synchronization
- Pre-commit backups
- Temporary file writes + fsync + os.replace() atomic swaps
- Automatic rollback on write or validation failure
- Structured operation logging
"""

from __future__ import annotations

import argparse
import copy
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

SCHEMA_VERSION = 1

DEFAULT_BASE_DIR = Path(__file__).resolve().parent.parent

COLLECTION_CATEGORIES: Tuple[str, ...] = (
    "pages",
    "components",
    "functionalities",
    "stylesheets",
    "assets",
)

ALL_CATEGORIES: Tuple[str, ...] = ("project_info",) + COLLECTION_CATEGORIES

REGISTRY_FILENAMES: Dict[str, str] = {
    "project_info": "project_info.json",
    "pages": "pages.json",
    "components": "components.json",
    "functionalities": "functionalities.json",
    "stylesheets": "stylesheets.json",
    "assets": "assets.json",
}

PROJECT_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
RECORD_ID_PATTERN = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9._:/-]{0,199}$")
BACKUP_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")

# Explicit cross-registry bidirectional field pairs:
# (source_cat, source_field, target_cat, target_field)
BIDIRECTIONAL_PAIRS: Tuple[Tuple[str, str, str, str], ...] = (
    ("pages", "components_used", "components", "pages_using_it"),
    ("pages", "functionalities_used", "functionalities", "pages_using_it"),
    ("pages", "stylesheets_used", "stylesheets", "pages_affected"),
    ("pages", "assets_used", "assets", "pages_using_it"),
    ("components", "functionalities_used", "functionalities", "components_using_it"),
    ("components", "associated_stylesheets", "stylesheets", "components_affected"),
    ("components", "assets_used", "assets", "components_using_it"),
)

# All relationship list fields on each category:
# field_name -> expected target category ("*" means any registered collection record or "ext:<pkg>")
CATEGORY_RELATION_FIELDS: Dict[str, Dict[str, str]] = {
    "pages": {
        "components_used": "components",
        "functionalities_used": "functionalities",
        "stylesheets_used": "stylesheets",
        "assets_used": "assets",
        "dependencies": "*",
        "pages_depending_on_it": "pages",
    },
    "components": {
        "child_components": "components",
        "components_depending_on_it": "components",
        "pages_using_it": "pages",
        "functionalities_used": "functionalities",
        "associated_stylesheets": "stylesheets",
        "assets_used": "assets",
        "dependencies": "*",
    },
    "functionalities": {
        "dependencies": "*",
        "functionalities_depending_on_it": "functionalities",
        "pages_using_it": "pages",
        "components_using_it": "components",
    },
    "stylesheets": {
        "components_affected": "components",
        "pages_affected": "pages",
        "related_stylesheets": "stylesheets",
    },
    "assets": {
        "components_using_it": "components",
        "pages_using_it": "pages",
    },
}

DEFAULT_SCANNER_CONFIG: Dict[str, Any] = {
    "exclude_dirs": [
        "node_modules",
        ".git",
        "dist",
        "build",
        ".next",
        ".nuxt",
        ".svelte-kit",
        "__pycache__",
        ".venv",
        "venv",
        "env",
        "coverage",
        ".pytest_cache",
        ".mypy_cache",
        "target",
        "vendor",
        ".idea",
        ".vscode",
    ],
    "page_dirs": ["pages", "views", "routes", "screens", "app"],
    "component_dirs": ["components", "ui", "widgets", "shared", "common", "layout"],
    "functionality_dirs": [
        "hooks",
        "services",
        "api",
        "utils",
        "lib",
        "store",
        "state",
        "context",
        "controllers",
        "models",
        "middleware",
        "backend",
        "server",
    ],
    "style_dirs": ["styles", "css", "scss", "theme", "themes"],
    "asset_dirs": ["assets", "public", "static", "images", "img", "icons", "fonts", "media"],
    "type_map": {
        "page": ["pages", "page"],
        "component": ["components", "component"],
        "hook": ["functionalities", "hook"],
        "utility": ["functionalities", "utility"],
        "context": ["functionalities", "context"],
        "service": ["functionalities", "service"],
        "middleware": ["functionalities", "middleware"],
        "route": ["functionalities", "route"],
        "controller": ["functionalities", "controller"],
        "model": ["functionalities", "model"],
        "config": ["functionalities", "config"],
        "style": ["stylesheets", "style"],
        "other": ["functionalities", "other"],
    },
}


class RegistryError(Exception):
    """Base error for Project Intelligence registry operations."""


class TransactionError(RegistryError):
    """Raised when an atomic transaction or rollback fails."""


class ValidationFailedError(RegistryError):
    """Raised when pre-commit registry validation fails."""

    def __init__(self, message: str, errors: Optional[List[Dict[str, Any]]] = None) -> None:
        super().__init__(message)
        self.errors = errors or []


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def utc_timestamp_slug() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def normalize_rel_path(path_str: str) -> str:
    """Normalize a project-internal path to clean forward-slash relative notation."""
    if not isinstance(path_str, str):
        return ""
    cleaned = path_str.strip().replace("\\", "/")
    while cleaned.startswith("./"):
        cleaned = cleaned[2:]
    cleaned = re.sub(r"/+", "/", cleaned)
    return cleaned.rstrip("/") if cleaned != "/" else cleaned


def compute_file_hash(file_path: Path) -> str:
    """Compute compact 16-char SHA-256 hex digest of a physical file."""
    hasher = hashlib.sha256()
    with file_path.open("rb") as fh:
        while True:
            chunk = fh.read(65536)
            if not chunk:
                break
            hasher.update(chunk)
    return hasher.hexdigest()[:16]


def resolve_physical_path(project_root: str, rel_path: str) -> Optional[Path]:
    """Safely resolve a relative path inside project_root, blocking path traversal."""
    if not project_root or not rel_path:
        return None
    norm = normalize_rel_path(rel_path)
    if not norm or norm.startswith("/") or re.match(r"^[A-Za-z]:/", norm):
        return None
    parts = norm.split("/")
    if ".." in parts:
        return None
    root = Path(project_root).resolve()
    candidate = (root / norm).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    return candidate


def validate_project_id(project_id: str) -> str:
    if not project_id or not PROJECT_ID_PATTERN.match(project_id) or project_id in {".", ".."}:
        raise RegistryError(
            f"Invalid project identifier '{project_id}'. Use letters, digits, '.', '_', or '-'."
        )
    return project_id


def validate_record_id(record_id: str) -> str:
    if not record_id or not RECORD_ID_PATTERN.match(record_id):
        raise RegistryError(
            f"Invalid record identifier '{record_id}'. Must be non-empty alphanumeric/underscore/hyphen."
        )
    if record_id.startswith("ext:"):
        raise RegistryError("Record identifiers cannot start with reserved prefix 'ext:'.")
    return record_id


def validate_backup_id(backup_id: str) -> str:
    if (
        not isinstance(backup_id, str)
        or not backup_id
        or not BACKUP_ID_PATTERN.match(backup_id)
        or ".." in backup_id
        or backup_id in {".", ".."}
    ):
        raise TransactionError(
            f"Invalid backup identifier '{backup_id}'. Must match ^[A-Za-z0-9][A-Za-z0-9._-]{{0,127}}$ without '..'."
        )
    return backup_id


def get_projects_root(base_dir: Optional[Path] = None) -> Path:
    root = (base_dir or DEFAULT_BASE_DIR).resolve() / "Project"
    root.mkdir(parents=True, exist_ok=True)
    return root


def get_backups_root(base_dir: Optional[Path] = None) -> Path:
    root = (base_dir or DEFAULT_BASE_DIR).resolve() / "backups"
    root.mkdir(parents=True, exist_ok=True)
    return root


def get_project_dir(project_id: str, base_dir: Optional[Path] = None, must_exist: bool = True) -> Path:
    validate_project_id(project_id)
    projects_root = get_projects_root(base_dir)
    proj_dir = (projects_root / project_id).resolve()
    try:
        proj_dir.relative_to(projects_root)
    except ValueError as exc:
        raise RegistryError(f"Project path escapes Project/ root: {project_id}") from exc
    if must_exist and not (proj_dir / "project_info.json").is_file():
        raise RegistryError(f"Project '{project_id}' is not registered.")
    return proj_dir


def unique_list(items: Any) -> List[str]:
    """Deduplicate string list while preserving deterministic insertion order."""
    if not items:
        return []
    if isinstance(items, str):
        items = [items]
    seen: Set[str] = set()
    result: List[str] = []
    for item in items:
        if item is None:
            continue
        val = str(item).strip()
        if val and val not in seen:
            seen.add(val)
            result.append(val)
    return result


def build_default_project_info(
    project_id: str,
    root_path: str,
    name: Optional[str] = None,
    description: str = "",
    overrides: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    resolved_root = str(Path(root_path).resolve()).replace("\\", "/") if root_path else ""
    info: Dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "id": project_id,
        "name": name or project_id,
        "root_path": resolved_root,
        "description": description,
        "languages": [],
        "frameworks": [],
        "entry_points": [],
        "directory_structure": {},
        "coding_conventions": [],
        "architectural_decisions": [],
        "development_instructions": {},
        "scanner_config": copy.deepcopy(DEFAULT_SCANNER_CONFIG),
        "updated_at": utc_now_iso(),
    }
    if overrides:
        for key, value in overrides.items():
            if key in {"id", "schema_version"}:
                continue
            if key == "root_path" and value:
                info["root_path"] = str(Path(str(value)).resolve()).replace("\\", "/")
            elif key == "entry_points":
                info["entry_points"] = [normalize_rel_path(p) for p in unique_list(value)]
            elif key == "scanner_config" and isinstance(value, dict):
                info["scanner_config"].update(copy.deepcopy(value))
            else:
                info[key] = copy.deepcopy(value)
    return info


def build_empty_collection(category: str) -> Dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "category": category,
        "records": {},
    }


def normalize_record(category: str, record_id: str, payload: Dict[str, Any], project_root: str = "") -> Dict[str, Any]:
    """Normalize a record dictionary to conform strictly to its category schema."""
    validate_record_id(record_id)
    data = copy.deepcopy(payload)
    name = str(data.get("name") or record_id).strip()
    description = str(data.get("description") or "").strip()
    notes = str(data.get("implementation_notes") or "").strip()
    auto_discovered = bool(data.get("auto_discovered", False))
    explicit_status = data.get("file_status")

    if category == "pages":
        file_loc = normalize_rel_path(data.get("file_location", ""))
        rec: Dict[str, Any] = {
            "id": record_id,
            "name": name,
            "file_location": file_loc,
            "description": description,
            "components_used": unique_list(data.get("components_used")),
            "functionalities_used": unique_list(data.get("functionalities_used")),
            "stylesheets_used": unique_list(data.get("stylesheets_used")),
            "assets_used": unique_list(data.get("assets_used")),
            "dependencies": unique_list(data.get("dependencies")),
            "external_dependencies": unique_list(data.get("external_dependencies")),
            "pages_depending_on_it": unique_list(data.get("pages_depending_on_it")),
            "css_classes": unique_list(data.get("css_classes")),
            "implementation_notes": notes,
        }
    elif category == "components":
        file_loc = normalize_rel_path(data.get("file_location", ""))
        props = data.get("props")
        if not isinstance(props, (dict, list)):
            props = {}
        rec = {
            "id": record_id,
            "name": name,
            "file_location": file_loc,
            "description": description,
            "props": props,
            "child_components": unique_list(data.get("child_components")),
            "dependencies": unique_list(data.get("dependencies")),
            "external_dependencies": unique_list(data.get("external_dependencies")),
            "components_depending_on_it": unique_list(data.get("components_depending_on_it")),
            "pages_using_it": unique_list(data.get("pages_using_it")),
            "functionalities_used": unique_list(data.get("functionalities_used")),
            "associated_stylesheets": unique_list(data.get("associated_stylesheets")),
            "css_classes": unique_list(data.get("css_classes")),
            "css_variables": unique_list(data.get("css_variables")),
            "assets_used": unique_list(data.get("assets_used")),
            "implementation_notes": notes,
        }
    elif category == "functionalities":
        rel_files_raw = data.get("relevant_files") or []
        if isinstance(rel_files_raw, str):
            rel_files_raw = [rel_files_raw]
        if not rel_files_raw and data.get("file_location"):
            rel_files_raw = [data["file_location"]]
        rel_files = [normalize_rel_path(p) for p in unique_list(rel_files_raw) if normalize_rel_path(p)]
        rec = {
            "id": record_id,
            "name": name,
            "type": str(data.get("type") or "service").strip(),
            "description": description,
            "relevant_files": rel_files,
            "dependencies": unique_list(data.get("dependencies")),
            "external_dependencies": unique_list(data.get("external_dependencies")),
            "functionalities_depending_on_it": unique_list(data.get("functionalities_depending_on_it")),
            "pages_using_it": unique_list(data.get("pages_using_it")),
            "components_using_it": unique_list(data.get("components_using_it")),
            "api_endpoints": unique_list(data.get("api_endpoints")),
            "database_entities": unique_list(data.get("database_entities")),
            "implementation_notes": notes,
        }
    elif category == "stylesheets":
        file_loc = normalize_rel_path(data.get("file_location", ""))
        rec = {
            "id": record_id,
            "name": name,
            "file_location": file_loc,
            "description": description,
            "components_affected": unique_list(data.get("components_affected")),
            "pages_affected": unique_list(data.get("pages_affected")),
            "css_selectors": unique_list(data.get("css_selectors")),
            "css_variables": unique_list(data.get("css_variables")),
            "potential_overrides": unique_list(data.get("potential_overrides")),
            "related_stylesheets": [
                s for s in unique_list(data.get("related_stylesheets")) if s != record_id
            ],
            "styling_methodology": str(data.get("styling_methodology") or "CSS").strip(),
            "implementation_notes": notes,
        }
    elif category == "assets":
        file_loc = normalize_rel_path(data.get("file_location", ""))
        rec = {
            "id": record_id,
            "name": name,
            "file_location": file_loc,
            "asset_type": str(data.get("asset_type") or "other").strip(),
            "description": description,
            "components_using_it": unique_list(data.get("components_using_it")),
            "pages_using_it": unique_list(data.get("pages_using_it")),
            "implementation_notes": notes,
        }
    else:
        raise RegistryError(f"Unsupported collection category '{category}'.")

    rec["auto_discovered"] = auto_discovered
    refresh_record_file_metadata(category, rec, project_root, explicit_status=explicit_status)
    return rec


def refresh_record_file_metadata(
    category: str,
    rec: Dict[str, Any],
    project_root: str,
    explicit_status: Optional[str] = None,
) -> None:
    """Update file_status and file_hash/file_hashes for a record against disk."""
    if category == "functionalities":
        rel_files = rec.get("relevant_files") or []
        hashes: Dict[str, str] = {}
        all_exist = bool(rel_files)
        for rel in rel_files:
            phys = resolve_physical_path(project_root, rel) if project_root else None
            if phys and phys.is_file():
                hashes[rel] = compute_file_hash(phys)
            else:
                all_exist = False
        rec["file_hashes"] = hashes
        if not rel_files:
            rec["file_status"] = explicit_status or "virtual"
        elif all_exist:
            rec["file_status"] = "valid"
        else:
            rec["file_status"] = "missing" if explicit_status == "missing" else "unverified"
    else:
        rel = rec.get("file_location", "")
        phys = resolve_physical_path(project_root, rel) if (project_root and rel) else None
        if phys and phys.is_file():
            rec["file_hash"] = compute_file_hash(phys)
            rec["file_status"] = "valid"
        else:
            rec["file_hash"] = rec.get("file_hash", "") if not phys else ""
            rec["file_status"] = "missing" if explicit_status == "missing" else "unverified"


class ReferenceIndex:
    """Fast in-memory cross-registry reference and file-path index."""

    def __init__(self, registries: Dict[str, Dict[str, Any]]) -> None:
        self.registries = registries
        self.id_to_category: Dict[str, str] = {}
        self.id_to_record: Dict[str, Dict[str, Any]] = {}
        self.duplicate_ids: List[Tuple[str, str, str]] = []
        self.path_to_records: Dict[str, List[Tuple[str, str]]] = {}
        # target_id -> list of (source_cat, source_id, field_name)
        self.incoming_refs: Dict[str, List[Tuple[str, str, str]]] = {}
        # source_id -> list of (field_name, target_cat_or_unknown, target_id)
        self.outgoing_refs: Dict[str, List[Tuple[str, str, str]]] = {}
        self.rebuild()

    def rebuild(self) -> None:
        self.id_to_category.clear()
        self.id_to_record.clear()
        self.duplicate_ids.clear()
        self.path_to_records.clear()
        self.incoming_refs.clear()
        self.outgoing_refs.clear()

        for cat in COLLECTION_CATEGORIES:
            records = self.registries.get(cat, {}).get("records", {})
            for rec_id, rec in records.items():
                if rec_id in self.id_to_category:
                    self.duplicate_ids.append((rec_id, self.id_to_category[rec_id], cat))
                else:
                    self.id_to_category[rec_id] = cat
                    self.id_to_record[rec_id] = rec
                self.incoming_refs.setdefault(rec_id, [])
                self.outgoing_refs.setdefault(rec_id, [])

                paths: List[str] = []
                if cat == "functionalities":
                    paths.extend(rec.get("relevant_files") or [])
                elif rec.get("file_location"):
                    paths.append(rec["file_location"])
                for path_str in paths:
                    norm = normalize_rel_path(path_str)
                    if norm:
                        self.path_to_records.setdefault(norm, []).append((cat, rec_id))

        for cat in COLLECTION_CATEGORIES:
            rel_fields = CATEGORY_RELATION_FIELDS.get(cat, {})
            records = self.registries.get(cat, {}).get("records", {})
            for rec_id, rec in records.items():
                for field_name, expected_target_cat in rel_fields.items():
                    for raw_target in rec.get(field_name) or []:
                        if isinstance(raw_target, str) and raw_target.startswith("ext:"):
                            continue
                        target_id = str(raw_target)
                        resolved_cat = self.id_to_category.get(target_id, expected_target_cat)
                        self.outgoing_refs.setdefault(rec_id, []).append(
                            (field_name, resolved_cat, target_id)
                        )
                        self.incoming_refs.setdefault(target_id, []).append(
                            (cat, rec_id, field_name)
                        )


def synchronize_bidirectional_relationships(
    registries: Dict[str, Dict[str, Any]],
    anchor_record: Optional[Tuple[str, str]] = None,
    edited_fields: Optional[Set[str]] = None,
) -> None:
    """Synchronize all bidirectional and reverse-dependency fields in memory.

    If anchor_record=(category, record_id) is supplied, that record's modified fields
    are authoritative (so removing an outgoing or incoming reference on anchor_record
    removes the counterpart link on peer records rather than re-adding it).
    """
    # Step 1: If an anchor record was edited, propagate any removals/additions on anchor first
    if anchor_record:
        a_cat, a_id = anchor_record
        a_rec = registries.get(a_cat, {}).get("records", {}).get(a_id)
        if a_rec is not None:
            for src_cat, src_field, tgt_cat, tgt_field in BIDIRECTIONAL_PAIRS:
                if a_cat == src_cat and (edited_fields is None or src_field in edited_fields):
                    desired = set(a_rec.get(src_field) or [])
                    for t_id, t_rec in registries[tgt_cat]["records"].items():
                        cur = unique_list(t_rec.get(tgt_field))
                        if t_id in desired and a_id not in cur:
                            cur.append(a_id)
                        elif t_id not in desired and a_id in cur:
                            cur = [x for x in cur if x != a_id]
                        t_rec[tgt_field] = cur
                elif a_cat == tgt_cat and (edited_fields is None or tgt_field in edited_fields):
                    desired = set(a_rec.get(tgt_field) or [])
                    for s_id, s_rec in registries[src_cat]["records"].items():
                        cur = unique_list(s_rec.get(src_field))
                        if s_id in desired and a_id not in cur:
                            cur.append(a_id)
                        elif s_id not in desired and a_id in cur:
                            cur = [x for x in cur if x != a_id]
                        s_rec[src_field] = cur

            # Symmetric stylesheet peers
            if a_cat == "stylesheets" and (edited_fields is None or "related_stylesheets" in edited_fields):
                desired_styles = {
                    s for s in (a_rec.get("related_stylesheets") or []) if s != a_id
                }
                a_rec["related_stylesheets"] = unique_list(list(desired_styles))
                for s_id, s_rec in registries["stylesheets"]["records"].items():
                    if s_id == a_id:
                        continue
                    cur = unique_list(s_rec.get("related_stylesheets"))
                    if s_id in desired_styles and a_id not in cur:
                        cur.append(a_id)
                    elif s_id not in desired_styles and a_id in cur:
                        cur = [x for x in cur if x != a_id]
                    s_rec["related_stylesheets"] = cur

            # Explicit reverse edit on components_depending_on_it
            if a_cat == "components" and edited_fields is not None and "components_depending_on_it" in edited_fields:
                desired_parents = {
                    p for p in (a_rec.get("components_depending_on_it") or []) if p != a_id
                }
                for c_id, c_rec in registries["components"]["records"].items():
                    if c_id == a_id:
                        continue
                    children = unique_list(c_rec.get("child_components"))
                    deps = unique_list(c_rec.get("dependencies"))
                    if c_id in desired_parents:
                        if a_id not in children and a_id not in deps:
                            children.append(a_id)
                    else:
                        children = [x for x in children if x != a_id]
                        deps = [x for x in deps if x != a_id]
                    c_rec["child_components"] = children
                    c_rec["dependencies"] = deps

            # Explicit reverse edit on functionalities_depending_on_it
            if a_cat == "functionalities" and edited_fields is not None and "functionalities_depending_on_it" in edited_fields:
                desired_callers = {
                    f for f in (a_rec.get("functionalities_depending_on_it") or []) if f != a_id
                }
                for f_id, f_rec in registries["functionalities"]["records"].items():
                    if f_id == a_id:
                        continue
                    deps = unique_list(f_rec.get("dependencies"))
                    if f_id in desired_callers and a_id not in deps:
                        deps.append(a_id)
                    elif f_id not in desired_callers and a_id in deps:
                        deps = [x for x in deps if x != a_id]
                    f_rec["dependencies"] = deps

    # Build quick lookup of existing IDs -> category
    id_to_cat: Dict[str, str] = {}
    for cat in COLLECTION_CATEGORIES:
        for rec_id in registries.get(cat, {}).get("records", {}):
            if rec_id not in id_to_cat:
                id_to_cat[rec_id] = cat

    # Step 2: Reconcile dependencies field references into typed relationship fields where applicable
    for p_id, p_rec in registries["pages"]["records"].items():
        for dep in p_rec.get("dependencies") or []:
            if dep.startswith("ext:"):
                continue
            dep_cat = id_to_cat.get(dep)
            if dep_cat == "components" and dep not in p_rec["components_used"]:
                p_rec["components_used"].append(dep)
            elif dep_cat == "functionalities" and dep not in p_rec["functionalities_used"]:
                p_rec["functionalities_used"].append(dep)
            elif dep_cat == "stylesheets" and dep not in p_rec["stylesheets_used"]:
                p_rec["stylesheets_used"].append(dep)
            elif dep_cat == "assets" and dep not in p_rec["assets_used"]:
                p_rec["assets_used"].append(dep)

    for c_id, c_rec in registries["components"]["records"].items():
        for dep in c_rec.get("dependencies") or []:
            if dep.startswith("ext:"):
                continue
            dep_cat = id_to_cat.get(dep)
            if dep_cat == "functionalities" and dep not in c_rec["functionalities_used"]:
                c_rec["functionalities_used"].append(dep)
            elif dep_cat == "stylesheets" and dep not in c_rec["associated_stylesheets"]:
                c_rec["associated_stylesheets"].append(dep)
            elif dep_cat == "assets" and dep not in c_rec["assets_used"]:
                c_rec["assets_used"].append(dep)

    # Step 3: Ensure global union consistency across all explicit bidirectional pairs
    for src_cat, src_field, tgt_cat, tgt_field in BIDIRECTIONAL_PAIRS:
        src_records = registries[src_cat]["records"]
        tgt_records = registries[tgt_cat]["records"]
        for s_id, s_rec in src_records.items():
            s_rec[src_field] = unique_list(s_rec.get(src_field))
            for t_id in s_rec[src_field]:
                if t_id in tgt_records:
                    t_list = unique_list(tgt_records[t_id].get(tgt_field))
                    if s_id not in t_list:
                        t_list.append(s_id)
                    tgt_records[t_id][tgt_field] = t_list
        for t_id, t_rec in tgt_records.items():
            t_rec[tgt_field] = unique_list(t_rec.get(tgt_field))
            for s_id in t_rec[tgt_field]:
                if s_id in src_records:
                    s_list = unique_list(src_records[s_id].get(src_field))
                    if t_id not in s_list:
                        s_list.append(t_id)
                    src_records[s_id][src_field] = s_list

    # Symmetric stylesheets.related_stylesheets
    style_records = registries["stylesheets"]["records"]
    for s_id, s_rec in style_records.items():
        s_rec["related_stylesheets"] = [
            peer for peer in unique_list(s_rec.get("related_stylesheets")) if peer != s_id
        ]
        for peer_id in s_rec["related_stylesheets"]:
            if peer_id in style_records:
                peer_list = unique_list(style_records[peer_id].get("related_stylesheets"))
                if s_id not in peer_list:
                    peer_list.append(s_id)
                style_records[peer_id]["related_stylesheets"] = peer_list

    # Step 4: Recompute derived same-category reverse dependency lists cleanly
    comp_records = registries["components"]["records"]
    comp_dependents: Dict[str, List[str]] = {cid: [] for cid in comp_records}
    for c_id, c_rec in comp_records.items():
        outgoing_comps = unique_list(
            list(c_rec.get("child_components") or [])
            + [d for d in (c_rec.get("dependencies") or []) if id_to_cat.get(d) == "components"]
        )
        for target_cid in outgoing_comps:
            if target_cid != c_id and target_cid in comp_dependents:
                if c_id not in comp_dependents[target_cid]:
                    comp_dependents[target_cid].append(c_id)
    for c_id, c_rec in comp_records.items():
        c_rec["components_depending_on_it"] = comp_dependents[c_id]

    func_records = registries["functionalities"]["records"]
    func_dependents: Dict[str, List[str]] = {fid: [] for fid in func_records}
    for f_id, f_rec in func_records.items():
        for dep in unique_list(f_rec.get("dependencies")):
            if dep != f_id and dep in func_dependents:
                if f_id not in func_dependents[dep]:
                    func_dependents[dep].append(f_id)
    for f_id, f_rec in func_records.items():
        f_rec["functionalities_depending_on_it"] = func_dependents[f_id]

    page_records = registries["pages"]["records"]
    page_dependents: Dict[str, List[str]] = {pid: [] for pid in page_records}
    for p_id, p_rec in page_records.items():
        for dep in unique_list(p_rec.get("dependencies")):
            if dep != p_id and dep in page_dependents:
                if p_id not in page_dependents[dep]:
                    page_dependents[dep].append(p_id)
    for p_id, p_rec in page_records.items():
        p_rec["pages_depending_on_it"] = page_dependents[p_id]


def serialize_registry(data: Dict[str, Any]) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def load_project_registries(project_id: str, base_dir: Optional[Path] = None) -> Dict[str, Dict[str, Any]]:
    """Load all 6 JSON registries of a project into memory."""
    proj_dir = get_project_dir(project_id, base_dir=base_dir, must_exist=True)
    loaded: Dict[str, Dict[str, Any]] = {}
    for cat, filename in REGISTRY_FILENAMES.items():
        fpath = proj_dir / filename
        if not fpath.is_file():
            raise RegistryError(f"Missing registry file '{filename}' in project '{project_id}'.")
        try:
            with fpath.open("r", encoding="utf-8") as fh:
                loaded[cat] = json.load(fh)
        except json.JSONDecodeError as exc:
            raise RegistryError(f"Corrupted JSON in '{fpath}': {exc}") from exc
    return loaded


def log_operation(
    base_dir: Optional[Path],
    project_id: str,
    operation: str,
    status: str,
    modified_files: List[str],
    details: str = "",
) -> None:
    backups_root = get_backups_root(base_dir)
    log_path = backups_root / "operations.log"
    entry = {
        "timestamp": utc_now_iso(),
        "project": project_id,
        "operation": operation,
        "status": status,
        "modified_files": modified_files,
        "details": details,
    }
    with log_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")


def create_backup(
    project_id: str,
    base_dir: Optional[Path] = None,
    label: str = "manual",
) -> Path:
    """Create a full backup snapshot of a project's 6 JSON files."""
    proj_dir = get_project_dir(project_id, base_dir=base_dir, must_exist=True)
    proj_backups_dir = get_backups_root(base_dir) / project_id
    proj_backups_dir.mkdir(parents=True, exist_ok=True)

    safe_label = re.sub(r"[^A-Za-z0-9_-]+", "_", label).strip("_") or "tx"
    slug = f"{utc_timestamp_slug()}_{safe_label}"
    backup_dir = proj_backups_dir / slug
    counter = 1
    while backup_dir.exists():
        counter += 1
        backup_dir = proj_backups_dir / f"{slug}_{counter}"

    backup_dir.mkdir(parents=True, exist_ok=False)
    for filename in REGISTRY_FILENAMES.values():
        src = proj_dir / filename
        if src.is_file():
            shutil.copy2(str(src), str(backup_dir / filename))

    # Keep backup history bounded (latest 30 snapshots per project)
    snapshots = sorted([d for d in proj_backups_dir.iterdir() if d.is_dir()], key=lambda p: p.name)
    while len(snapshots) > 30:
        oldest = snapshots.pop(0)
        shutil.rmtree(str(oldest), ignore_errors=True)

    return backup_dir


def list_backups(project_id: str, base_dir: Optional[Path] = None) -> List[str]:
    validate_project_id(project_id)
    proj_backups_dir = get_backups_root(base_dir) / project_id
    if not proj_backups_dir.is_dir():
        return []
    return sorted([d.name for d in proj_backups_dir.iterdir() if d.is_dir()], reverse=True)


def rollback_from_backup(
    project_id: str,
    backup_id: Optional[str] = None,
    base_dir: Optional[Path] = None,
) -> Tuple[str, List[str]]:
    """Atomically restore a project's registries from latest or specified backup."""
    validate_project_id(project_id)
    if backup_id is not None:
        validate_backup_id(backup_id)

    backups = list_backups(project_id, base_dir=base_dir)
    if not backups:
        raise TransactionError(f"No backups found for project '{project_id}'.")

    chosen = backup_id if backup_id is not None else backups[0]
    validate_backup_id(chosen)
    proj_backups_dir = (get_backups_root(base_dir) / project_id).resolve()
    backup_dir = (proj_backups_dir / chosen).resolve()
    try:
        backup_dir.relative_to(proj_backups_dir)
    except ValueError as exc:
        raise TransactionError(f"Backup path escapes backups/ root: '{chosen}'.") from exc
    if not backup_dir.is_dir():
        raise TransactionError(f"Backup '{chosen}' does not exist for project '{project_id}'.")

    proj_dir = get_projects_root(base_dir) / project_id
    proj_dir.mkdir(parents=True, exist_ok=True)

    # Stage all backup files to temporary files first, then atomically replace
    staged: List[Tuple[Path, Path]] = []
    restored_files: List[str] = []
    try:
        for filename in REGISTRY_FILENAMES.values():
            src = backup_dir / filename
            if not src.is_file():
                raise TransactionError(f"Backup '{chosen}' is incomplete (missing {filename}).")
            content = src.read_text(encoding="utf-8")
            # Ensure valid JSON before restoring
            json.loads(content)
            with tempfile.NamedTemporaryFile(
                mode="w",
                encoding="utf-8",
                dir=str(proj_dir),
                prefix=f".restore_{filename}.",
                suffix=".tmp",
                delete=False,
            ) as tmp_fh:
                tmp_path = Path(tmp_fh.name)
                tmp_fh.write(content)
                tmp_fh.flush()
                os.fsync(tmp_fh.fileno())
            staged.append((tmp_path, proj_dir / filename))

        for tmp_path, dst_path in staged:
            os.replace(str(tmp_path), str(dst_path))
            restored_files.append(dst_path.name)
    except Exception as exc:
        for tmp_path, _ in staged:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
        log_operation(base_dir, project_id, "ROLLBACK", "FAILED", [], str(exc))
        raise TransactionError(f"Rollback failed: {exc}") from exc

    log_operation(base_dir, project_id, "ROLLBACK", "COMMITTED", restored_files, f"from={chosen}")
    return chosen, restored_files


class RegistryTransaction:
    """Atomic multi-file transaction manager for a registered project."""

    def __init__(
        self,
        project_id: str,
        operation: str,
        base_dir: Optional[Path] = None,
        create_new: bool = False,
        validator_fn: Optional[Callable[[Dict[str, Dict[str, Any]]], List[Dict[str, Any]]]] = None,
    ) -> None:
        self.project_id = validate_project_id(project_id)
        self.operation = operation
        self.base_dir = (base_dir or DEFAULT_BASE_DIR).resolve()
        self.create_new = create_new
        self.validator_fn = validator_fn
        self.project_dir = get_projects_root(self.base_dir) / self.project_id
        self._original_bytes: Dict[str, Optional[bytes]] = {}
        self._original_registries: Dict[str, Dict[str, Any]] = {}
        self.registries: Dict[str, Dict[str, Any]] = {}
        self.backup_path: Optional[Path] = None
        self._fault_after_files: Optional[int] = None  # Used exclusively by rollback fault-injection tests

    def begin(self) -> Dict[str, Dict[str, Any]]:
        if self.create_new:
            if (self.project_dir / "project_info.json").exists():
                raise RegistryError(f"Project '{self.project_id}' already exists.")
            for filename in REGISTRY_FILENAMES.values():
                self._original_bytes[filename] = None
            self.registries = {
                "project_info": {},
                **{cat: build_empty_collection(cat) for cat in COLLECTION_CATEGORIES},
            }
        else:
            loaded = load_project_registries(self.project_id, base_dir=self.base_dir)
            self._original_registries = copy.deepcopy(loaded)
            self.registries = copy.deepcopy(loaded)
            for filename in REGISTRY_FILENAMES.values():
                fpath = self.project_dir / filename
                self._original_bytes[filename] = fpath.read_bytes() if fpath.is_file() else None
        return self.registries

    def build_index(self) -> ReferenceIndex:
        return ReferenceIndex(self.registries)

    def count_modified_records(self) -> Dict[str, int]:
        """Compute per-file count of modified/added/deleted records relative to initial state."""
        summary: Dict[str, int] = {}
        if self.create_new:
            for cat, filename in REGISTRY_FILENAMES.items():
                if cat == "project_info":
                    summary[filename] = 1
                else:
                    cnt = len(self.registries[cat].get("records", {}))
                    if cnt:
                        summary[filename] = cnt
            return summary

        if self.registries.get("project_info") != self._original_registries.get("project_info"):
            summary["project_info.json"] = 1

        for cat in COLLECTION_CATEGORIES:
            filename = REGISTRY_FILENAMES[cat]
            old_recs = self._original_registries.get(cat, {}).get("records", {})
            new_recs = self.registries.get(cat, {}).get("records", {})
            changed_ids = {
                rid for rid in (set(old_recs.keys()) | set(new_recs.keys()))
                if old_recs.get(rid) != new_recs.get(rid)
            }
            if changed_ids:
                summary[filename] = len(changed_ids)
        return summary

    def validate(self) -> List[Dict[str, Any]]:
        if not self.validator_fn:
            return []
        errors = self.validator_fn(self.registries)
        if errors:
            formatted = "; ".join(f"[{e['code']}] {e['message']}" for e in errors[:5])
            raise ValidationFailedError(
                f"Transaction validation failed ({len(errors)} error(s)): {formatted}",
                errors=errors,
            )
        return []

    def commit(self, take_backup: bool = True, details: str = "") -> List[str]:
        """Validate in-memory registries and atomically commit only modified JSON files."""
        self.validate()

        # Determine which files actually changed
        to_write: List[Tuple[str, str]] = []
        for cat, filename in REGISTRY_FILENAMES.items():
            serialized = serialize_registry(self.registries[cat])
            orig = self._original_bytes.get(filename)
            if orig is None or orig.decode("utf-8") != serialized:
                to_write.append((filename, serialized))

        if not to_write:
            return []

        if not self.create_new and take_backup:
            self.backup_path = create_backup(
                self.project_id,
                base_dir=self.base_dir,
                label=self.operation.lower(),
            )

        created_dir = False
        if not self.project_dir.exists():
            self.project_dir.mkdir(parents=True, exist_ok=True)
            created_dir = True

        staged_temps: List[Tuple[Path, Path, str]] = []
        replaced_files: List[str] = []

        try:
            # Phase 1: Write all modified contents to temporary files in target directory
            for filename, content in to_write:
                with tempfile.NamedTemporaryFile(
                    mode="w",
                    encoding="utf-8",
                    dir=str(self.project_dir),
                    prefix=f".{filename}.",
                    suffix=".tmp",
                    delete=False,
                ) as tmp_fh:
                    tmp_path = Path(tmp_fh.name)
                    tmp_fh.write(content)
                    tmp_fh.flush()
                    os.fsync(tmp_fh.fileno())
                staged_temps.append((tmp_path, self.project_dir / filename, filename))

            # Phase 2: Atomically swap temporary files into place via os.replace
            for idx, (tmp_path, target_path, filename) in enumerate(staged_temps):
                if self._fault_after_files is not None and idx >= self._fault_after_files:
                    raise OSError("Simulated mid-commit I/O failure for rollback verification.")
                os.replace(str(tmp_path), str(target_path))
                replaced_files.append(filename)

            # Phase 3: Post-operation verification that written JSON parses cleanly
            for filename in replaced_files:
                with (self.project_dir / filename).open("r", encoding="utf-8") as verify_fh:
                    json.load(verify_fh)

        except Exception as exc:
            # Cleanup remaining temp files
            for tmp_path, _, _ in staged_temps:
                if tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)

            # Roll back any files that were already replaced in this transaction
            self._rollback_in_place(created_dir=created_dir)
            log_operation(
                self.base_dir,
                self.project_id,
                self.operation,
                "ROLLED_BACK",
                replaced_files,
                str(exc),
            )
            raise TransactionError(
                f"Transaction '{self.operation}' failed and was rolled back cleanly: {exc}"
            ) from exc

        log_operation(
            self.base_dir,
            self.project_id,
            self.operation,
            "COMMITTED",
            replaced_files,
            details,
        )
        return replaced_files

    def _rollback_in_place(self, created_dir: bool = False) -> None:
        if self.create_new and created_dir:
            shutil.rmtree(str(self.project_dir), ignore_errors=True)
            return

        for filename, orig_bytes in self._original_bytes.items():
            target = self.project_dir / filename
            if orig_bytes is None:
                if target.exists():
                    target.unlink(missing_ok=True)
            else:
                with tempfile.NamedTemporaryFile(
                    mode="wb",
                    dir=str(self.project_dir),
                    prefix=f".rb_{filename}.",
                    suffix=".tmp",
                    delete=False,
                ) as rb_fh:
                    rb_tmp = Path(rb_fh.name)
                    rb_fh.write(orig_bytes)
                    rb_fh.flush()
                    os.fsync(rb_fh.fileno())
                os.replace(str(rb_tmp), str(target))


def read_operation_logs(
    base_dir: Optional[Path] = None,
    project_id: Optional[str] = None,
    limit: int = 20,
) -> List[Dict[str, Any]]:
    log_path = get_backups_root(base_dir) / "operations.log"
    if not log_path.is_file():
        return []
    entries: List[Dict[str, Any]] = []
    with log_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                item = json.loads(line)
            except json.JSONDecodeError:
                continue
            if project_id and item.get("project") != project_id:
                continue
            entries.append(item)
    return entries[-limit:]


def _build_cli() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Project Intelligence Transaction & Backup Manager"
    )
    parser.add_argument("--root", type=Path, default=None, help="Override ProjectIntelligence root")
    sub = parser.add_subparsers(dest="command", required=True)

    p_backup = sub.add_parser("backup", help="Create an immediate backup snapshot of a project")
    p_backup.add_argument("project", help="Registered project identifier")
    p_backup.add_argument("--label", default="manual", help="Backup label")

    p_list = sub.add_parser("list-backups", help="List available backups for a project")
    p_list.add_argument("project", help="Registered project identifier")

    p_rb = sub.add_parser("rollback", help="Atomically restore project registries from backup")
    p_rb.add_argument("project", help="Registered project identifier")
    p_rb.add_argument("--backup-id", default=None, help="Specific backup folder name (default: latest)")

    p_logs = sub.add_parser("logs", help="View recent transaction operation logs")
    p_logs.add_argument("--project", default=None, help="Filter by project identifier")
    p_logs.add_argument("--limit", type=int, default=20, help="Max entries to return")
    p_logs.add_argument("--json", action="store_true", help="Output JSON")

    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = _build_cli()
    args = parser.parse_args(argv)
    try:
        if args.command == "backup":
            bpath = create_backup(args.project, base_dir=args.root, label=args.label)
            print(f"OPERATION: BACKUP\nPROJECT: {args.project}\nBACKUP_ID: {bpath.name}\nSTATUS: CREATED")
        elif args.command == "list-backups":
            snaps = list_backups(args.project, base_dir=args.root)
            print(f"PROJECT: {args.project}\nBACKUPS: {len(snaps)}")
            for s in snaps:
                print(f"- {s}")
        elif args.command == "rollback":
            chosen, files = rollback_from_backup(
                args.project, backup_id=args.backup_id, base_dir=args.root
            )
            print(
                f"OPERATION: ROLLBACK\nPROJECT: {args.project}\nBACKUP_ID: {chosen}\n"
                f"RESTORED_FILES: {len(files)}\nTRANSACTION: COMMITTED"
            )
        elif args.command == "logs":
            entries = read_operation_logs(base_dir=args.root, project_id=args.project, limit=args.limit)
            if args.json:
                print(json.dumps(entries, indent=2))
            else:
                print(f"LOGS: {len(entries)}")
                for item in entries:
                    files_str = ",".join(item.get("modified_files") or [])
                    print(
                        f"- {item.get('timestamp')} | {item.get('project')} | "
                        f"{item.get('operation')} | {item.get('status')} | [{files_str}]"
                    )
        return 0
    except RegistryError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
