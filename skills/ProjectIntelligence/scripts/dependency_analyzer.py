#!/usr/bin/env python3
"""Dependency Analyzer for Project Intelligence.

Analyzes directed and peer relationships across registered project records without
requiring AI agents to load entire JSON registries into context.

Supports:
- Direct dependency lookup (what X uses/depends on)
- Reverse dependency lookup (what uses/depends on X)
- Transitive dependency lookup (outgoing, incoming, or both with cycle safety)
- Page impact analysis
- Component impact analysis
- Stylesheet impact analysis
- Functionality impact analysis
- Asset usage lookup
"""

from __future__ import annotations

import argparse
import collections
import json
import sys
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import transaction_manager as tm  # noqa: E402

# Directed "uses / depends on" fields (A -> B means A depends on B)
FORWARD_DEPENDENCY_FIELDS: Dict[str, Tuple[str, ...]] = {
    "pages": (
        "components_used",
        "functionalities_used",
        "stylesheets_used",
        "assets_used",
        "dependencies",
    ),
    "components": (
        "child_components",
        "functionalities_used",
        "associated_stylesheets",
        "assets_used",
        "dependencies",
    ),
    "functionalities": ("dependencies",),
    "stylesheets": ("related_stylesheets",),
    "assets": (),
}

# Directed "used by / depended on by" reverse fields (B <- A means A uses B)
REVERSE_DEPENDENT_FIELDS: Dict[str, Tuple[str, ...]] = {
    "pages": ("pages_depending_on_it",),
    "components": ("components_depending_on_it", "pages_using_it"),
    "functionalities": ("functionalities_depending_on_it", "pages_using_it", "components_using_it"),
    "stylesheets": ("components_affected", "pages_affected", "related_stylesheets"),
    "assets": ("components_using_it", "pages_using_it"),
}


