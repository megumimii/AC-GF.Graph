#!/usr/bin/env python3
"""Central Registry Manager CLI for Project Intelligence.

Primary interface for AI coding agents to query, maintain, and evolve external
architectural registries with minimal token consumption.

Features:
- Progressive 4-level information retrieval (default: Level 1)
- Compact search, batch retrieval, relationship lookup, and selective export
- Automatic bidirectional relationship synchronization
- Atomic cascading renames, file moves, updates, and impact-checked deletes
- Dry-run, cascade, force, and explicit destructive confirmation safeguards
"""

from __future__ import annotations

import argparse
import copy
import json
import shutil
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import dependency_analyzer as da  # noqa: E402
import project_scanner as ps  # noqa: E402
import registry_validator as rv  # noqa: E402
import transaction_manager as tm  # noqa: E402

CATEGORY_ALIASES: Dict[str, str] = {
    "project_info": "project_info",
    "info": "project_info",
    "project": "project_info",
    "pages": "pages",
    "page": "pages",
    "components": "components",
    "component": "components",
    "functionalities": "functionalities",
    "functionality": "functionalities",
    "func": "functionalities",
    "funcs": "functionalities",
    "stylesheets": "stylesheets",
    "stylesheet": "stylesheets",
    "style": "stylesheets",
    "styles": "stylesheets",
    "css": "stylesheets",
    "assets": "assets",
    "asset": "assets",
    "all": "all",
    "any": "all",
}


def resolve_category(raw: str, allow_all: bool = False, allow_info: bool = True) -> str:
    norm = CATEGORY_ALIASES.get(raw.strip().lower(), "")
    if norm == "all" and allow_all:
        return "all"
    if norm == "project_info" and allow_info:
        return "project_info"
    if norm in tm.COLLECTION_CATEGORIES:
        return norm
    valid = list(tm.COLLECTION_CATEGORIES)
    if allow_info:
        valid.insert(0, "project_info")
    if allow_all:
        valid.append("all")
    raise tm.RegistryError(f"Invalid category '{raw}'. Expected one of: {', '.join(valid)}.")


def parse_json_input(data_arg: Optional[str], data_file: Optional[Path] = None) -> Any:
    """Parse JSON payload from inline string, @filepath, --data-file, or '-' (stdin)."""
    raw_text: Optional[str] = None
    if data_file is not None:
        if not data_file.is_file():
            raise tm.RegistryError(f"JSON input file not found: {data_file}")
        raw_text = data_file.read_text(encoding="utf-8")
    elif data_arg is not None:
        stripped = data_arg.strip()
        if stripped == "-":
            raw_text = sys.stdin.read()
        elif stripped.startswith("@"):
            fpath = Path(stripped[1:])
            if not fpath.is_file():
                raise tm.RegistryError(f"JSON input file not found: {fpath}")
            raw_text = fpath.read_text(encoding="utf-8")
        else:
            raw_text = stripped

    if raw_text is None or not raw_text.strip():
        return {}
    try:
        return json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise tm.RegistryError(f"Invalid JSON input: {exc}") from exc


def confirm_destructive(prompt: str, yes_flag: bool) -> bool:
    """Enforce explicit confirmation for destructive operations."""
    if yes_flag:
        return True
    if sys.stdin.isatty():
        reply = input(f"{prompt} [y/N]: ").strip().lower()
        return reply in {"y", "yes"}
    return False


# ---------------------------------------------------------------------------
# Progressive Retrieval Projections (Section 6.A)
# ---------------------------------------------------------------------------


def _short_desc(text: str, max_len: int = 140) -> str:
    clean = " ".join(str(text or "").split())
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 3] + "..."


def _prune_empty(obj: Dict[str, Any], keep_keys: Set[str]) -> Dict[str, Any]:
    """Omit empty lists, empty dicts, and blank strings to minimize token usage."""
    out: Dict[str, Any] = {}
    for k, v in obj.items():
        if k in keep_keys:
            out[k] = v
        elif v not in ("", [], {}, None):
            out[k] = v
    return out