class DependencyGraph:
    """Directed dependency graph built in memory from a project's registries."""

    def __init__(self, registries: Dict[str, Dict[str, Any]]) -> None:
        self.registries = registries
        self.index = tm.ReferenceIndex(registries)
        # node_id -> ordered list of (target_cat, target_id, via_field)
        self.outgoing: Dict[str, List[Tuple[str, str, str]]] = {
            rid: [] for rid in self.index.id_to_category
        }
        # node_id -> ordered list of (source_cat, source_id, via_field)
        self.incoming: Dict[str, List[Tuple[str, str, str]]] = {
            rid: [] for rid in self.index.id_to_category
        }
        self.external_deps: Dict[str, List[str]] = {}
        self._build()

    def _build(self) -> None:
        seen_out: Dict[str, Set[str]] = {rid: set() for rid in self.index.id_to_category}
        seen_in: Dict[str, Set[str]] = {rid: set() for rid in self.index.id_to_category}

        for cat in tm.COLLECTION_CATEGORIES:
            records = self.registries.get(cat, {}).get("records", {})
            for rec_id, rec in records.items():
                ext_list = list(rec.get("external_dependencies") or [])
                for f_name in FORWARD_DEPENDENCY_FIELDS.get(cat, ()):
                    for target in rec.get(f_name) or []:
                        if isinstance(target, str) and target.startswith("ext:"):
                            pkg = target[4:]
                            if pkg and pkg not in ext_list:
                                ext_list.append(pkg)
                            continue
                        t_cat = self.index.id_to_category.get(target)
                        if not t_cat or target == rec_id:
                            continue
                        if target not in seen_out[rec_id]:
                            seen_out[rec_id].add(target)
                            self.outgoing[rec_id].append((t_cat, target, f_name))
                        # Note: related_stylesheets is symmetric peer; keep incoming strictly for dependents
                        if f_name != "related_stylesheets" and rec_id not in seen_in[target]:
                            seen_in[target].add(rec_id)
                            self.incoming[target].append((cat, rec_id, f_name))

                # Also fold explicit reverse fields in case any asymmetric state exists before sync
                for r_field in REVERSE_DEPENDENT_FIELDS.get(cat, ()):
                    if r_field == "related_stylesheets":
                        continue
                    for caller_id in rec.get(r_field) or []:
                        c_cat = self.index.id_to_category.get(caller_id)
                        if not c_cat or caller_id == rec_id:
                            continue
                        if caller_id not in seen_in[rec_id]:
                            seen_in[rec_id].add(caller_id)
                            self.incoming[rec_id].append((c_cat, caller_id, r_field))
                        if rec_id not in seen_out[caller_id]:
                            seen_out[caller_id].add(rec_id)
                            self.outgoing[caller_id].append((cat, rec_id, r_field))

                if ext_list:
                    self.external_deps[rec_id] = ext_list

    def require_record(self, record_id: str, expected_cat: Optional[str] = None) -> Tuple[str, Dict[str, Any]]:
        cat = self.index.id_to_category.get(record_id)
        if not cat:
            raise tm.RegistryError(f"Record '{record_id}' does not exist in any registry.")
        if expected_cat and cat != expected_cat:
            raise tm.RegistryError(
                f"Record '{record_id}' belongs to '{cat}', expected '{expected_cat}'."
            )
        return cat, self.index.id_to_record[record_id]

    def record_brief(self, record_id: str) -> Dict[str, Any]:
        cat = self.index.id_to_category.get(record_id, "unknown")
        rec = self.index.id_to_record.get(record_id, {})
        loc = (
            rec.get("relevant_files", [])
            if cat == "functionalities"
            else rec.get("file_location", "")
        )
        return {
            "id": record_id,
            "category": cat,
            "file": loc,
        }

    def direct_dependencies(self, record_id: str) -> Dict[str, Any]:
        cat, _ = self.require_record(record_id)
        grouped: Dict[str, List[str]] = {}
        for t_cat, t_id, _ in self.outgoing.get(record_id, []):
            grouped.setdefault(t_cat, []).append(t_id)
        result: Dict[str, Any] = {
            "target": record_id,
            "category": cat,
            "direct_dependencies": grouped,
        }
        if record_id in self.external_deps:
            result["external_dependencies"] = self.external_deps[record_id]
        return result

    def reverse_dependencies(self, record_id: str) -> Dict[str, Any]:
        cat, _ = self.require_record(record_id)
        grouped: Dict[str, List[str]] = {}
        for s_cat, s_id, _ in self.incoming.get(record_id, []):
            grouped.setdefault(s_cat, []).append(s_id)
        return {
            "target": record_id,
            "category": cat,
            "reverse_dependents": grouped,
        }

    def bfs_walk(
        self,
        start_id: str,
        direction: str = "outgoing",
        max_depth: int = 10,
    ) -> List[Dict[str, Any]]:
        """Cycle-safe BFS returning reachable records with shortest hop depth."""
        self.require_record(start_id)
        visited: Set[str] = {start_id}
        queue: Deque[Tuple[str, int]] = collections.deque([(start_id, 0)])
        discovered: List[Dict[str, Any]] = []

        while queue:
            curr_id, depth = queue.popleft()
            if depth >= max_depth:
                continue
            neighbors = (
                self.outgoing.get(curr_id, [])
                if direction == "outgoing"
                else self.incoming.get(curr_id, [])
            )
            for n_cat, n_id, via in neighbors:
                if n_id in visited:
                    continue
                visited.add(n_id)
                next_depth = depth + 1
                brief = self.record_brief(n_id)
                brief["depth"] = next_depth
                brief["via"] = f"{curr_id}.{via}"
                discovered.append(brief)
                queue.append((n_id, next_depth))
        return discovered

    def transitive_dependencies(
        self,
        record_id: str,
        direction: str = "outgoing",
        max_depth: int = 10,
    ) -> Dict[str, Any]:
        cat, _ = self.require_record(record_id)
        out: Dict[str, Any] = {
            "target": record_id,
            "category": cat,
            "direction": direction,
        }
        if direction in {"outgoing", "both"}:
            out["transitive_outgoing"] = self.bfs_walk(record_id, "outgoing", max_depth=max_depth)
        if direction in {"incoming", "both"}:
            out["transitive_incoming"] = self.bfs_walk(record_id, "incoming", max_depth=max_depth)
        return out

    def page_impact(self, page_id: str) -> Dict[str, Any]:
        _, page_rec = self.require_record(page_id, expected_cat="pages")
        reachable = self.bfs_walk(page_id, direction="outgoing")
        by_cat: Dict[str, List[str]] = {c: [] for c in tm.COLLECTION_CATEGORIES}
        files_to_inspect: List[str] = [page_rec.get("file_location", "")]
        for item in reachable:
            by_cat[item["category"]].append(item["id"])
            f_val = item["file"]
            if isinstance(f_val, list):
                files_to_inspect.extend(f_val)
            elif f_val:
                files_to_inspect.append(f_val)
        return {
            "analysis": "PAGE_IMPACT",
            "page": page_id,
            "file_location": page_rec.get("file_location", ""),
            "direct_components": page_rec.get("components_used", []),
            "all_dependencies_by_category": {k: v for k, v in by_cat.items() if v},
            "relevant_files": tm.unique_list(files_to_inspect),
        }

    def component_impact(self, component_id: str) -> Dict[str, Any]:
        _, comp_rec = self.require_record(component_id, expected_cat="components")
        upstream = self.bfs_walk(component_id, direction="incoming")
        downstream = self.bfs_walk(component_id, direction="outgoing")

        affected_components = [x["id"] for x in upstream if x["category"] == "components"]
        affected_pages = [x["id"] for x in upstream if x["category"] == "pages"]
        child_tree = [x["id"] for x in downstream if x["category"] == "components"]

        return {
            "analysis": "COMPONENT_IMPACT",
            "component": component_id,
            "file_location": comp_rec.get("file_location", ""),
            "direct_dependents": {
                "components": comp_rec.get("components_depending_on_it", []),
                "pages": comp_rec.get("pages_using_it", []),
            },
            "transitive_affected_components": affected_components,
            "transitive_affected_pages": affected_pages,
            "transitive_child_components": child_tree,
            "associated_stylesheets": comp_rec.get("associated_stylesheets", []),
            "functionalities_used": comp_rec.get("functionalities_used", []),
            "assets_used": comp_rec.get("assets_used", []),
        }

    def stylesheet_impact(self, stylesheet_id: str) -> Dict[str, Any]:
        _, style_rec = self.require_record(stylesheet_id, expected_cat="stylesheets")
        upstream = self.bfs_walk(stylesheet_id, direction="incoming")
        direct_comps = style_rec.get("components_affected", [])
        direct_pages = style_rec.get("pages_affected", [])

        # Also walk related_stylesheets to see cascade surface
        related_styles = style_rec.get("related_stylesheets", [])
        transitive_comps = tm.unique_list(
            direct_comps + [x["id"] for x in upstream if x["category"] == "components"]
        )
        transitive_pages = tm.unique_list(
            direct_pages + [x["id"] for x in upstream if x["category"] == "pages"]
        )
        return {
            "analysis": "STYLESHEET_IMPACT",
            "stylesheet": stylesheet_id,
            "file_location": style_rec.get("file_location", ""),
            "styling_methodology": style_rec.get("styling_methodology", ""),
            "directly_affected_components": direct_comps,
            "directly_affected_pages": direct_pages,
            "transitively_affected_components": transitive_comps,
            "transitively_affected_pages": transitive_pages,
            "related_stylesheets": related_styles,
            "css_variables": style_rec.get("css_variables", []),
            "potential_overrides": style_rec.get("potential_overrides", []),
        }

    def functionality_impact(self, functionality_id: str) -> Dict[str, Any]:
        _, func_rec = self.require_record(functionality_id, expected_cat="functionalities")
        upstream = self.bfs_walk(functionality_id, direction="incoming")
        return {
            "analysis": "FUNCTIONALITY_IMPACT",
            "functionality": functionality_id,
            "type": func_rec.get("type", ""),
            "relevant_files": func_rec.get("relevant_files", []),
            "api_endpoints": func_rec.get("api_endpoints", []),
            "database_entities": func_rec.get("database_entities", []),
            "direct_users": {
                "functionalities": func_rec.get("functionalities_depending_on_it", []),
                "components": func_rec.get("components_using_it", []),
                "pages": func_rec.get("pages_using_it", []),
            },
            "transitive_affected_functionalities": [
                x["id"] for x in upstream if x["category"] == "functionalities"
            ],
            "transitive_affected_components": [
                x["id"] for x in upstream if x["category"] == "components"
            ],
            "transitive_affected_pages": [
                x["id"] for x in upstream if x["category"] == "pages"
            ],
        }

    def asset_usage(self, asset_id: str) -> Dict[str, Any]:
        _, asset_rec = self.require_record(asset_id, expected_cat="assets")
        upstream = self.bfs_walk(asset_id, direction="incoming")
        return {
            "analysis": "ASSET_USAGE",
            "asset": asset_id,
            "asset_type": asset_rec.get("asset_type", ""),
            "file_location": asset_rec.get("file_location", ""),
            "direct_components": asset_rec.get("components_using_it", []),
            "direct_pages": asset_rec.get("pages_using_it", []),
            "transitive_affected_pages": tm.unique_list(
                list(asset_rec.get("pages_using_it") or [])
                + [x["id"] for x in upstream if x["category"] == "pages"]
            ),
        }

    def find_circular_dependencies(self, max_cycles: int = 200) -> List[List[str]]:
        """Detect directed dependency cycles using iterative DFS (skipping related_stylesheets)."""
        adj: Dict[str, List[str]] = {}
        rev: Dict[str, List[str]] = {}
        for u in sorted(self.outgoing.keys()):
            targets = sorted({
                t_id for _, t_id, via in self.outgoing.get(u, [])
                if via != "related_stylesheets" and t_id != u
            })
            if targets:
                adj[u] = targets
                for t in targets:
                    rev.setdefault(t, []).append(u)

        cycles: List[List[str]] = []
        seen_keys: Set[Tuple[str, ...]] = set()

        for start in sorted(adj.keys()):
            if len(cycles) >= max_cycles:
                break
            preds = [p for p in rev.get(start, ()) if p > start]
            if not preds:
                continue
            can_reach_start: Set[str] = set(preds)
            q: Deque[str] = collections.deque(preds)
            while q:
                curr = q.popleft()
                for p in rev.get(curr, ()):
                    if p > start and p not in can_reach_start:
                        can_reach_start.add(p)
                        q.append(p)

            path: List[str] = [start]
            on_path: Set[str] = {start}
            stack: List[Tuple[str, int]] = [(start, 0)]

            while stack and len(cycles) < max_cycles:
                node, idx = stack[-1]
                neighbors = adj.get(node, ())
                if idx >= len(neighbors):
                    stack.pop()
                    if len(path) > 1:
                        on_path.remove(path.pop())
                    continue

                stack[-1] = (node, idx + 1)
                nxt = neighbors[idx]
                if nxt == start:
                    cycle = path + [start]
                    key = tuple(cycle)
                    if key not in seen_keys:
                        seen_keys.add(key)
                        cycles.append(cycle)
                elif nxt > start and nxt in can_reach_start and nxt not in on_path:
                    path.append(nxt)
                    on_path.add(nxt)
                    stack.append((nxt, 0))

        return cycles

    def build_context_bundle(self, record_id: str) -> Dict[str, Any]:
        """Return compact structural context for one record without dumping unrelated records."""
        cat, rec = self.require_record(record_id)
        file_val = (
            rec.get("relevant_files", [])
            if cat == "functionalities"
            else rec.get("file_location", "")
        )
        direct_deps = self.direct_dependencies(record_id).get("direct_dependencies", {})
        direct_rev = self.reverse_dependencies(record_id).get("reverse_dependents", {})

        reachable = self.bfs_walk(record_id, direction="outgoing")
        by_cat: Dict[str, List[str]] = {c: [] for c in tm.COLLECTION_CATEGORIES}
        files_to_inspect: List[str] = (
            list(file_val) if isinstance(file_val, list) else ([file_val] if file_val else [])
        )
        subgraph_ids: Set[str] = {record_id}
        for item in reachable:
            by_cat[item["category"]].append(item["id"])
            subgraph_ids.add(item["id"])
            f_val = item["file"]
            if isinstance(f_val, list):
                files_to_inspect.extend(f_val)
            elif f_val:
                files_to_inspect.append(f_val)

        edges: List[Dict[str, str]] = []
        seen_edges: Set[Tuple[str, str, str]] = set()
        for src_id in sorted(subgraph_ids):
            for _, tgt_id, via in self.outgoing.get(src_id, []):
                if tgt_id in subgraph_ids:
                    edge_key = (src_id, tgt_id, via)
                    if edge_key not in seen_edges:
                        seen_edges.add(edge_key)
                        edges.append({"from": src_id, "to": tgt_id, "via": via})
        for _, caller_id, via in self.incoming.get(record_id, []):
            edge_key = (caller_id, record_id, via)
            if edge_key not in seen_edges:
                seen_edges.add(edge_key)
                edges.append({"from": caller_id, "to": record_id, "via": via})

        return {
            "target": record_id,
            "category": cat,
            "file": file_val,
            "description": rec.get("description", ""),
            "direct_dependencies": direct_deps,
            "direct_dependents": direct_rev,
            "components": by_cat["components"],
            "functionalities": by_cat["functionalities"],
            "stylesheets": by_cat["stylesheets"],
            "assets": by_cat["assets"],
            "relevant_files": tm.unique_list(files_to_inspect),
            "edges": edges,
        }


def format_analysis_compact(data: Dict[str, Any], as_json: bool = False) -> str:
    if as_json:
        return json.dumps(data, indent=2, ensure_ascii=False)
    lines: List[str] = []
    for key, val in data.items():
        label = key.upper()
        if isinstance(val, dict):
            if not val:
                lines.append(f"{label}: none")
            else:
                lines.append(f"{label}:")
                for sub_k, sub_v in val.items():
                    if isinstance(sub_v, list):
                        lines.append(f"  - {sub_k}: {', '.join(map(str, sub_v)) if sub_v else 'none'}")
                    else:
                        lines.append(f"  - {sub_k}: {sub_v}")
        elif isinstance(val, list):
            if not val:
                lines.append(f"{label}: none")
            elif isinstance(val[0], list):
                lines.append(f"{label} ({len(val)}):")
                for item in val:
                    lines.append(f"  - {' -> '.join(map(str, item))}")
            elif isinstance(val[0], dict):
                lines.append(f"{label} ({len(val)}):")
                for item in val:
                    if "from" in item and "to" in item:
                        lines.append(f"  - {item['from']} -> {item['to']} ({item.get('via', '')})")
                    else:
                        lines.append(
                            f"  - [d={item.get('depth')}] {item.get('category')}:{item.get('id')} "
                            f"({item.get('file')}) via {item.get('via')}"
                        )
            else:
                lines.append(f"{label}: {', '.join(map(str, val))}")
        else:
            lines.append(f"{label}: {val}")
    return "\n".join(lines)