def project_record(
    category: str,
    record: Dict[str, Any],
    level: int = 1,
    project_info: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Project a record according to Progressive Information Retrieval Levels 1..4."""
    lvl = max(1, min(4, level))

    if category == "project_info":
        if lvl == 1:
            return _prune_empty(
                {
                    "id": record.get("id"),
                    "name": record.get("name"),
                    "root_path": record.get("root_path"),
                    "description": _short_desc(record.get("description", "")),
                    "languages": record.get("languages", []),
                    "frameworks": record.get("frameworks", []),
                },
                keep_keys={"id", "name", "root_path"},
            )
        if lvl == 2:
            base = project_record(category, record, level=1)
            base.update(
                _prune_empty(
                    {
                        "description": record.get("description", ""),
                        "entry_points": record.get("entry_points", []),
                        "directory_structure": record.get("directory_structure", {}),
                    },
                    keep_keys=set(),
                )
            )
            return base
        if lvl == 3:
            base = project_record(category, record, level=2)
            base.update(
                _prune_empty(
                    {
                        "coding_conventions": record.get("coding_conventions", []),
                        "architectural_decisions": record.get("architectural_decisions", []),
                        "development_instructions": record.get("development_instructions", {}),
                    },
                    keep_keys=set(),
                )
            )
            return base
        return copy.deepcopy(record)

    # Collection categories: Level 1 (Basic)
    loc_key = "relevant_files" if category == "functionalities" else "file_location"
    lvl1: Dict[str, Any] = {
        "id": record.get("id"),
        "category": category,
        "name": record.get("name", record.get("id")),
        loc_key: record.get(loc_key, [] if category == "functionalities" else ""),
        "description": _short_desc(record.get("description", "")) if lvl == 1 else record.get("description", ""),
    }
    if lvl == 1:
        return _prune_empty(lvl1, keep_keys={"id", "category", loc_key})

    # Level 2 (Metadata: props, dependencies, styling information)
    lvl2 = dict(lvl1)
    if category == "pages":
        lvl2.update(
            {
                "dependencies": record.get("dependencies", []),
                "external_dependencies": record.get("external_dependencies", []),
            }
        )
    elif category == "components":
        lvl2.update(
            {
                "props": record.get("props", {}),
                "child_components": record.get("child_components", []),
                "dependencies": record.get("dependencies", []),
                "external_dependencies": record.get("external_dependencies", []),
                "associated_stylesheets": record.get("associated_stylesheets", []),
                "css_classes": record.get("css_classes", []),
                "css_variables": record.get("css_variables", []),
            }
        )
    elif category == "functionalities":
        lvl2.update(
            {
                "type": record.get("type", ""),
                "dependencies": record.get("dependencies", []),
                "external_dependencies": record.get("external_dependencies", []),
                "api_endpoints": record.get("api_endpoints", []),
                "database_entities": record.get("database_entities", []),
            }
        )
    elif category == "stylesheets":
        lvl2.update(
            {
                "styling_methodology": record.get("styling_methodology", ""),
                "css_selectors": record.get("css_selectors", []),
                "css_variables": record.get("css_variables", []),
                "potential_overrides": record.get("potential_overrides", []),
                "related_stylesheets": record.get("related_stylesheets", []),
            }
        )
    elif category == "assets":
        lvl2.update(
            {
                "asset_type": record.get("asset_type", ""),
            }
        )

    if lvl == 2:
        return _prune_empty(lvl2, keep_keys={"id", "category", loc_key})

    # Level 3 (Related information: affected pages, components, functionalities, stylesheets, assets)
    lvl3 = dict(lvl2)
    if category == "pages":
        lvl3.update(
            {
                "components_used": record.get("components_used", []),
                "functionalities_used": record.get("functionalities_used", []),
                "stylesheets_used": record.get("stylesheets_used", []),
                "assets_used": record.get("assets_used", []),
                "pages_depending_on_it": record.get("pages_depending_on_it", []),
            }
        )
    elif category == "components":
        lvl3.update(
            {
                "components_depending_on_it": record.get("components_depending_on_it", []),
                "pages_using_it": record.get("pages_using_it", []),
                "functionalities_used": record.get("functionalities_used", []),
                "assets_used": record.get("assets_used", []),
            }
        )
    elif category == "functionalities":
        lvl3.update(
            {
                "functionalities_depending_on_it": record.get("functionalities_depending_on_it", []),
                "pages_using_it": record.get("pages_using_it", []),
                "components_using_it": record.get("components_using_it", []),
            }
        )
    elif category == "stylesheets":
        lvl3.update(
            {
                "components_affected": record.get("components_affected", []),
                "pages_affected": record.get("pages_affected", []),
            }
        )
    elif category == "assets":
        lvl3.update(
            {
                "components_using_it": record.get("components_using_it", []),
                "pages_using_it": record.get("pages_using_it", []),
            }
        )

    if lvl == 3:
        return _prune_empty(lvl3, keep_keys={"id", "category", loc_key})

    # Level 4 (Complete record + implementation notes + architectural context)
    lvl4 = copy.deepcopy(record)
    lvl4["category"] = category
    if project_info:
        ctx = _prune_empty(
            {
                "languages": project_info.get("languages", []),
                "frameworks": project_info.get("frameworks", []),
                "architectural_decisions": project_info.get("architectural_decisions", []),
            },
            keep_keys=set(),
        )
        if ctx:
            lvl4["architectural_context"] = ctx
    return lvl4


def format_records_output(records: List[Dict[str, Any]], level: int, as_json: bool = False) -> str:
    if as_json:
        payload = records[0] if len(records) == 1 else records
        return json.dumps(payload, indent=2, ensure_ascii=False)

    if not records:
        return "MATCHES: 0"

    if level == 1:
        lines = [f"RECORDS: {len(records)} (LEVEL 1)"]
        for r in records:
            loc = r.get("file_location") or ",".join(r.get("relevant_files") or []) or r.get("root_path", "-")
            desc = f" — {r['description']}" if r.get("description") else ""
            cat_prefix = f"[{r['category']}] " if r.get("category") else ""
            name_part = f" ({r['name']})" if r.get("name") and r.get("name") != r.get("id") else ""
            lines.append(f"- {cat_prefix}{r['id']}{name_part} @ {loc}{desc}")
        return "\n".join(lines)

    # Levels 2-4: Compact structured JSON per record (minimal tokens, unambiguous hierarchy)
    payload = records[0] if len(records) == 1 else records
    return json.dumps(payload, indent=2, ensure_ascii=False)


def format_mutation_summary(
    operation: str,
    header_lines: List[str],
    updated_counts: Dict[str, int],
    dry_run: bool = False,
    impact_lines: Optional[List[str]] = None,
) -> str:
    lines = [f"OPERATION: {operation}"]
    lines.extend(header_lines)
    if impact_lines:
        lines.append("\nIMPACT:")
        lines.extend(impact_lines)
    lines.append("\nUPDATED:")
    if updated_counts:
        for fname, cnt in updated_counts.items():
            lines.append(f"- {fname}: {cnt} record{'s' if cnt != 1 else ''}")
    else:
        lines.append("- none")
    lines.append("\nVALIDATION: PASSED")
    lines.append(f"TRANSACTION: {'DRY_RUN (NOT COMMITTED)' if dry_run else 'COMMITTED'}")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Core Operations
# ---------------------------------------------------------------------------


def cmd_list_projects(base_dir: Optional[Path], as_json: bool) -> int:
    projects_root = tm.get_projects_root(base_dir)
    items: List[Dict[str, Any]] = []
    for sub in sorted(projects_root.iterdir(), key=lambda p: p.name.lower()):
        info_file = sub / "project_info.json"
        if not sub.is_dir() or not info_file.is_file():
            continue
        try:
            regs = tm.load_project_registries(sub.name, base_dir=base_dir)
            info = regs["project_info"]
            counts = {cat: len(regs[cat].get("records", {})) for cat in tm.COLLECTION_CATEGORIES}
            items.append(
                {
                    "id": info.get("id", sub.name),
                    "name": info.get("name", sub.name),
                    "root_path": info.get("root_path", ""),
                    "counts": counts,
                }
            )
        except tm.RegistryError as exc:
            items.append({"id": sub.name, "error": str(exc)})

    if as_json:
        print(json.dumps(items, indent=2, ensure_ascii=False))
        return 0

    print(f"REGISTERED_PROJECTS: {len(items)}")
    for p in items:
        if "error" in p:
            print(f"- {p['id']} [ERROR: {p['error']}]")
        else:
            c = p["counts"]
            counts_str = (
                f"pages={c['pages']}, components={c['components']}, "
                f"funcs={c['functionalities']}, styles={c['stylesheets']}, assets={c['assets']}"
            )
            print(f"- {p['id']} ({p['name']}) @ {p['root_path']} [{counts_str}]")
    return 0


def cmd_create_project(args: argparse.Namespace) -> int:
    payload = parse_json_input(args.data, args.data_file)
    if not isinstance(payload, dict):
        raise tm.RegistryError("Project initialization --data must be a JSON object.")

    root_path = args.root_path or payload.get("root_path")
    if not root_path:
        raise tm.RegistryError("--root-path (or 'root_path' in --data) is required.")

    phys_root = Path(root_path).resolve()
    if not phys_root.is_dir() and not args.force:
        raise tm.RegistryError(
            f"Project root directory does not exist: '{phys_root}'. Pass --force to register anyway."
        )

    tx = tm.RegistryTransaction(
        project_id=args.project,
        operation="CREATE_PROJECT",
        base_dir=args.root,
        create_new=True,
        validator_fn=rv.make_transaction_validator(strict_missing_files=not args.force),
    )
    regs = tx.begin()
    regs["project_info"] = tm.build_default_project_info(
        project_id=args.project,
        root_path=str(phys_root),
        name=args.name or payload.get("name"),
        description=args.description or payload.get("description", ""),
        overrides=payload,
    )
    updated_counts = tx.count_modified_records()
    tx.commit(take_backup=False, details=f"root={regs['project_info']['root_path']}")

    print(
        format_mutation_summary(
            "CREATE_PROJECT",
            [f"PROJECT: {args.project}", f"ROOT: {regs['project_info']['root_path']}"],
            updated_counts,
        )
    )

    if args.scan and phys_root.is_dir():
        print("")
        scan_res = ps.scan_project(args.project, base_dir=args.root, mode="full")
        print(ps.format_scan_report(scan_res, as_json=False))
    return 0


def cmd_delete_project(args: argparse.Namespace) -> int:
    proj_dir = tm.get_project_dir(args.project, base_dir=args.root, must_exist=True)
    regs = tm.load_project_registries(args.project, base_dir=args.root)
    total_records = sum(len(regs[c].get("records", {})) for c in tm.COLLECTION_CATEGORIES)
    root_path = regs["project_info"].get("root_path", "")

    impact = [
        f"- Registry folder to remove: {proj_dir}",
        f"- Total registered records: {total_records}",
        f"- Physical source root (UNTOUCHED): {root_path}",
    ]

    if args.dry_run:
        print(
            format_mutation_summary(
                "DELETE_PROJECT",
                [f"PROJECT: {args.project}"],
                {fn: 1 for fn in tm.REGISTRY_FILENAMES.values()},
                dry_run=True,
                impact_lines=impact,
            )
        )
        return 0

    if not confirm_destructive(
        f"Delete entire project registry '{args.project}' ({total_records} records)?",
        args.yes,
    ):
        print("OPERATION: DELETE_PROJECT\nSTATUS: ABORTED (confirmation required; pass --yes to confirm)")
        print("\nIMPACT:\n" + "\n".join(impact))
        return 2

    backup_dir = tm.create_backup(args.project, base_dir=args.root, label="pre_delete_project")
    shutil.rmtree(str(proj_dir))
    tm.log_operation(
        args.root,
        args.project,
        "DELETE_PROJECT",
        "COMMITTED",
        list(tm.REGISTRY_FILENAMES.values()),
        f"backup={backup_dir.name}",
    )
    print(
        f"OPERATION: DELETE_PROJECT\nPROJECT: {args.project}\nBACKUP_ID: {backup_dir.name}\n"
        f"PHYSICAL_FILES: UNTOUCHED\nTRANSACTION: COMMITTED"
    )
    return 0


def cmd_get(args: argparse.Namespace) -> int:
    regs = tm.load_project_registries(args.project, base_dir=args.root)
    cat = resolve_category(args.category, allow_all=True, allow_info=True)

    if cat == "project_info":
        projected = project_record("project_info", regs["project_info"], level=args.level)
        print(format_records_output([projected], level=args.level, as_json=args.json))
        return 0

    if not args.record_id:
        raise tm.RegistryError("record_id is required when retrieving from collection registries.")

    idx = tm.ReferenceIndex(regs)
    if cat == "all":
        actual_cat = idx.id_to_category.get(args.record_id)
        if not actual_cat:
            raise tm.RegistryError(f"Record '{args.record_id}' not found in project '{args.project}'.")
        rec = idx.id_to_record[args.record_id]
        cat = actual_cat
    else:
        rec = regs[cat]["records"].get(args.record_id)
        if not rec:
            raise tm.RegistryError(f"Record '{args.record_id}' not found in '{cat}'.")

    projected = project_record(cat, rec, level=args.level, project_info=regs["project_info"])
    print(format_records_output([projected], level=args.level, as_json=args.json))
    return 0


def cmd_batch_get(args: argparse.Namespace) -> int:
    regs = tm.load_project_registries(args.project, base_dir=args.root)
    cat = resolve_category(args.category, allow_all=True, allow_info=False)
    idx = tm.ReferenceIndex(regs)

    found: List[Dict[str, Any]] = []
    missing: List[str] = []
    for rid in args.record_ids:
        target_cat = cat
        target_id = rid
        if ":" in rid and rid.split(":", 1)[0].lower() in CATEGORY_ALIASES:
            prefix, target_id = rid.split(":", 1)
            target_cat = resolve_category(prefix, allow_all=False, allow_info=False)

        if target_cat == "all":
            actual_cat = idx.id_to_category.get(target_id)
            if not actual_cat:
                missing.append(rid)
                continue
            rec = idx.id_to_record[target_id]
            found.append(
                project_record(actual_cat, rec, level=args.level, project_info=regs["project_info"])
            )
        else:
            rec = regs[target_cat]["records"].get(target_id)
            if not rec:
                missing.append(rid)
                continue
            found.append(
                project_record(target_cat, rec, level=args.level, project_info=regs["project_info"])
            )

    if args.json:
        print(json.dumps({"records": found, "missing": missing}, indent=2, ensure_ascii=False))
    else:
        print(format_records_output(found, level=args.level, as_json=False))
        if missing:
            print(f"MISSING: {', '.join(missing)}")
    return 0 if not missing else 2


def cmd_search(args: argparse.Namespace) -> int:
    regs = tm.load_project_registries(args.project, base_dir=args.root)
    cat = resolve_category(args.category, allow_all=True, allow_info=False)
    categories = list(tm.COLLECTION_CATEGORIES) if cat == "all" else [cat]

    queries = [q.strip() for q in (args.queries or []) if q.strip()]
    match_all = not queries or queries == ["*"]

    related_set: Optional[Set[str]] = None
    if args.related_to:
        graph = da.DependencyGraph(regs)
        graph.require_record(args.related_to)
        out_ids = {t_id for _, t_id, _ in graph.outgoing.get(args.related_to, [])}
        in_ids = {s_id for _, s_id, _ in graph.incoming.get(args.related_to, [])}
        related_set = out_ids | in_ids

    scored_matches: List[Tuple[int, str, Dict[str, Any]]] = []
    for c_name in categories:
        for rid, rec in regs[c_name]["records"].items():
            if related_set is not None and rid not in related_set:
                continue
            if match_all:
                scored_matches.append((10, c_name, rec))
                continue

            best_score = 0
            r_name = str(rec.get("name", ""))
            r_desc = str(rec.get("description", ""))
            r_path = (
                " ".join(rec.get("relevant_files") or [])
                if c_name == "functionalities"
                else str(rec.get("file_location", ""))
            )

            for q in queries:
                ql = q.lower()
                if args.exact:
                    if rid == q or rid.lower() == ql:
                        best_score = max(best_score, 100)
                    continue

                if args.field in {"id", "all"}:
                    if rid == q:
                        best_score = max(best_score, 100)
                    elif rid.lower() == ql:
                        best_score = max(best_score, 95)
                    elif ql in rid.lower():
                        best_score = max(best_score, 80)
                if args.field in {"name", "all"}:
                    if r_name.lower() == ql:
                        best_score = max(best_score, 90)
                    elif ql in r_name.lower():
                        best_score = max(best_score, 75)
                if args.field in {"path", "all"} and ql in r_path.lower():
                    best_score = max(best_score, 65)
                if args.field in {"description", "all"} and ql in r_desc.lower():
                    best_score = max(best_score, 50)

            if best_score > 0:
                scored_matches.append((best_score, c_name, rec))

    scored_matches.sort(key=lambda item: (-item[0], item[1], item[2]["id"]))
    projected = [
        project_record(c_name, rec, level=args.level, project_info=regs["project_info"])
        for _, c_name, rec in scored_matches
    ]
    print(format_records_output(projected, level=args.level, as_json=args.json))
    return 0


def cmd_related(args: argparse.Namespace) -> int:
    regs = tm.load_project_registries(args.project, base_dir=args.root)
    cat = resolve_category(args.category, allow_all=True, allow_info=False)
    graph = da.DependencyGraph(regs)
    expected = None if cat == "all" else cat
    actual_cat, _ = graph.require_record(args.record_id, expected_cat=expected)

    outgoing_ids: List[Tuple[str, str, str]] = graph.outgoing.get(args.record_id, [])
    incoming_ids: List[Tuple[str, str, str]] = graph.incoming.get(args.record_id, [])

    seen: Set[str] = set()
    outgoing_proj: List[Dict[str, Any]] = []
    for t_cat, t_id, via in outgoing_ids:
        if t_id in seen:
            continue
        seen.add(t_id)
        p = project_record(
            t_cat,
            graph.index.id_to_record[t_id],
            level=args.level,
            project_info=regs["project_info"],
        )
        p["relation"] = f"uses ({via})"
        outgoing_proj.append(p)

    incoming_proj: List[Dict[str, Any]] = []
    for s_cat, s_id, via in incoming_ids:
        p = project_record(
            s_cat,
            graph.index.id_to_record[s_id],
            level=args.level,
            project_info=regs["project_info"],
        )
        p["relation"] = f"used_by ({via})"
        incoming_proj.append(p)

    result = {
        "target": args.record_id,
        "category": actual_cat,
        "outgoing": outgoing_proj,
        "incoming": incoming_proj,
    }
    if args.json or args.level > 1:
        print(json.dumps(result, indent=2, ensure_ascii=False))
    else:
        lines = [
            f"TARGET: [{actual_cat}] {args.record_id}",
            f"OUTGOING ({len(outgoing_proj)}):",
        ]
        for r in outgoing_proj:
            loc = r.get("file_location") or ",".join(r.get("relevant_files") or [])
            lines.append(f"  -> [{r['category']}] {r['id']} @ {loc} ({r['relation']})")
        lines.append(f"INCOMING ({len(incoming_proj)}):")
        for r in incoming_proj:
            loc = r.get("file_location") or ",".join(r.get("relevant_files") or [])
            lines.append(f"  <- [{r['category']}] {r['id']} @ {loc} ({r['relation']})")
        print("\n".join(lines))
    return 0


def cmd_export(args: argparse.Namespace) -> int:
    regs = tm.load_project_registries(args.project, base_dir=args.root)
    cat = resolve_category(args.category, allow_all=True, allow_info=True)
    idx = tm.ReferenceIndex(regs)
    id_filter = set(args.ids) if args.ids else None

    exported: Dict[str, Any] = {"project": args.project, "level": args.level}
    if cat in {"project_info", "all"} and not id_filter:
        exported["project_info"] = project_record("project_info", regs["project_info"], level=args.level)

    target_cats = (
        []
        if cat == "project_info"
        else (list(tm.COLLECTION_CATEGORIES) if cat == "all" else [cat])
    )
    records_out: Dict[str, List[Dict[str, Any]]] = {}
    for c_name in target_cats:
        bucket: List[Dict[str, Any]] = []
        for rid, rec in regs[c_name]["records"].items():
            if id_filter and rid not in id_filter:
                continue
            bucket.append(
                project_record(c_name, rec, level=args.level, project_info=regs["project_info"])
            )
        if bucket:
            records_out[c_name] = bucket
    if id_filter and cat == "all":
        unknown = [i for i in id_filter if i not in idx.id_to_category]
        if unknown:
            exported["not_found"] = sorted(unknown)
    exported["registries"] = records_out

    serialized = json.dumps(exported, indent=2, ensure_ascii=False)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(serialized + "\n", encoding="utf-8")
        total = sum(len(v) for v in records_out.values())
        print(f"OPERATION: EXPORT\nPROJECT: {args.project}\nRECORDS: {total}\nOUTPUT: {args.output}")
    else:
        print(serialized)
    return 0


def cmd_register(args: argparse.Namespace) -> int:
    cat = resolve_category(args.category, allow_all=False, allow_info=False)
    payload = parse_json_input(args.data, args.data_file)

    items: List[Dict[str, Any]] = []
    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        merged = dict(payload)
        if args.id:
            merged["id"] = args.id
        if args.name:
            merged["name"] = args.name
        if args.file:
            if cat == "functionalities":
                merged.setdefault("relevant_files", [args.file])
            else:
                merged["file_location"] = args.file
        if args.description:
            merged["description"] = args.description
        if not merged.get("id"):
            raise tm.RegistryError("Record registration requires 'id' (via --id or --data JSON).")
        items = [merged]
    else:
        raise tm.RegistryError("--data must be a JSON object or array of record objects.")

    tx = tm.RegistryTransaction(
        project_id=args.project,
        operation="REGISTER",
        base_dir=args.root,
        validator_fn=rv.make_transaction_validator(strict_missing_files=not args.force),
    )
    regs = tx.begin()
    idx = tx.build_index()
    root_str = str(regs["project_info"].get("root_path") or "")

    registered_ids: List[str] = []
    for raw_item in items:
        rid = str(raw_item.get("id") or "").strip()
        if not rid:
            raise tm.RegistryError("Every record in batch registration must specify an 'id'.")
        if rid in idx.id_to_category:
            raise tm.RegistryError(
                f"Identifier '{rid}' already exists in '{idx.id_to_category[rid]}'. Use 'update' instead."
            )
        if args.force and "file_status" not in raw_item:
            # Allow pre-registering missing files explicitly when --force is supplied
            floc = raw_item.get("file_location", "")
            phys = tm.resolve_physical_path(root_str, floc) if (root_str and floc) else None
            if floc and (not phys or not phys.is_file()):
                raw_item["file_status"] = "missing"

        norm_rec = tm.normalize_record(cat, rid, raw_item, project_root=root_str)
        regs[cat]["records"][rid] = norm_rec
        idx.id_to_category[rid] = cat
        registered_ids.append(rid)

    tm.synchronize_bidirectional_relationships(regs)
    updated_counts = tx.count_modified_records()

    if args.dry_run:
        tx.validate()
        print(
            format_mutation_summary(
                "REGISTER",
                [f"CATEGORY: {cat}", f"RECORDS: {', '.join(registered_ids)}"],
                updated_counts,
                dry_run=True,
            )
        )
        return 0

    tx.commit(take_backup=True, details=f"{cat}:{','.join(registered_ids)}")
    print(
        format_mutation_summary(
            "REGISTER",
            [f"CATEGORY: {cat}", f"RECORDS: {', '.join(registered_ids)}"],
            updated_counts,
        )
    )
    return 0


def _cascade_file_path_change(
    regs: Dict[str, Dict[str, Any]],
    old_norm: str,
    new_norm: str,
    project_root: str,
    force: bool = False,
) -> List[str]:
    """Propagate a relative file path move across all 6 registries in memory."""
    affected_notes: List[str] = []
    if not old_norm or old_norm == new_norm:
        return affected_notes

    # Update project_info.entry_points
    pinfo = regs["project_info"]
    eps = pinfo.get("entry_points") or []
    if old_norm in eps:
        pinfo["entry_points"] = tm.unique_list([new_norm if p == old_norm else p for p in eps])
        affected_notes.append(f"- project_info.entry_points: {old_norm} -> {new_norm}")

    # Update all collection records referencing old_norm
    for cat in tm.COLLECTION_CATEGORIES:
        for rid, rec in regs[cat]["records"].items():
            touched = False
            if cat == "functionalities":
                rfs = rec.get("relevant_files") or []
                if old_norm in rfs:
                    rec["relevant_files"] = tm.unique_list([new_norm if p == old_norm else p for p in rfs])
                    touched = True
            else:
                if rec.get("file_location") == old_norm:
                    rec["file_location"] = new_norm
                    touched = True

            if cat == "stylesheets":
                pov = rec.get("potential_overrides") or []
                new_pov = [p.replace(old_norm, new_norm) for p in pov]
                if new_pov != pov:
                    rec["potential_overrides"] = new_pov
                    touched = True

            if touched:
                explicit_st = "missing" if force else None
                tm.refresh_record_file_metadata(cat, rec, project_root, explicit_status=explicit_st)
                affected_notes.append(f"- {cat}:{rid} path updated to '{new_norm}'")

    return affected_notes


def cmd_update(args: argparse.Namespace) -> int:
    cat = resolve_category(args.category, allow_all=True, allow_info=True)
    payload = parse_json_input(args.data, args.data_file)
    if not isinstance(payload, dict):
        raise tm.RegistryError("--data for update must be a JSON object.")

    if args.name:
        payload["name"] = args.name
    if args.description:
        payload["description"] = args.description
    if args.file:
        if cat == "functionalities":
            payload["relevant_files"] = [args.file]
        else:
            payload["file_location"] = args.file

    if not payload:
        raise tm.RegistryError("No fields provided to update.")

    tx = tm.RegistryTransaction(
        project_id=args.project,
        operation="UPDATE",
        base_dir=args.root,
        validator_fn=rv.make_transaction_validator(strict_missing_files=not args.force),
    )
    regs = tx.begin()
    root_str = str(regs["project_info"].get("root_path") or "")

    if cat == "project_info":
        regs["project_info"] = tm.build_default_project_info(
            project_id=args.project,
            root_path=payload.get("root_path") or root_str,
            name=payload.get("name") or regs["project_info"].get("name"),
            description=payload.get("description", regs["project_info"].get("description", "")),
            overrides={**regs["project_info"], **payload},
        )
        regs["project_info"]["updated_at"] = tm.utc_now_iso()
        updated_counts = tx.count_modified_records()
        tx.validate()
        if not args.dry_run:
            tx.commit(take_backup=True, details="project_info")
        print(
            format_mutation_summary(
                "UPDATE",
                [f"PROJECT: {args.project}", "TARGET: project_info"],
                updated_counts,
                dry_run=args.dry_run,
            )
        )
        return 0

    if not args.record_id:
        raise tm.RegistryError("record_id is required when updating a collection record.")

    idx = tx.build_index()
    if cat == "all":
        actual_cat = idx.id_to_category.get(args.record_id)
        if not actual_cat:
            raise tm.RegistryError(f"Record '{args.record_id}' not found.")
        cat = actual_cat

    existing = regs[cat]["records"].get(args.record_id)
    if not existing:
        raise tm.RegistryError(f"Record '{args.record_id}' not found in '{cat}'.")

    if "id" in payload and payload["id"] != args.record_id:
        raise tm.RegistryError("Use the 'rename' command to change a record's identifier.")

    old_path = existing.get("file_location", "") if cat != "functionalities" else ""
    merged_raw = copy.deepcopy(payload) if args.replace else {**copy.deepcopy(existing), **copy.deepcopy(payload)}
    if args.force and "file_status" not in payload:
        new_floc = tm.normalize_rel_path(merged_raw.get("file_location", ""))
        phys = tm.resolve_physical_path(root_str, new_floc) if (root_str and new_floc) else None
        if new_floc and (not phys or not phys.is_file()):
            merged_raw["file_status"] = "missing"

    regs[cat]["records"][args.record_id] = tm.normalize_record(
        cat, args.record_id, merged_raw, project_root=root_str
    )

    impact_notes: List[str] = []
    new_path = regs[cat]["records"][args.record_id].get("file_location", "")
    if args.cascade and old_path and new_path and old_path != new_path:
        impact_notes.extend(
            _cascade_file_path_change(regs, old_path, new_path, root_str, force=args.force)
        )

    edited_rel_fields = set(payload.keys()) & set(tm.CATEGORY_RELATION_FIELDS.get(cat, {}).keys())
    tm.synchronize_bidirectional_relationships(
        regs,
        anchor_record=(cat, args.record_id),
        edited_fields=edited_rel_fields,
    )

    updated_counts = tx.count_modified_records()
    tx.validate()
    if not args.dry_run:
        tx.commit(take_backup=True, details=f"{cat}:{args.record_id}")

    print(
        format_mutation_summary(
            "UPDATE",
            [f"CATEGORY: {cat}", f"RECORD: {args.record_id}"],
            updated_counts,
            dry_run=args.dry_run,
            impact_lines=impact_notes or None,
        )
    )
    return 0


def cmd_move_file(args: argparse.Namespace) -> int:
    old_norm = tm.normalize_rel_path(args.old_path)
    new_norm = tm.normalize_rel_path(args.new_path)
    if not old_norm or not new_norm:
        raise tm.RegistryError("Both old_path and new_path must be valid relative paths.")

    tx = tm.RegistryTransaction(
        project_id=args.project,
        operation="MOVE_FILE",
        base_dir=args.root,
        validator_fn=rv.make_transaction_validator(strict_missing_files=not args.force),
    )
    regs = tx.begin()
    root_str = str(regs["project_info"].get("root_path") or "")

    impact_notes = _cascade_file_path_change(regs, old_norm, new_norm, root_str, force=args.force)
    if not impact_notes:
        raise tm.RegistryError(f"No registry records reference path '{old_norm}'.")

    updated_counts = tx.count_modified_records()
    tx.validate()
    if not args.dry_run:
        tx.commit(take_backup=True, details=f"{old_norm}->{new_norm}")

    print(
        format_mutation_summary(
            "MOVE_FILE",
            [f"OLD_PATH: {old_norm}", f"NEW_PATH: {new_norm}"],
            updated_counts,
            dry_run=args.dry_run,
            impact_lines=impact_notes,
        )
    )
    return 0


def cmd_rename(args: argparse.Namespace) -> int:
    # Support both:
    #   rename <project> <category> <old_id> <new_id>
    #   rename <project> <old_id> <new_id>
    if len(args.targets) == 3:
        cat_filter = resolve_category(args.targets[0], allow_all=True, allow_info=False)
        old_id, new_id = args.targets[1], args.targets[2]
    elif len(args.targets) == 2:
        cat_filter = "all"
        old_id, new_id = args.targets[0], args.targets[1]
    else:
        raise tm.RegistryError("Usage: rename <project> [category] <old_id> <new_id>")

    tm.validate_record_id(new_id)
    if old_id == new_id:
        raise tm.RegistryError("old_id and new_id are identical.")

    tx = tm.RegistryTransaction(
        project_id=args.project,
        operation="RENAME",
        base_dir=args.root,
        validator_fn=rv.make_transaction_validator(strict_missing_files=not args.force),
    )
    regs = tx.begin()
    idx = tx.build_index()

    actual_cat = idx.id_to_category.get(old_id)
    if not actual_cat:
        raise tm.RegistryError(f"Record '{old_id}' does not exist in project '{args.project}'.")
    if cat_filter != "all" and actual_cat != cat_filter:
        raise tm.RegistryError(f"Record '{old_id}' belongs to '{actual_cat}', not '{cat_filter}'.")
    if new_id in idx.id_to_category:
        raise tm.RegistryError(
            f"Target identifier '{new_id}' already exists in '{idx.id_to_category[new_id]}'."
        )

    incoming = idx.incoming_refs.get(old_id, [])
    if incoming and args.no_cascade:
        refs_str = ", ".join(f"{c}:{rid}.{fld}" for c, rid, fld in incoming)
        raise tm.RegistryError(
            f"Cannot rename '{old_id}' with --no-cascade; referenced by: {refs_str}"
        )

    # 1. Re-key primary record in deterministic dictionary position
    old_records = regs[actual_cat]["records"]
    reordered: Dict[str, Any] = {}
    target_rec = copy.deepcopy(old_records[old_id])
    target_rec["id"] = new_id
    if args.new_name:
        target_rec["name"] = args.new_name
    elif target_rec.get("name") == old_id:
        target_rec["name"] = new_id

    root_str = str(regs["project_info"].get("root_path") or "")
    old_file_path = target_rec.get("file_location", "") if actual_cat != "functionalities" else ""

    if args.new_file:
        norm_new_file = tm.normalize_rel_path(args.new_file)
        if actual_cat == "functionalities":
            rfs = target_rec.get("relevant_files") or []
            target_rec["relevant_files"] = [norm_new_file] + rfs[1:] if rfs else [norm_new_file]
        else:
            target_rec["file_location"] = norm_new_file
        tm.refresh_record_file_metadata(
            actual_cat,
            target_rec,
            root_str,
            explicit_status="missing" if args.force else None,
        )

    for k, v in old_records.items():
        if k == old_id:
            reordered[new_id] = target_rec
        else:
            reordered[k] = v
    regs[actual_cat]["records"] = reordered

    # 2. Cascade identifier replacement across ALL 5 collection registries in memory
    for cat in tm.COLLECTION_CATEGORIES:
        rel_fields = tm.CATEGORY_RELATION_FIELDS.get(cat, {})
        for rid, rec in regs[cat]["records"].items():
            for fld in rel_fields:
                cur_list = rec.get(fld)
                if isinstance(cur_list, list) and old_id in cur_list:
                    rec[fld] = tm.unique_list([new_id if x == old_id else x for x in cur_list])

    if args.new_file and old_file_path:
        _cascade_file_path_change(
            regs,
            old_file_path,
            tm.normalize_rel_path(args.new_file),
            root_str,
            force=args.force,
        )

    tm.synchronize_bidirectional_relationships(regs)
    updated_counts = tx.count_modified_records()
    tx.validate()

    if not args.dry_run:
        tx.commit(take_backup=True, details=f"{actual_cat}:{old_id}->{new_id}")

    print(
        format_mutation_summary(
            "RENAME",
            [f"OLD: {old_id}", f"NEW: {new_id}"],
            updated_counts,
            dry_run=args.dry_run,
        )
    )
    return 0


def cmd_delete(args: argparse.Namespace) -> int:
    cat_filter = resolve_category(args.category, allow_all=True, allow_info=False)
    tx = tm.RegistryTransaction(
        project_id=args.project,
        operation="DELETE",
        base_dir=args.root,
        validator_fn=rv.make_transaction_validator(strict_missing_files=True),
    )
    regs = tx.begin()
    idx = tx.build_index()

    actual_cat = idx.id_to_category.get(args.record_id)
    if not actual_cat:
        raise tm.RegistryError(f"Record '{args.record_id}' not found in project '{args.project}'.")
    if cat_filter != "all" and actual_cat != cat_filter:
        raise tm.RegistryError(
            f"Record '{args.record_id}' belongs to '{actual_cat}', not '{cat_filter}'."
        )

    graph = da.DependencyGraph(regs)
    incoming = graph.incoming.get(args.record_id, [])
    outgoing = graph.outgoing.get(args.record_id, [])
    all_raw_refs = idx.incoming_refs.get(args.record_id, [])

    rec = regs[actual_cat]["records"][args.record_id]
    phys_loc = (
        ",".join(rec.get("relevant_files") or [])
        if actual_cat == "functionalities"
        else rec.get("file_location", "")
    )

    impact_lines = [
        f"- Target: [{actual_cat}] {args.record_id} (physical file '{phys_loc}' will NOT be deleted)",
        f"- Incoming dependents ({len(incoming)}): "
        + (", ".join(f"{c}:{i}" for c, i, _ in incoming) if incoming else "none"),
        f"- Outgoing dependencies ({len(outgoing)}): "
        + (", ".join(f"{c}:{i}" for c, i, _ in outgoing) if outgoing else "none"),
        f"- Total reference fields to clean: {len(all_raw_refs)}",
    ]

    # Block deletion of depended-upon records unless --cascade or --force is passed (or --dry-run)
    if incoming and not (args.cascade or args.force or args.dry_run):
        print(
            f"OPERATION: DELETE\nTARGET: {args.record_id}\nSTATUS: BLOCKED "
            f"(record has {len(incoming)} incoming dependent(s); use --cascade or --force)"
        )
        print("\nIMPACT:\n" + "\n".join(impact_lines))
        return 2

    # Apply removal + reference resolution in memory
    del regs[actual_cat]["records"][args.record_id]
    for cat in tm.COLLECTION_CATEGORIES:
        rel_fields = tm.CATEGORY_RELATION_FIELDS.get(cat, {})
        for _, other_rec in regs[cat]["records"].items():
            for fld in rel_fields:
                cur_list = other_rec.get(fld)
                if isinstance(cur_list, list) and args.record_id in cur_list:
                    other_rec[fld] = [x for x in cur_list if x != args.record_id]

    tm.synchronize_bidirectional_relationships(regs)
    updated_counts = tx.count_modified_records()
    tx.validate()

    if args.dry_run:
        print(
            format_mutation_summary(
                "DELETE",
                [f"CATEGORY: {actual_cat}", f"RECORD: {args.record_id}"],
                updated_counts,
                dry_run=True,
                impact_lines=impact_lines,
            )
        )
        return 0

    if not confirm_destructive(
        f"Delete registry record '{args.record_id}' from '{actual_cat}' (affecting {len(all_raw_refs)} reference(s))?",
        args.yes,
    ):
        print(
            f"OPERATION: DELETE\nTARGET: {args.record_id}\n"
            f"STATUS: ABORTED (confirmation required; pass --yes to confirm)"
        )
        print("\nIMPACT:\n" + "\n".join(impact_lines))
        return 2

    tx.commit(take_backup=True, details=f"{actual_cat}:{args.record_id}")
    print(
        format_mutation_summary(
            "DELETE",
            [
                f"CATEGORY: {actual_cat}",
                f"RECORD: {args.record_id}",
                "PHYSICAL_FILES: UNTOUCHED",
            ],
            updated_counts,
            impact_lines=impact_lines,
        )
    )
    return 0


def _mutate_relationship(args: argparse.Namespace, adding: bool) -> int:
    tx = tm.RegistryTransaction(
        project_id=args.project,
        operation="ADD_RELATIONSHIP" if adding else "REMOVE_RELATIONSHIP",
        base_dir=args.root,
        validator_fn=rv.make_transaction_validator(strict_missing_files=not args.force),
    )
    regs = tx.begin()
    idx = tx.build_index()

    cat_filter = resolve_category(args.category, allow_all=True, allow_info=False)
    actual_cat = idx.id_to_category.get(args.source_id)
    if not actual_cat:
        raise tm.RegistryError(f"Source record '{args.source_id}' not found.")
    if cat_filter != "all" and actual_cat != cat_filter:
        raise tm.RegistryError(f"Record '{args.source_id}' belongs to '{actual_cat}', not '{cat_filter}'.")

    valid_fields = tm.CATEGORY_RELATION_FIELDS.get(actual_cat, {})
    if args.relation_field not in valid_fields:
        raise tm.RegistryError(
            f"Invalid relation field '{args.relation_field}' for '{actual_cat}'. "
            f"Valid fields: {', '.join(valid_fields.keys())}"
        )

    rec = regs[actual_cat]["records"][args.source_id]
    cur = tm.unique_list(rec.get(args.relation_field))
    if adding:
        for tid in args.target_ids:
            if tid not in cur:
                cur.append(tid)
    else:
        remove_set = set(args.target_ids)
        cur = [x for x in cur if x not in remove_set]
    rec[args.relation_field] = cur

    tm.synchronize_bidirectional_relationships(
        regs,
        anchor_record=(actual_cat, args.source_id),
        edited_fields={args.relation_field},
    )
    updated_counts = tx.count_modified_records()
    tx.validate()

    if not args.dry_run:
        tx.commit(
            take_backup=True,
            details=f"{actual_cat}:{args.source_id}.{args.relation_field} ({','.join(args.target_ids)})",
        )

    op_label = "ADD_RELATIONSHIP" if adding else "REMOVE_RELATIONSHIP"
    print(
        format_mutation_summary(
            op_label,
            [
                f"SOURCE: [{actual_cat}] {args.source_id}",
                f"FIELD: {args.relation_field}",
                f"TARGETS: {', '.join(args.target_ids)}",
            ],
            updated_counts,
            dry_run=args.dry_run,
        )
    )
    return 0


# ---------------------------------------------------------------------------
# CLI Argument Builder
# ---------------------------------------------------------------------------


def _build_cli() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Project Intelligence Central Registry Manager"
    )
    parser.add_argument("--root", type=Path, default=None, help="Override ProjectIntelligence root")
    sub = parser.add_subparsers(dest="command", required=True)

    # list-projects
    p_lp = sub.add_parser("list-projects", help="List all registered projects")
    p_lp.add_argument("--json", action="store_true", help="Output JSON")

    # create-project
    p_cp = sub.add_parser("create-project", help="Initialize a new project registry")
    p_cp.add_argument("project", help="Unique project identifier (e.g. Project_A)")
    p_cp.add_argument("--root-path", default=None, help="Actual project source code root directory")
    p_cp.add_argument("--name", default=None, help="Human-readable project name")
    p_cp.add_argument("--description", default="", help="Compact project description")
    p_cp.add_argument("--data", default=None, help="JSON string, @file.json, or '-' for stdin")
    p_cp.add_argument("--data-file", type=Path, default=None, help="Path to JSON payload file")
    p_cp.add_argument("--scan", action="store_true", help="Immediately scan project files after creation")
    p_cp.add_argument("--force", action="store_true", help="Allow registering non-existent root_path")

    # delete-project
    p_dp = sub.add_parser("delete-project", help="Delete a project registry (never deletes source files)")
    p_dp.add_argument("project", help="Project identifier")
    p_dp.add_argument("--dry-run", action="store_true", help="Preview impact without deleting")
    p_dp.add_argument("--yes", "-y", "--confirm", dest="yes", action="store_true", help="Confirm deletion")

    # get
    p_get = sub.add_parser("get", help="Retrieve a single record at retrieval level 1..4")
    p_get.add_argument("project", help="Project identifier")
    p_get.add_argument("category", help="Registry category (pages, components, ..., project_info, all)")
    p_get.add_argument("record_id", nargs="?", default=None, help="Record identifier")
    p_get.add_argument("--level", type=int, choices=(1, 2, 3, 4), default=1, help="Detail level (default: 1)")
    p_get.add_argument("--json", action="store_true", help="Output pure JSON")

    # batch-get
    p_bg = sub.add_parser("batch-get", help="Retrieve multiple records in one execution")
    p_bg.add_argument("project", help="Project identifier")
    p_bg.add_argument("category", help="Registry category or 'all'")
    p_bg.add_argument("record_ids", nargs="+", help="Record identifiers (or category:id)")
    p_bg.add_argument("--level", type=int, choices=(1, 2, 3, 4), default=1, help="Detail level (default: 1)")
    p_bg.add_argument("--json", action="store_true", help="Output pure JSON")

    # search
    p_sr = sub.add_parser("search", help="Compact search across one or all registries")
    p_sr.add_argument("project", help="Project identifier")
    p_sr.add_argument("category", help="Category filter (pages, components, ..., or 'all')")
    p_sr.add_argument("queries", nargs="*", help="Search query term(s) (omit or '*' to list category)")
    p_sr.add_argument("--level", type=int, choices=(1, 2, 3, 4), default=1, help="Detail level (default: 1)")
    p_sr.add_argument(
        "--field",
        choices=("id", "name", "description", "path", "all"),
        default="all",
        help="Restrict search to a specific field",
    )
    p_sr.add_argument("--exact", action="store_true", help="Exact identifier match only")
    p_sr.add_argument("--related-to", default=None, help="Filter to records directly related to ID")
    p_sr.add_argument("--json", action="store_true", help="Output pure JSON")

    # related
    p_rel = sub.add_parser("related", help="Retrieve records directly related to a target record")
    p_rel.add_argument("project", help="Project identifier")
    p_rel.add_argument("category", help="Registry category or 'all'")
    p_rel.add_argument("record_id", help="Target record identifier")
    p_rel.add_argument("--level", type=int, choices=(1, 2, 3, 4), default=1, help="Detail level (default: 1)")
    p_rel.add_argument("--json", action="store_true", help="Output pure JSON")

    # export
    p_ex = sub.add_parser("export", help="Export selected records or categories")
    p_ex.add_argument("project", help="Project identifier")
    p_ex.add_argument("--category", default="all", help="Category filter (default: all)")
    p_ex.add_argument("--ids", nargs="*", default=None, help="Specific record identifiers to export")
    p_ex.add_argument("--level", type=int, choices=(1, 2, 3, 4), default=4, help="Detail level (default: 4)")
    p_ex.add_argument("--output", type=Path, default=None, help="Optional destination JSON file")

    # register
    p_reg = sub.add_parser("register", help="Register one or more new records")
    p_reg.add_argument("project", help="Project identifier")
    p_reg.add_argument("category", help="Target registry category")
    p_reg.add_argument("--id", default=None, help="Record identifier")
    p_reg.add_argument("--name", default=None, help="Record display name")
    p_reg.add_argument("--file", default=None, help="Project-relative file path")
    p_reg.add_argument("--description", default=None, help="Record description")
    p_reg.add_argument("--data", default=None, help="JSON string, @file.json, or '-' for stdin")
    p_reg.add_argument("--data-file", type=Path, default=None, help="Path to JSON payload file")
    p_reg.add_argument("--dry-run", action="store_true", help="Validate without committing")
    p_reg.add_argument("--force", action="store_true", help="Allow missing physical source file")

    # update
    p_upd = sub.add_parser("update", help="Update an existing record or project_info")
    p_upd.add_argument("project", help="Project identifier")
    p_upd.add_argument("category", help="Registry category (or 'all' / 'project_info')")
    p_upd.add_argument("record_id", nargs="?", default=None, help="Record identifier")
    p_upd.add_argument("--name", default=None, help="Updated name")
    p_upd.add_argument("--file", default=None, help="Updated relative file path")
    p_upd.add_argument("--description", default=None, help="Updated description")
    p_upd.add_argument("--data", default=None, help="JSON string, @file.json, or '-' for stdin")
    p_upd.add_argument("--data-file", type=Path, default=None, help="Path to JSON payload file")
    p_upd.add_argument("--replace", action="store_true", help="Replace record fields instead of merging")
    p_upd.add_argument("--cascade", action="store_true", help="Cascade file path updates across registries")
    p_upd.add_argument("--dry-run", action="store_true", help="Preview update without committing")
    p_upd.add_argument("--force", action="store_true", help="Allow missing physical source file")

    # rename
    p_ren = sub.add_parser("rename", help="Cascading rename of a record across all six registries")
    p_ren.add_argument("project", help="Project identifier")
    p_ren.add_argument(
        "targets",
        nargs="+",
        help="[category] <old_id> <new_id>",
    )
    p_ren.add_argument("--new-name", default=None, help="Optional new display name")
    p_ren.add_argument("--new-file", default=None, help="Optional new relative file path")
    p_ren.add_argument("--cascade", action="store_true", help="Cascade across all registries (default)")
    p_ren.add_argument("--no-cascade", action="store_true", help="Block if incoming references exist")
    p_ren.add_argument("--dry-run", action="store_true", help="Preview impact without committing")
    p_ren.add_argument("--force", action="store_true", help="Allow missing physical file on --new-file")

    # move-file
    p_mv = sub.add_parser("move-file", help="Cascade a moved file path across all registries")
    p_mv.add_argument("project", help="Project identifier")
    p_mv.add_argument("old_path", help="Previous relative file path")
    p_mv.add_argument("new_path", help="New relative file path")
    p_mv.add_argument("--cascade", action="store_true", help="Cascade across all registries (default)")
    p_mv.add_argument("--dry-run", action="store_true", help="Preview changes without committing")
    p_mv.add_argument("--force", action="store_true", help="Allow missing physical target file")

    # delete
    p_del = sub.add_parser("delete", help="Delete a registry record safely (never deletes source files)")
    p_del.add_argument("project", help="Project identifier")
    p_del.add_argument("category", help="Registry category or 'all'")
    p_del.add_argument("record_id", help="Record identifier to delete")
    p_del.add_argument("--cascade", action="store_true", help="Automatically resolve incoming references")
    p_del.add_argument("--force", action="store_true", help="Authorize deletion when dependents exist")
    p_del.add_argument("--dry-run", action="store_true", help="Show impact report without modifying")
    p_del.add_argument("--yes", "-y", "--confirm", dest="yes", action="store_true", help="Confirm deletion")

    # add-rel & remove-rel
    for cmd_name, help_text in (
        ("add-rel", "Register bidirectional relationship(s) between records"),
        ("remove-rel", "Remove bidirectional relationship(s) between records"),
    ):
        p_r = sub.add_parser(cmd_name, help=help_text)
        p_r.add_argument("project", help="Project identifier")
        p_r.add_argument("category", help="Source category or 'all'")
        p_r.add_argument("source_id", help="Source record identifier")
        p_r.add_argument("relation_field", help="Relationship field on source record")
        p_r.add_argument("target_ids", nargs="+", help="One or more target record identifiers")
        p_r.add_argument("--dry-run", action="store_true", help="Preview without committing")
        p_r.add_argument("--force", action="store_true", help="Bypass strict missing-file check on peers")

    # Convenience central commands delegating to validator & scanner
    p_val = sub.add_parser("validate", help="Validate registry consistency")
    p_val.add_argument("project", help="Project identifier")
    p_val.add_argument("--no-unregistered", action="store_true", help="Skip unregistered file check")
    p_val.add_argument("--no-imports", action="store_true", help="Skip source import dependency check")
    p_val.add_argument("--json", action="store_true", help="Output JSON report")

    p_sc = sub.add_parser("scan", help="Synchronize registries with project filesystem")
    p_sc.add_argument("project", help="Project identifier")
    sc_mode = p_sc.add_mutually_exclusive_group()
    sc_mode.add_argument("--incremental", action="store_true", help="Incremental hash-based scan (default)")
    sc_mode.add_argument("--full", action="store_true", help="Full structural rescan")
    sc_mode.add_argument("--discover", action="store_true", help="Read-only discovery report")
    p_sc.add_argument("--dry-run", action="store_true", help="Preview without committing")
    p_sc.add_argument("--json", action="store_true", help="Output JSON report")

    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = _build_cli()
    args = parser.parse_args(argv)
    try:
        if args.command == "list-projects":
            return cmd_list_projects(args.root, args.json)
        if args.command == "create-project":
            return cmd_create_project(args)
        if args.command == "delete-project":
            return cmd_delete_project(args)
        if args.command == "get":
            return cmd_get(args)
        if args.command == "batch-get":
            return cmd_batch_get(args)
        if args.command == "search":
            return cmd_search(args)
        if args.command == "related":
            return cmd_related(args)
        if args.command == "export":
            return cmd_export(args)
        if args.command == "register":
            return cmd_register(args)
        if args.command == "update":
            return cmd_update(args)
        if args.command == "rename":
            return cmd_rename(args)
        if args.command == "move-file":
            return cmd_move_file(args)
        if args.command == "delete":
            return cmd_delete(args)
        if args.command == "add-rel":
            return _mutate_relationship(args, adding=True)
        if args.command == "remove-rel":
            return _mutate_relationship(args, adding=False)
        if args.command == "validate":
            rep = rv.validate_project_on_disk(
                args.project,
                base_dir=args.root,
                check_unregistered=not args.no_unregistered,
                check_source_imports=not args.no_imports,
            )
            print(rv.format_validation_report(rep, as_json=args.json))
            return 0 if rep["valid"] else 2
        if args.command == "scan":
            mode = "discover" if args.discover else ("full" if args.full else "incremental")
            res = ps.scan_project(
                project_id=args.project,
                base_dir=args.root,
                mode=mode,
                dry_run=args.dry_run,
            )
            print(ps.format_scan_report(res, as_json=args.json))
            return 0
        raise tm.RegistryError(f"Unhandled command '{args.command}'")
    except tm.RegistryError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