def _build_cli() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Project Intelligence Dependency & Impact Analyzer"
    )
    parser.add_argument("--root", type=Path, default=None, help="Override ProjectIntelligence root")
    parser.add_argument("--json", action="store_true", help="Output JSON")

    sub_common = argparse.ArgumentParser(add_help=False)
    sub_common.add_argument("--root", dest="sub_root", type=Path, default=None, help="Override ProjectIntelligence root")
    sub_common.add_argument("--json", dest="sub_json", action="store_true", default=False, help="Output JSON")

    sub = parser.add_subparsers(dest="command", required=True)

    for cmd_name, help_msg in (
        ("direct", "Lookup direct outgoing dependencies of a record"),
        ("reverse", "Lookup direct reverse dependents of a record"),
        ("context", "Build compact targeted context bundle for a record"),
        ("page-impact", "Analyze all dependencies and files affecting a page"),
        ("component-impact", "Analyze blast radius of modifying a component"),
        ("stylesheet-impact", "Analyze blast radius of modifying a stylesheet"),
        ("functionality-impact", "Analyze blast radius of modifying a functionality"),
        ("asset-usage", "Lookup direct and transitive usage of an asset"),
    ):
        p = sub.add_parser(cmd_name, help=help_msg, parents=[sub_common])
        p.add_argument("project", help="Registered project identifier")
        p.add_argument("record_id", help="Target record identifier")

    p_cycles = sub.add_parser("cycles", help="Detect circular dependencies in the project graph", parents=[sub_common])
    p_cycles.add_argument("project", help="Registered project identifier")

    p_trans = sub.add_parser("transitive", help="Lookup transitive dependencies or dependents", parents=[sub_common])
    p_trans.add_argument("project", help="Registered project identifier")
    p_trans.add_argument("record_id", help="Target record identifier")
    p_trans.add_argument(
        "--direction",
        choices=("outgoing", "incoming", "both"),
        default="outgoing",
        help="Traversal direction (default: outgoing)",
    )
    p_trans.add_argument("--max-depth", type=int, default=10, help="Maximum traversal hops")

    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = _build_cli()
    args = parser.parse_args(argv)
    base_root = args.sub_root if getattr(args, "sub_root", None) is not None else args.root
    as_json = bool(args.json or getattr(args, "sub_json", False))
    try:
        registries = tm.load_project_registries(args.project, base_dir=base_root)
        graph = DependencyGraph(registries)

        if args.command == "direct":
            res = graph.direct_dependencies(args.record_id)
        elif args.command == "reverse":
            res = graph.reverse_dependencies(args.record_id)
        elif args.command == "context":
            res = graph.build_context_bundle(args.record_id)
        elif args.command == "cycles":
            cycles = graph.find_circular_dependencies()
            res = {
                "analysis": "CIRCULAR_DEPENDENCIES",
                "project": args.project,
                "cycle_count": len(cycles),
                "cycles": cycles,
            }
        elif args.command == "transitive":
            res = graph.transitive_dependencies(
                args.record_id, direction=args.direction, max_depth=args.max_depth
            )
        elif args.command == "page-impact":
            res = graph.page_impact(args.record_id)
        elif args.command == "component-impact":
            res = graph.component_impact(args.record_id)
        elif args.command == "stylesheet-impact":
            res = graph.stylesheet_impact(args.record_id)
        elif args.command == "functionality-impact":
            res = graph.functionality_impact(args.record_id)
        elif args.command == "asset-usage":
            res = graph.asset_usage(args.record_id)
        else:
            raise tm.RegistryError(f"Unknown command: {args.command}")

        print(format_analysis_compact(res, as_json=as_json))
        return 0
    except tm.RegistryError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
