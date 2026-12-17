#!/usr/bin/env python3
"""Project Scanner for Project Intelligence.

Inspects a registered project's filesystem to discover pages, components,
functionalities, stylesheets, assets, and their cross-file import relationships.

Preserves all AI-maintained semantic metadata (descriptions, implementation_notes,
props descriptions, architectural_decisions) while keeping automatic structural
metadata (file paths, hashes, file_status, imports, CSS selectors/variables)
synchronized.
"""

from __future__ import annotations

import argparse
import collections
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
import registry_validator as rv  # noqa: E402
import transaction_manager as tm  # noqa: E402

MAX_TEXT_SCAN_BYTES = 524_288  # 512 KB cap to avoid reading huge generated bundles

CATEGORY_ORDER: Tuple[str, ...] = (
    "assets",
    "stylesheets",
    "functionalities",
    "components",
    "pages",
)
CATEGORY_PRIORITY: Dict[str, int] = {cat: idx for idx, cat in enumerate(CATEGORY_ORDER)}

OUTGOING_REL_FIELDS: Dict[str, Tuple[str, ...]] = {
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

ASSET_TYPE_BY_EXT: Dict[str, str] = {
    ".png": "image", ".jpg": "image", ".jpeg": "image", ".gif": "image",
    ".webp": "image", ".avif": "image", ".bmp": "image",
    ".svg": "icon", ".ico": "icon",
    ".woff": "font", ".woff2": "font", ".ttf": "font", ".otf": "font", ".eot": "font",
    ".mp3": "audio", ".wav": "audio", ".ogg": "audio", ".flac": "audio",
    ".mp4": "video", ".webm": "video",
}

LANGUAGE_BY_EXT: Dict[str, str] = {
    ".ts": "TypeScript", ".tsx": "TypeScript",
    ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
    ".py": "Python",
    ".vue": "Vue", ".svelte": "Svelte", ".astro": "Astro",
    ".html": "HTML", ".htm": "HTML",
    ".css": "CSS", ".scss": "SCSS", ".sass": "SASS", ".less": "LESS",
}

ENTRY_POINT_CANDIDATES: Set[str] = {
    "index.html", "main.py", "app.py", "manage.py", "server.py", "wsgi.py", "asgi.py",
    "src/main.tsx", "src/main.ts", "src/main.jsx", "src/main.js",
    "src/index.tsx", "src/index.ts", "src/index.jsx", "src/index.js",
    "src/App.tsx", "src/App.jsx", "app/layout.tsx", "app/layout.js",
}

# Modular regex extraction rules
JS_IMPORT_RE = re.compile(
    r"""(?:import|export)\s+(?:[^;()'"]*?\s+from\s+)?['"]([^'"]+)['"]|"""
    r"""require\(\s*['"]([^'"]+)['"]\s*\)|"""
    r"""import\(\s*['"]([^'"]+)['"]\s*\)"""
)
HTML_LINK_SRC_RE = re.compile(r"""(?:href|src)=['"]([^'"]+)['"]""")
CSS_IMPORT_URL_RE = re.compile(
    r"""@(?:import|use)\s+(?:url\()?\s*['"]?([^'"\s);]+)['"]?\)?|"""
    r"""url\(\s*['"]?([^'"\s)]+)['"]?\s*\)"""
)
CSS_VAR_DEF_RE = re.compile(r"(--[A-Za-z0-9_-]+)\s*:")
CSS_VAR_USE_RE = re.compile(r"var\(\s*(--[A-Za-z0-9_-]+)")
CSS_SELECTOR_RE = re.compile(r"(?:^|\})\s*([.#][A-Za-z_][A-Za-z0-9_-]*)", re.MULTILINE)
JSX_CLASS_RE = re.compile(
    r"""(?:className|class)\s*=\s*(?:\{\s*['"]([^'"]+)['"]\s*\}|['"]([^'"]+)['"])|styles\.([A-Za-z_][A-Za-z0-9_]*)"""
)
JSX_CLASS_ATTR_EXPR_RE = re.compile(r"""(?:className|class)\s*=\s*\{""")
DYNAMIC_CLASS_HELPER_RE = re.compile(r"""\b(?:clsx|cn|classnames)\s*\(""")
STATIC_ATTR_EXPR_RE = re.compile(
    r"""^\s*(?:['"][^'"]*['"]|styles\.[A-Za-z_][A-Za-z0-9_]*)\s*\}"""
)
HEADER_TAG_RE = re.compile(r"""^\s*@(type|description)\s*:\s*(.*)$""", re.IGNORECASE)
HEADER_BARE_TAG_RE = re.compile(r"""^\s*@(type|description)\b""", re.IGNORECASE)
OTHER_JSDOC_TAG_RE = re.compile(r"""^\s*@[A-Za-z_][A-Za-z0-9_-]*\b""")
TS_INTERFACE_PROP_RE = re.compile(
    r"(?:interface|type)\s+[A-Za-z0-9_]*Props\b[^{=]*\{([^}]*)\}", re.DOTALL
)
PROP_NAME_RE = re.compile(r"(?:^|[;\r\n])\s*([A-Za-z_][A-Za-z0-9_]*)\??\s*:", re.MULTILINE)
PY_FROM_RE = re.compile(r"^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+([A-Za-z0-9_.*, ]+)", re.MULTILINE)
PY_IMPORT_RE = re.compile(r"^\s*import\s+([A-Za-z0-9_., ]+)", re.MULTILINE)
API_ROUTE_RE = re.compile(
    r"""@(?:app|router|bp|api)\.(get|post|put|patch|delete|route)\(\s*['"]([^'"]+)['"]|"""
    r"""fetch\(\s*['"](/api/[^'"]+)['"]|"""
    r"""axios\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]""",
    re.IGNORECASE,
)


def _sanitize_identifier(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", raw).strip("_")
    if not cleaned:
        cleaned = "Record"
    if cleaned[0].isdigit():
        cleaned = f"R_{cleaned}"
    return cleaned


def _generate_unique_id(rel_path: str, category: str, taken_ids: Set[str]) -> str:
    p = Path(rel_path)
    stem = p.stem
    ext = p.suffix.lower().lstrip(".")

    if stem.lower() in {"index", "page", "route", "+page"} and p.parent.name:
        base_name = p.parent.name
        if category == "pages" and not base_name.lower().endswith("page"):
            base_name = f"{base_name}_Page"
    elif category == "stylesheets":
        clean_stem = stem.replace(".module", "_module")
        base_name = f"{clean_stem}_{ext or 'css'}"
    elif category == "assets":
        base_name = f"{stem}_{ext or 'asset'}"
    else:
        base_name = stem

    candidate = _sanitize_identifier(base_name)
    if candidate not in taken_ids:
        return candidate

    # Disambiguate using parent directory
    if p.parent.name:
        prefixed = _sanitize_identifier(f"{p.parent.name}_{base_name}")
        if prefixed not in taken_ids:
            return prefixed

    counter = 2
    while f"{candidate}_{counter}" in taken_ids:
        counter += 1
    return f"{candidate}_{counter}"


def _is_ignored_file(rel_path: str) -> bool:
    norm = tm.normalize_rel_path(rel_path)
    p = Path(norm)
    lower_parts = [seg.lower() for seg in p.parts[:-1]]
    return bool(
        norm.endswith(".d.ts")
        or any(seg in {"__tests__", "tests", "test", "e2e", "cypress"} for seg in lower_parts)
        or re.search(r"\.(test|spec|stories)\.[A-Za-z0-9]+$", p.name.lower())
        or p.name.lower() in {
            "vite.config.ts", "vite.config.js", "next.config.js", "next.config.mjs",
            "tailwind.config.js", "tailwind.config.ts", "postcss.config.js",
            "eslint.config.js", "jest.config.js", "setup.py", "conftest.py", "__init__.py",
        }
    )


def _normalize_type_map(type_map: Optional[Dict[str, Any]] = None) -> Dict[str, Optional[Tuple[str, str]]]:
    merged: Dict[str, Optional[Tuple[str, str]]] = {}
    for src_map in (tm.DEFAULT_SCANNER_CONFIG.get("type_map") or {}, type_map or {}):
        for raw_key, raw_val in src_map.items():
            key = str(raw_key).strip().lower()
            if not key:
                continue
            if raw_val is None:
                merged[key] = None
            elif isinstance(raw_val, (list, tuple)) and len(raw_val) >= 1 and raw_val[0]:
                cat = str(raw_val[0]).strip().lower()
                sub = str(raw_val[1]).strip().lower() if len(raw_val) > 1 and raw_val[1] else ""
                merged[key] = (cat, sub)
    return merged


def _parse_file_header(
    content: str,
    type_map: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Parse leading @type:/@description: metadata comment block within the first ~40 lines."""
    effective_map = _normalize_type_map(type_map)
    text = content.lstrip("\ufeff")
    lines = text.splitlines()[:40]

    idx = 0
    while idx < len(lines):
        stripped = lines[idx].strip()
        if not stripped:
            idx += 1
            continue
        if idx == 0 and stripped.startswith("#!"):
            idx += 1
            continue
        if stripped in {"'use client';", '"use client";', "'use server';", '"use server";', "'use strict';", '"use strict";'}:
            idx += 1
            continue
        break

    def _missing(reason: str = "No leading @type/@description header block") -> Dict[str, Any]:
        return {
            "status": "missing",
            "type": "",
            "description": "",
            "category": None,
            "subtype": "",
            "reason": reason,
        }

    def _malformed(reason: str, raw_type: str = "", desc: str = "") -> Dict[str, Any]:
        return {
            "status": "malformed",
            "type": raw_type,
            "description": desc,
            "category": None,
            "subtype": "",
            "reason": reason,
        }

    if idx >= len(lines):
        return _missing()

    first = lines[idx].strip()
    block_lines: List[str] = []

    if first.startswith("/*"):
        closed = False
        for cur in lines[idx:]:
            s = cur.strip()
            has_end = "*/" in s
            if s.startswith("/*"):
                s = s[2:]
            if has_end:
                s = s.split("*/", 1)[0]
            s = s.lstrip()
            if s.startswith("*"):
                s = s[1:].lstrip()
            block_lines.append(s)
            if has_end:
                closed = True
                break
        if not closed:
            joined = "\n".join(block_lines)
            if re.search(r"@(type|description)\b", joined, re.IGNORECASE):
                return _malformed("Unclosed leading block comment header.")
            return _missing()
    elif first.startswith("<!--"):
        closed = False
        for cur in lines[idx:]:
            s = cur.strip()
            has_end = "-->" in s
            if s.startswith("<!--"):
                s = s[4:]
            if has_end:
                s = s.split("-->", 1)[0]
            block_lines.append(s.strip())
            if has_end:
                closed = True
                break
        if not closed:
            joined = "\n".join(block_lines)
            if re.search(r"@(type|description)\b", joined, re.IGNORECASE):
                return _malformed("Unclosed leading HTML comment header.")
            return _missing()
    elif first.startswith("//"):
        for cur in lines[idx:]:
            s = cur.strip()
            if not s.startswith("//"):
                break
            block_lines.append(s[2:].lstrip())
    elif first.startswith("#") and not first.startswith("#!"):
        for cur in lines[idx:]:
            s = cur.strip()
            if not s.startswith("#") or s.startswith("#!"):
                break
            block_lines.append(s[1:].lstrip())
    else:
        return _missing()

    has_any_tag = any(HEADER_BARE_TAG_RE.match(ln) for ln in block_lines)
    if not has_any_tag:
        return _missing()

    raw_type: Optional[str] = None
    desc_parts: List[str] = []
    current_tag: Optional[str] = None

    for ln in block_lines:
        m = HEADER_TAG_RE.match(ln)
        if m:
            tag_name = m.group(1).lower()
            val = m.group(2).strip()
            current_tag = tag_name
            if tag_name == "type":
                raw_type = val
            elif tag_name == "description" and val:
                desc_parts.append(val)
            continue
        if HEADER_BARE_TAG_RE.match(ln):
            return _malformed(f"Header tag missing ':' syntax near '{ln.strip()}'.")
        if OTHER_JSDOC_TAG_RE.match(ln):
            current_tag = None
            continue
        if current_tag == "description" and ln.strip():
            desc_parts.append(ln.strip())

    description = " ".join(desc_parts).strip()
    if raw_type is None:
        return _malformed("Header includes @description without required @type: tag.", desc=description)
    if not raw_type:
        return _malformed("Header @type: tag is empty.", desc=description)

    type_key = raw_type.lower()
    if type_key not in effective_map:
        return _malformed(f"Unknown @type '{raw_type}' not present in scanner type_map.", raw_type=raw_type, desc=description)

    mapped = effective_map[type_key]
    if mapped is None:
        return {
            "status": "valid",
            "type": raw_type,
            "description": description,
            "category": None,
            "subtype": "",
            "reason": "",
        }
    cat, subtype = mapped
    if cat not in tm.COLLECTION_CATEGORIES:
        return _malformed(f"Configured type_map category '{cat}' for '@type {raw_type}' is invalid.", raw_type=raw_type, desc=description)

    return {
        "status": "valid",
        "type": raw_type,
        "description": description,
        "category": cat,
        "subtype": subtype,
        "reason": "",
    }


def _classify_file(
    rel_path: str,
    scanner_cfg: Dict[str, Any],
) -> Optional[str]:
    """Modular rule-based classifier mapping a relative path to one of the 5 categories."""
    norm = tm.normalize_rel_path(rel_path)
    p = Path(norm)
    ext = p.suffix.lower()
    stem = p.stem
    lower_parts = [seg.lower() for seg in p.parts[:-1]]

    # Ignore tests, stories, type declarations, and config files
    if _is_ignored_file(norm):
        return None

    if ext in rv.STYLE_EXTENSIONS:
        return "stylesheets"
    if ext in rv.ASSET_EXTENSIONS:
        return "assets"
    if ext not in rv.CODE_EXTENSIONS:
        return None

    # Next.js / SvelteKit / file-router conventions
    if stem.lower() in {"page", "+page"} and ("app" in lower_parts or "routes" in lower_parts):
        return "pages"
    if stem.lower() in {"route", "+server"} and ("api" in lower_parts or "routes" in lower_parts):
        return "functionalities"

    page_dirs = {d.lower() for d in (scanner_cfg.get("page_dirs") or [])} - {"app"}
    comp_dirs = {d.lower() for d in (scanner_cfg.get("component_dirs") or [])}
    func_dirs = {d.lower() for d in (scanner_cfg.get("functionality_dirs") or [])}

    if any(seg in func_dirs for seg in lower_parts):
        return "functionalities"
    if any(seg in page_dirs for seg in lower_parts):
        return "pages"
    if any(seg in comp_dirs for seg in lower_parts):
        return "components"

    # Filename conventions
    if re.match(r"^use[A-Z0-9_]", stem):
        return "functionalities"
    if stem.endswith(("Page", "View", "Screen")) or norm == "index.html":
        return "pages"
    if ext in {".jsx", ".tsx", ".vue", ".svelte", ".astro"} and stem[:1].isupper():
        if norm not in ENTRY_POINT_CANDIDATES:
            return "components"
    if ext == ".py":
        return "functionalities"
    if ext in {".ts", ".js", ".mjs", ".cjs"}:
        return "functionalities"
    if ext in {".html", ".htm"}:
        return "pages"
    return "components"


def _infer_functionality_type(rel_path: str) -> str:
    lower = rel_path.lower()
    stem = Path(rel_path).stem
    if re.match(r"^use[A-Z0-9_]", stem) or "/hooks/" in f"/{lower}":
        return "hook"
    if "auth" in lower:
        return "auth"
    if any(k in lower for k in ("/db/", "database", "prisma", "firestore", "/models/", "repository")):
        return "database"
    if any(k in lower for k in ("/store/", "/state/", "/context/", "zustand", "redux")):
        return "state"
    if any(k in lower for k in ("/api/", "client", "endpoint", "/routes/", "controller")):
        return "api"
    if any(k in lower for k in ("/utils/", "/helpers/", "/lib/")):
        return "utility"
    return "service"


def _detect_styling_methodology(rel_path: str, content: str) -> str:
    lower = rel_path.lower()
    if ".module." in lower:
        return "CSS Modules"
    if "@tailwind" in content or "@apply" in content:
        return "Tailwind CSS"
    if lower.endswith((".scss", ".sass")):
        return "SCSS"
    if lower.endswith(".less"):
        return "LESS"
    if "__" in content and "--" in content:
        return "BEM / Global CSS"
    return "Global CSS"


def _extract_css_selectors(content: str) -> List[str]:
    """Extract .class and #id selectors from stylesheet rule headers without matching values."""
    cleaned = re.sub(r"/\*.*?\*/", " ", content, flags=re.DOTALL)
    cleaned = re.sub(r"\[[^\]]*\]", " ", cleaned)
    cleaned = re.sub(r"url\([^)]*\)", " ", cleaned, flags=re.IGNORECASE)
    selectors: List[str] = []
    for raw_head in re.findall(r"([^{};]+)\{", cleaned):
        head = raw_head.strip()
        if not head or head.startswith("@"):
            continue
        for tok in re.findall(r"([.#][A-Za-z_][A-Za-z0-9_-]*)", head):
            selectors.append(tok)
    return tm.unique_list(selectors)[:200]


def _extract_css_classes_and_dynamic(content: str) -> Tuple[List[str], bool]:
    """Extract static className/class tokens and detect dynamic class expressions."""
    classes: List[str] = []
    for m in JSX_CLASS_RE.finditer(content):
        if m.group(1):
            classes.extend(c for c in m.group(1).split() if c and "{" not in c and "$" not in c)
        elif m.group(2):
            classes.extend(c for c in m.group(2).split() if c and "{" not in c and "$" not in c)
        elif m.group(3):
            classes.append(m.group(3))

    has_dynamic = bool(DYNAMIC_CLASS_HELPER_RE.search(content))
    if not has_dynamic:
        for m in JSX_CLASS_ATTR_EXPR_RE.finditer(content):
            tail = content[m.end():m.end() + 240]
            if not STATIC_ATTR_EXPR_RE.match(tail):
                has_dynamic = True
                break
    return tm.unique_list(classes)[:200], has_dynamic


def _has_dynamic_classes_on_disk(full_path: Path) -> bool:
    ext = full_path.suffix.lower()
    if ext not in (rv.CODE_EXTENSIONS - {".py"}):
        return False
    try:
        if full_path.stat().st_size > MAX_TEXT_SCAN_BYTES:
            return False
        content = full_path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return False
    _, has_dynamic = _extract_css_classes_and_dynamic(content)
    return has_dynamic


def _parse_file_features(rel_path: str, full_path: Path) -> Dict[str, Any]:
    """Extract imports, CSS selectors/variables, props, and API endpoints without heavy AST deps."""
    ext = full_path.suffix.lower()
    features: Dict[str, Any] = {
        "raw_imports": [],
        "external_packages": [],
        "css_classes": [],
        "has_dynamic_classes": False,
        "css_selectors": [],
        "css_variables": [],
        "props": {},
        "api_endpoints": [],
        "styling_methodology": "",
    }
    if ext in rv.ASSET_EXTENSIONS:
        return features
    try:
        if full_path.stat().st_size > MAX_TEXT_SCAN_BYTES:
            return features
        content = full_path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return features

    if ext in rv.STYLE_EXTENSIONS:
        features["styling_methodology"] = _detect_styling_methodology(rel_path, content)
        for m in CSS_IMPORT_URL_RE.finditer(content):
            spec = m.group(1) or m.group(2)
            if spec:
                features["raw_imports"].append(spec)
        features["css_variables"] = tm.unique_list(
            [m.group(1) for m in CSS_VAR_DEF_RE.finditer(content)]
            + [m.group(1) for m in CSS_VAR_USE_RE.finditer(content)]
        )[:80]
        features["css_selectors"] = _extract_css_selectors(content)
        return features

    if ext in {".html", ".htm"}:
        for m in HTML_LINK_SRC_RE.finditer(content):
            features["raw_imports"].append(m.group(1))
        css_classes, has_dyn = _extract_css_classes_and_dynamic(content)
        features["css_classes"] = css_classes
        features["has_dynamic_classes"] = has_dyn
        return features

    if ext == ".py":
        for m in PY_FROM_RE.finditer(content):
            mod = m.group(1).strip()
            features["raw_imports"].append(f"py:{mod}")
        for m in PY_IMPORT_RE.finditer(content):
            for part in m.group(1).split(","):
                mod = part.strip().split(" ")[0]
                if mod:
                    features["raw_imports"].append(f"py:{mod}")
        for m in API_ROUTE_RE.finditer(content):
            verb = (m.group(1) or m.group(4) or "ROUTE").upper()
            route = m.group(2) or m.group(3) or m.group(5)
            if route:
                features["api_endpoints"].append(f"{verb} {route}")
        features["api_endpoints"] = tm.unique_list(features["api_endpoints"])
        return features

    # JS / TS / JSX / TSX / Vue / Svelte / Astro
    for m in JS_IMPORT_RE.finditer(content):
        spec = m.group(1) or m.group(2) or m.group(3)
        if not spec:
            continue
        features["raw_imports"].append(spec)
        if not spec.startswith((".", "/", "@/", "~/")):
            pkg = "/".join(spec.split("/")[:2]) if spec.startswith("@") else spec.split("/")[0]
            features["external_packages"].append(pkg)

    for m in HTML_LINK_SRC_RE.finditer(content):
        spec = m.group(1)
        if spec and not spec.startswith(("http://", "https://", "{")):
            features["raw_imports"].append(spec)

    css_classes, has_dyn = _extract_css_classes_and_dynamic(content)
    features["css_classes"] = css_classes
    features["has_dynamic_classes"] = has_dyn
    features["css_variables"] = tm.unique_list(
        [m.group(1) for m in CSS_VAR_USE_RE.finditer(content)]
    )[:50]

    for block_match in TS_INTERFACE_PROP_RE.finditer(content):
        body = block_match.group(1)
        for pm in PROP_NAME_RE.finditer(body):
            features["props"].setdefault(pm.group(1), "")

    for m in API_ROUTE_RE.finditer(content):
        verb = (m.group(1) or m.group(4) or "FETCH").upper()
        route = m.group(2) or m.group(3) or m.group(5)
        if route:
            features["api_endpoints"].append(f"{verb} {route}")

    features["external_packages"] = tm.unique_list(features["external_packages"])[:25]
    features["api_endpoints"] = tm.unique_list(features["api_endpoints"])[:25]
    return features


def _resolve_import_to_path(
    importer_rel: str,
    spec: str,
    known_paths: Set[str],
) -> Optional[str]:
    """Resolve JS/TS/CSS/HTML/Python import specifier to a project-relative path."""
    if spec.startswith("py:"):
        mod = spec[3:]
        importer_parent = Path(importer_rel).parent
        if mod.startswith("."):
            dots = len(mod) - len(mod.lstrip("."))
            tail = mod.lstrip(".").replace(".", "/")
            base_dir = importer_parent
            for _ in range(max(0, dots - 1)):
                base_dir = base_dir.parent
            cand_base = tm.normalize_rel_path(str(base_dir / tail))
        else:
            cand_base = tm.normalize_rel_path(mod.replace(".", "/"))
        for cand in (f"{cand_base}.py", f"src/{cand_base}.py"):
            if cand in known_paths:
                return cand
        return None

    return rv._resolve_local_specifier(Path("."), importer_rel, spec, known_paths)


def _detect_project_frameworks(project_root: Path, discovered_exts: Set[str]) -> Tuple[List[str], List[str]]:
    languages = sorted({LANGUAGE_BY_EXT[e] for e in discovered_exts if e in LANGUAGE_BY_EXT})
    frameworks: List[str] = []

    pkg_json = project_root / "package.json"
    if pkg_json.is_file():
        try:
            pkg = json.loads(pkg_json.read_text(encoding="utf-8", errors="ignore"))
            deps = {
                **(pkg.get("dependencies") or {}),
                **(pkg.get("devDependencies") or {}),
            }
            fw_map = (
                ("next", "Next.js"),
                ("react", "React"),
                ("vite", "Vite"),
                ("vue", "Vue"),
                ("svelte", "Svelte"),
                ("@sveltejs/kit", "SvelteKit"),
                ("astro", "Astro"),
                ("tailwindcss", "Tailwind CSS"),
                ("express", "Express"),
                ("firebase", "Firebase"),
            )
            for key, label in fw_map:
                if key in deps and label not in frameworks:
                    frameworks.append(label)
        except Exception:
            pass

    for py_manifest in ("pyproject.toml", "requirements.txt"):
        mf = project_root / py_manifest
        if mf.is_file():
            txt = mf.read_text(encoding="utf-8", errors="ignore").lower()
            for token, label in (
                ("fastapi", "FastAPI"),
                ("flask", "Flask"),
                ("django", "Django"),
                ("pydantic", "Pydantic"),
            ):
                if token in txt and label not in frameworks:
                    frameworks.append(label)

    return languages, frameworks


def _migrate_record_category(
    registries: Dict[str, Dict[str, Any]],
    old_cat: str,
    new_cat: str,
    rec_id: str,
    rel_path: str,
    subtype: str,
    project_root_str: str,
) -> None:
    """Migrate a single-file record from old_cat to new_cat while preserving semantic fields."""
    old_rec = registries[old_cat]["records"].pop(rec_id)
    payload: Dict[str, Any] = {
        "id": rec_id,
        "name": old_rec.get("name") or Path(rel_path).stem,
        "description": old_rec.get("description", ""),
        "implementation_notes": old_rec.get("implementation_notes", ""),
        "auto_discovered": old_rec.get("auto_discovered", True),
        "external_dependencies": old_rec.get("external_dependencies") or [],
        "css_classes": old_rec.get("css_classes") or [],
        "css_selectors": old_rec.get("css_selectors") or [],
        "css_variables": old_rec.get("css_variables") or [],
        "props": old_rec.get("props") if isinstance(old_rec.get("props"), (dict, list)) else {},
        "api_endpoints": old_rec.get("api_endpoints") or [],
        "database_entities": old_rec.get("database_entities") or [],
        "file_location": rel_path,
        "relevant_files": [rel_path],
    }
    if new_cat == "functionalities":
        payload["type"] = subtype or _infer_functionality_type(rel_path)
    elif new_cat == "stylesheets":
        payload["styling_methodology"] = old_rec.get("styling_methodology") or "Global CSS"
    elif new_cat == "assets":
        payload["asset_type"] = ASSET_TYPE_BY_EXT.get(Path(rel_path).suffix.lower(), "other")

    registries[new_cat]["records"][rec_id] = tm.normalize_record(
        new_cat, rec_id, payload, project_root=project_root_str
    )


def _scrub_invalid_references(
    registries: Dict[str, Dict[str, Any]],
    mutate: bool = False,
) -> List[Dict[str, str]]:
    """Find (and optionally remove) references to missing or wrong-category record IDs."""
    idx = tm.ReferenceIndex(registries)
    orphaned: List[Dict[str, str]] = []
    for cat in tm.COLLECTION_CATEGORIES:
        rel_fields = tm.CATEGORY_RELATION_FIELDS.get(cat, {})
        for rec_id, rec in registries.get(cat, {}).get("records", {}).items():
            for field_name, expected_cat in rel_fields.items():
                vals = rec.get(field_name)
                if not isinstance(vals, list):
                    continue
                kept: List[str] = []
                for target_id in vals:
                    if isinstance(target_id, str) and target_id.startswith("ext:"):
                        kept.append(target_id)
                        continue
                    actual_cat = idx.id_to_category.get(target_id)
                    valid = (
                        bool(actual_cat)
                        and target_id != rec_id
                        and (expected_cat == "*" or actual_cat == expected_cat)
                    )
                    if valid:
                        kept.append(target_id)
                    else:
                        orphaned.append({
                            "category": cat,
                            "record_id": rec_id,
                            "field": field_name,
                            "target_id": str(target_id),
                        })
                if mutate:
                    rec[field_name] = tm.unique_list(kept)
    return orphaned


def _clear_auto_outgoing_edges(
    registries: Dict[str, Dict[str, Any]],
    src_cat: str,
    src_id: str,
    virtual_ids: Set[str],
) -> None:
    """Clear file-derived outgoing edges on a re-parsed record and unlink its reverse peer links."""
    src_rec = registries[src_cat]["records"][src_id]
    for field_name in OUTGOING_REL_FIELDS.get(src_cat, ()):
        cur = src_rec.get(field_name) or []
        # Preserve external ("ext:*") and virtual functionality links that have no disk import
        src_rec[field_name] = [
            item for item in cur
            if isinstance(item, str) and (item.startswith("ext:") or item in virtual_ids)
        ]

    for pair_src_cat, _, pair_tgt_cat, pair_tgt_field in tm.BIDIRECTIONAL_PAIRS:
        if pair_src_cat == src_cat:
            for t_rec in registries[pair_tgt_cat]["records"].values():
                cur_rev = t_rec.get(pair_tgt_field) or []
                if src_id in cur_rev:
                    t_rec[pair_tgt_field] = [x for x in cur_rev if x != src_id]

    if src_cat == "stylesheets":
        for peer_id, peer_rec in registries["stylesheets"]["records"].items():
            if peer_id == src_id:
                continue
            cur_peers = peer_rec.get("related_stylesheets") or []
            if src_id in cur_peers:
                peer_rec["related_stylesheets"] = [x for x in cur_peers if x != src_id]


def _check_broken_local_import(
    project_root: Path,
    disk_files: Dict[str, Path],
    src_rel: str,
    spec: str,
    known_reg_paths: Set[str],
) -> Optional[Dict[str, str]]:
    """Return {file, specifier} if spec is a local/alias/relative-py import missing on disk."""
    if spec.startswith("py:"):
        mod = spec[3:]
        if not mod.startswith("."):
            return None
        dots = len(mod) - len(mod.lstrip("."))
        tail = mod.lstrip(".").replace(".", "/")
        base_dir = Path(src_rel).parent
        for _ in range(max(0, dots - 1)):
            base_dir = base_dir.parent
        cand_base = tm.normalize_rel_path(str(base_dir / tail))
        for cand in (f"{cand_base}.py", f"{cand_base}/__init__.py", f"src/{cand_base}.py"):
            if cand in known_reg_paths or cand in disk_files:
                return None
            phys = tm.resolve_physical_path(str(project_root), cand)
            if phys is not None and phys.is_file():
                return None
        return {"file": src_rel, "specifier": mod}

    if spec.startswith(("./", "../", "@/", "~/")):
        if not rv.resolve_local_specifier_on_disk(project_root, src_rel, spec):
            return {"file": src_rel, "specifier": spec}
    return None


def _compute_css_analysis(
    registries: Dict[str, Dict[str, Any]],
    disk_files: Dict[str, Path],
    parsed_features_by_file: Dict[str, Dict[str, Any]],
) -> Dict[str, Any]:
    declared_classes: Set[str] = set()
    for style_rec in registries.get("stylesheets", {}).get("records", {}).values():
        for sel in style_rec.get("css_selectors") or []:
            if isinstance(sel, str) and sel.startswith(".") and len(sel) > 1:
                declared_classes.add(sel[1:])

    referenced_classes: Set[str] = set()
    uncertain_dynamic_files: Set[str] = set()
    for cat in ("components", "pages"):
        for rec in registries.get(cat, {}).get("records", {}).values():
            for cls in rec.get("css_classes") or []:
                if isinstance(cls, str) and cls:
                    referenced_classes.add(cls)
            rel_p = rec.get("file_location", "")
            if not rel_p:
                continue
            if rel_p in parsed_features_by_file:
                if parsed_features_by_file[rel_p].get("has_dynamic_classes"):
                    uncertain_dynamic_files.add(rel_p)
            elif rel_p in disk_files and _has_dynamic_classes_on_disk(disk_files[rel_p]):
                uncertain_dynamic_files.add(rel_p)

    return {
        "declared_classes": sorted(declared_classes),
        "referenced_classes": sorted(referenced_classes),
        "missing_classes": sorted(referenced_classes - declared_classes),
        "potentially_unused_classes": sorted(declared_classes - referenced_classes),
        "uncertain_dynamic_files": sorted(uncertain_dynamic_files),
        "unused_classes_uncertain": bool(uncertain_dynamic_files),
    }


def scan_project(
    project_id: str,
    base_dir: Optional[Path] = None,
    mode: str = "incremental",
    dry_run: bool = False,
    extra_excludes: Optional[List[str]] = None,
    allowed_extensions: Optional[List[str]] = None,
    apply: bool = False,
    prune_missing: bool = False,
    require_headers: bool = False,
) -> Dict[str, Any]:
    """Scan a registered project directory and synchronize automatic structural metadata.

    mode: "incremental" | "full" | "discover" | "reconcile"
    """
    if mode not in {"incremental", "full", "discover", "reconcile"}:
        raise tm.RegistryError(f"Unsupported scan mode '{mode}'.")

    is_reconcile = mode == "reconcile"
    is_discover = mode == "discover"
    should_commit = (not dry_run) and (not is_discover) and (apply if is_reconcile else True)

    if is_discover:
        report_mode = "DISCOVER"
    elif is_reconcile:
        report_mode = "RECONCILE" if should_commit else "RECONCILE_DRY_RUN"
    elif dry_run:
        report_mode = "DRY_RUN"
    else:
        report_mode = mode.upper()

    tx = tm.RegistryTransaction(
        project_id=project_id,
        operation=f"SCAN_{mode.upper()}",
        base_dir=base_dir,
        validator_fn=rv.make_transaction_validator(strict_missing_files=False),
    )
    registries = tx.begin()
    proj_info = registries["project_info"]
    root_str = str(proj_info.get("root_path") or "")
    if not root_str or not Path(root_str).is_dir():
        raise tm.RegistryError(f"Project root_path does not exist: '{root_str}'")

    project_root = Path(root_str).resolve()
    scanner_cfg = proj_info.get("scanner_config") or tm.DEFAULT_SCANNER_CONFIG
    type_map = scanner_cfg.get("type_map") or tm.DEFAULT_SCANNER_CONFIG.get("type_map")
    exclude_dirs = set(scanner_cfg.get("exclude_dirs") or tm.DEFAULT_SCANNER_CONFIG["exclude_dirs"])
    if extra_excludes:
        exclude_dirs.update(extra_excludes)

    ext_filter: Set[str] = (
        {e if e.startswith(".") else f".{e}" for e in allowed_extensions}
        if allowed_extensions
        else set(rv.TRACKED_EXTENSIONS)
    )

    # Walk project directory pruning excluded directories in-place
    disk_files: Dict[str, Path] = {}
    discovered_exts: Set[str] = set()
    detected_entries: List[str] = list(proj_info.get("entry_points") or [])
    top_dirs: Dict[str, str] = dict(proj_info.get("directory_structure") or {})

    for cur_root, dirs, files in os.walk(str(project_root)):
        dirs[:] = sorted([d for d in dirs if d not in exclude_dirs and not d.startswith(".")])
        for fname in sorted(files):
            ext = Path(fname).suffix.lower()
            if ext not in ext_filter:
                continue
            full_p = Path(cur_root) / fname
            rel_p = tm.normalize_rel_path(str(full_p.relative_to(project_root)))
            disk_files[rel_p] = full_p
            discovered_exts.add(ext)
            if rel_p in ENTRY_POINT_CANDIDATES and rel_p not in detected_entries:
                detected_entries.append(rel_p)
            parts = Path(rel_p).parts
            if len(parts) >= 2:
                top_key = "/".join(parts[:2]) if parts[0] == "src" and len(parts) >= 3 else parts[0]
                top_dirs.setdefault(top_key, "Auto-discovered project directory")

    idx = tx.build_index()
    duplicate_ids = [
        {"id": rid, "categories": [c1, c2]} for rid, c1, c2 in idx.duplicate_ids
    ]
    taken_ids: Set[str] = set(idx.id_to_category.keys())

    new_records: List[Tuple[str, str, str]] = []
    updated_records: List[Tuple[str, str, str]] = []
    unchanged_count = 0
    stale_records: List[Tuple[str, str, str]] = []
    pruned_records: List[Dict[str, str]] = []
    missing_headers: List[str] = []
    malformed_headers: List[Dict[str, str]] = []
    reclassification_candidates: List[Dict[str, str]] = []
    reclassified_records: List[Dict[str, str]] = []

    # 1. Detect stale/missing registered files first
    for cat in tm.COLLECTION_CATEGORIES:
        for rec_id, rec in list(registries[cat]["records"].items()):
            missing_path = ""
            if cat == "functionalities":
                r_files = rec.get("relevant_files") or []
                if r_files and not any(rf in disk_files for rf in r_files):
                    missing_path = ",".join(r_files)
            else:
                floc = rec.get("file_location", "")
                if floc and floc not in disk_files:
                    missing_path = floc

            if missing_path:
                stale_records.append((cat, rec_id, missing_path))
                if not is_discover:
                    if is_reconcile and prune_missing:
                        del registries[cat]["records"][rec_id]
                        pruned_records.append({"category": cat, "id": rec_id, "file": missing_path})
                    else:
                        rec["file_status"] = "missing"

    # 2. Identify new, modified, and reclassified files (with header inspection)
    files_to_parse: List[Tuple[str, Path, str, str, bool, Dict[str, Any]]] = []
    for rel_p, full_p in sorted(disk_files.items()):
        if _is_ignored_file(rel_p):
            continue

        owners = idx.path_to_records.get(rel_p)
        ext = full_p.suffix.lower()

        header_info: Dict[str, Any] = {
            "status": "not_applicable",
            "type": "",
            "description": "",
            "category": None,
            "subtype": "",
            "reason": "",
        }
        if ext not in rv.ASSET_EXTENSIONS:
            try:
                if full_p.stat().st_size <= MAX_TEXT_SCAN_BYTES:
                    raw_text = full_p.read_text(encoding="utf-8", errors="ignore")
                    header_info = _parse_file_header(raw_text, type_map=type_map)
            except OSError:
                pass

        is_skipped_entry = bool(
            not owners and rel_p in detected_entries and rel_p != "index.html" and header_info["status"] != "valid"
        )
        if header_info["status"] == "missing" and not is_skipped_entry:
            missing_headers.append(rel_p)
        elif header_info["status"] == "malformed":
            malformed_headers.append({"file": rel_p, "reason": header_info["reason"]})

        if owners:
            old_cat, rec_id = owners[0]
            rec = registries[old_cat]["records"][rec_id]
            target_cat = (
                header_info["category"]
                if header_info["status"] == "valid" and header_info["category"]
                else old_cat
            )
            target_subtype = header_info["subtype"] if header_info["status"] == "valid" else ""

            effective_cat = old_cat
            reclassified = False
            if target_cat != old_cat:
                reclassification_candidates.append({
                    "id": rec_id,
                    "file": rel_p,
                    "from_category": old_cat,
                    "to_category": target_cat,
                    "subtype": target_subtype,
                })
                can_migrate = old_cat != "functionalities" or len(rec.get("relevant_files") or []) <= 1
                if is_reconcile and can_migrate:
                    _migrate_record_category(
                        registries, old_cat, target_cat, rec_id, rel_p, target_subtype, root_str
                    )
                    rec = registries[target_cat]["records"][rec_id]
                    effective_cat = target_cat
                    reclassified = True
                    reclassified_records.append({
                        "id": rec_id,
                        "file": rel_p,
                        "from_category": old_cat,
                        "to_category": target_cat,
                        "subtype": target_subtype,
                    })

            subtype_changed = bool(
                effective_cat == "functionalities"
                and target_subtype
                and rec.get("type") != target_subtype
            )

            stored_hash = (
                (rec.get("file_hashes") or {}).get(rel_p, "")
                if effective_cat == "functionalities"
                else rec.get("file_hash", "")
            )
            live_hash = tm.compute_file_hash(full_p)
            hash_changed = not (
                stored_hash and stored_hash == live_hash and rec.get("file_status") == "valid"
            )

            if mode == "incremental" and not hash_changed and not reclassified and not subtype_changed:
                unchanged_count += 1
                continue

            if hash_changed or reclassified or subtype_changed:
                updated_records.append((effective_cat, rec_id, rel_p))
            else:
                unchanged_count += 1

            if not is_discover:
                files_to_parse.append((rel_p, full_p, effective_cat, rec_id, False, header_info))
        else:
            if is_skipped_entry:
                continue
            if require_headers and ext not in rv.ASSET_EXTENSIONS and header_info["status"] != "valid":
                continue

            if header_info["status"] == "valid":
                cat_guess = header_info["category"]
            else:
                cat_guess = _classify_file(rel_p, scanner_cfg)

            if not cat_guess:
                continue

            new_id = _generate_unique_id(rel_p, cat_guess, taken_ids)
            taken_ids.add(new_id)
            new_records.append((cat_guess, new_id, rel_p))
            if not is_discover:
                files_to_parse.append((rel_p, full_p, cat_guess, new_id, True, header_info))

    # Enforce deterministic category ordering: assets -> stylesheets -> functionalities -> components -> pages
    new_records.sort(key=lambda item: (CATEGORY_PRIORITY.get(item[0], 99), item[2]))
    files_to_parse.sort(key=lambda item: (CATEGORY_PRIORITY.get(item[2], 99), item[0]))

    parsed_features_by_file: Dict[str, Dict[str, Any]] = {}
    broken_imports: List[Dict[str, str]] = []
    orphaned_references: List[Dict[str, str]] = []

    if is_discover:
        orphaned_references = _scrub_invalid_references(registries, mutate=False)
        css_analysis = _compute_css_analysis(registries, disk_files, parsed_features_by_file)
        circular_dependencies = da.DependencyGraph(registries).find_circular_dependencies()
        reconciliation_required = bool(
            new_records
            or updated_records
            or stale_records
            or reclassification_candidates
            or duplicate_ids
            or orphaned_references
        )
        summary = {
            "files": {
                "total_tracked_on_disk": len(disk_files),
                "new": len(new_records),
                "modified": len(updated_records),
                "unchanged": unchanged_count,
                "stale": len(stale_records),
            },
            "dependencies": {
                "broken_imports": 0,
                "circular_dependencies": len(circular_dependencies),
            },
            "styles": {
                "declared_classes": len(css_analysis["declared_classes"]),
                "referenced_classes": len(css_analysis["referenced_classes"]),
                "missing_classes": len(css_analysis["missing_classes"]),
                "potentially_unused_classes": len(css_analysis["potentially_unused_classes"]),
                "uncertain_dynamic_files": len(css_analysis["uncertain_dynamic_files"]),
            },
            "headers": {
                "missing": len(missing_headers),
                "malformed": len(malformed_headers),
            },
            "reclassification_candidates": len(reclassification_candidates),
            "reconciliation_required": reconciliation_required,
        }
        return {
            "project": project_id,
            "mode": report_mode,
            "new_files": new_records,
            "modified_files": updated_records,
            "stale_records": stale_records,
            "unchanged_files": unchanged_count,
            "broken_imports": [],
            "circular_dependencies": circular_dependencies,
            "missing_headers": missing_headers,
            "malformed_headers": malformed_headers,
            "css_analysis": css_analysis,
            "reclassification_candidates": reclassification_candidates,
            "reconciliation": {
                "unregistered_files": [p for _, _, p in new_records],
                "missing_files": [p for _, _, p in stale_records],
                "reclassified_records": [],
                "pruned_records": [],
                "duplicate_ids": duplicate_ids,
                "orphaned_references": orphaned_references,
                "changed_records": [],
                "reconciliation_required": reconciliation_required,
            },
            "summary": summary,
            "committed": False,
        }

    # 3. Pass 1: Create or update records in deterministic category order while preserving AI fields
    parsed_imports_by_record: Dict[Tuple[str, str], List[Tuple[str, List[str]]]] = collections.defaultdict(list)
    agg_ext_deps: Dict[Tuple[str, str], List[str]] = collections.defaultdict(list)
    agg_api_endpoints: Dict[Tuple[str, str], List[str]] = collections.defaultdict(list)

    for rel_p, full_p, cat, rec_id, is_new, header_info in files_to_parse:
        feats = _parse_file_features(rel_p, full_p)
        parsed_features_by_file[rel_p] = feats
        parsed_imports_by_record[(cat, rec_id)].append((rel_p, feats["raw_imports"]))
        header_desc = header_info.get("description", "") if header_info.get("status") == "valid" else ""

        if is_new:
            base_payload: Dict[str, Any] = {
                "id": rec_id,
                "name": Path(rel_p).stem,
                "description": header_desc,
                "file_location": rel_p,
                "relevant_files": [rel_p],
                "auto_discovered": True,
                "external_dependencies": feats["external_packages"],
                "css_classes": feats["css_classes"],
                "css_selectors": feats["css_selectors"],
                "css_variables": feats["css_variables"],
                "props": feats["props"],
                "api_endpoints": feats["api_endpoints"],
            }
            if cat == "functionalities":
                base_payload["type"] = (
                    header_info["subtype"]
                    if header_info.get("status") == "valid" and header_info.get("subtype")
                    else _infer_functionality_type(rel_p)
                )
            elif cat == "stylesheets":
                base_payload["styling_methodology"] = feats["styling_methodology"] or "Global CSS"
            elif cat == "assets":
                base_payload["asset_type"] = ASSET_TYPE_BY_EXT.get(full_p.suffix.lower(), "other")

            registries[cat]["records"][rec_id] = tm.normalize_record(
                cat, rec_id, base_payload, project_root=root_str
            )
        else:
            existing = registries[cat]["records"][rec_id]
            tm.refresh_record_file_metadata(cat, existing, root_str)
            if not existing.get("description") and header_desc:
                existing["description"] = header_desc

            if cat in {"pages", "components", "functionalities"}:
                agg_ext_deps[(cat, rec_id)].extend(feats["external_packages"])
                existing["external_dependencies"] = tm.unique_list(agg_ext_deps[(cat, rec_id)])
            if cat == "pages":
                existing["css_classes"] = tm.unique_list(feats["css_classes"])
            elif cat == "components":
                existing["css_classes"] = tm.unique_list(feats["css_classes"])
                existing["css_variables"] = tm.unique_list(feats["css_variables"])
                if isinstance(existing.get("props"), dict):
                    preserved_props = {
                        pk: pv for pk, pv in existing["props"].items()
                        if pv or pk in feats["props"]
                    }
                    for pk in feats["props"]:
                        preserved_props.setdefault(pk, "")
                    existing["props"] = preserved_props
            elif cat == "functionalities":
                agg_api_endpoints[(cat, rec_id)].extend(feats["api_endpoints"])
                existing["api_endpoints"] = tm.unique_list(agg_api_endpoints[(cat, rec_id)])
                if header_info.get("status") == "valid" and header_info.get("subtype"):
                    existing["type"] = header_info["subtype"]
            elif cat == "stylesheets":
                existing["css_selectors"] = tm.unique_list(feats["css_selectors"])
                existing["css_variables"] = tm.unique_list(feats["css_variables"])
                if feats["styling_methodology"]:
                    existing["styling_methodology"] = feats["styling_methodology"]

    # Scrub orphaned/wrong-category references (e.g. after pruning or migration)
    orphaned_references = _scrub_invalid_references(
        registries, mutate=(is_reconcile or bool(reclassified_records) or bool(pruned_records))
    )

    # 4. Pass 2: Rebuild auto-detected outgoing edges and detect broken local imports
    fresh_idx = tx.build_index()
    known_reg_paths = set(fresh_idx.path_to_records.keys())
    virtual_ids: Set[str] = {
        fid for fid, frec in registries["functionalities"]["records"].items()
        if not (frec.get("relevant_files") or [])
    }

    for src_cat, src_id in parsed_imports_by_record:
        _clear_auto_outgoing_edges(registries, src_cat, src_id, virtual_ids)

    seen_broken: Set[Tuple[str, str]] = set()
    for (src_cat, src_id), file_imports in parsed_imports_by_record.items():
        src_rec = registries[src_cat]["records"][src_id]
        for src_rel, raw_specs in file_imports:
            for spec in raw_specs:
                target_path = _resolve_import_to_path(src_rel, spec, known_reg_paths)
                if not target_path:
                    broken = _check_broken_local_import(
                        project_root, disk_files, src_rel, spec, known_reg_paths
                    )
                    if broken:
                        bkey = (broken["file"], broken["specifier"])
                        if bkey not in seen_broken:
                            seen_broken.add(bkey)
                            broken_imports.append(broken)
                    continue
                if target_path == src_rel:
                    continue
                for tgt_cat, tgt_id in fresh_idx.path_to_records.get(target_path, []):
                    if tgt_id == src_id:
                        continue
                    _wire_detected_edge(src_cat, src_rec, tgt_cat, tgt_id)

    tm.synchronize_bidirectional_relationships(registries)

    # Update automatic fields on project_info without overwriting AI descriptions/decisions
    langs, fws = _detect_project_frameworks(project_root, discovered_exts)
    proj_info["languages"] = tm.unique_list(list(proj_info.get("languages") or []) + langs)
    proj_info["frameworks"] = tm.unique_list(list(proj_info.get("frameworks") or []) + fws)
    proj_info["entry_points"] = tm.unique_list(detected_entries)
    proj_info["directory_structure"] = top_dirs

    modified_counts = tx.count_modified_records()
    if modified_counts:
        proj_info["updated_at"] = tm.utc_now_iso()
        modified_counts = tx.count_modified_records()

    changed_records: List[Dict[str, str]] = []
    for cat in tm.COLLECTION_CATEGORIES:
        old_recs = tx._original_registries.get(cat, {}).get("records", {})
        new_recs = registries.get(cat, {}).get("records", {})
        for rid in sorted(set(old_recs.keys()) | set(new_recs.keys())):
            if old_recs.get(rid) != new_recs.get(rid):
                changed_records.append({"category": cat, "id": rid})

    css_analysis = _compute_css_analysis(registries, disk_files, parsed_features_by_file)
    circular_dependencies = da.DependencyGraph(registries).find_circular_dependencies()
    reconciliation_required = bool(
        modified_counts
        or stale_records
        or reclassification_candidates
        or duplicate_ids
        or orphaned_references
    )

    committed_files: List[str] = []
    if should_commit:
        committed_files = tx.commit(
            take_backup=True,
            details=f"new={len(new_records)},updated={len(updated_records)},stale={len(stale_records)}",
        )

    summary = {
        "files": {
            "total_tracked_on_disk": len(disk_files),
            "new": len(new_records),
            "modified": len(updated_records),
            "unchanged": unchanged_count,
            "stale": len(stale_records),
        },
        "dependencies": {
            "broken_imports": len(broken_imports),
            "circular_dependencies": len(circular_dependencies),
        },
        "styles": {
            "declared_classes": len(css_analysis["declared_classes"]),
            "referenced_classes": len(css_analysis["referenced_classes"]),
            "missing_classes": len(css_analysis["missing_classes"]),
            "potentially_unused_classes": len(css_analysis["potentially_unused_classes"]),
            "uncertain_dynamic_files": len(css_analysis["uncertain_dynamic_files"]),
        },
        "headers": {
            "missing": len(missing_headers),
            "malformed": len(malformed_headers),
        },
        "reclassification_candidates": len(reclassification_candidates),
        "reconciliation_required": reconciliation_required,
    }

    result: Dict[str, Any] = {
        "project": project_id,
        "mode": report_mode,
        "new_files": new_records,
        "modified_files": updated_records,
        "stale_records": stale_records,
        "unchanged_files": unchanged_count,
        "broken_imports": broken_imports,
        "circular_dependencies": circular_dependencies,
        "missing_headers": missing_headers,
        "malformed_headers": malformed_headers,
        "css_analysis": css_analysis,
        "reclassification_candidates": reclassification_candidates,
        "reconciliation": {
            "unregistered_files": [p for _, _, p in new_records],
            "missing_files": [p for _, _, p in stale_records],
            "reclassified_records": reclassified_records,
            "pruned_records": pruned_records,
            "duplicate_ids": duplicate_ids,
            "orphaned_references": orphaned_references,
            "changed_records": changed_records,
            "reconciliation_required": reconciliation_required,
        },
        "summary": summary,
        "committed": bool(should_commit),
    }
    if should_commit:
        result["updated_registries"] = modified_counts
        result["committed_files"] = committed_files
    return result


def _wire_detected_edge(src_cat: str, src_rec: Dict[str, Any], tgt_cat: str, tgt_id: str) -> None:
    field_map: Dict[Tuple[str, str], str] = {
        ("pages", "components"): "components_used",
        ("pages", "functionalities"): "functionalities_used",
        ("pages", "stylesheets"): "stylesheets_used",
        ("pages", "assets"): "assets_used",
        ("pages", "pages"): "dependencies",
        ("components", "components"): "child_components",
        ("components", "functionalities"): "functionalities_used",
        ("components", "stylesheets"): "associated_stylesheets",
        ("components", "assets"): "assets_used",
        ("functionalities", "functionalities"): "dependencies",
        ("stylesheets", "stylesheets"): "related_stylesheets",
    }
    target_field = field_map.get((src_cat, tgt_cat))
    if target_field:
        cur = tm.unique_list(src_rec.get(target_field))
        if tgt_id not in cur:
            cur.append(tgt_id)
        src_rec[target_field] = cur


def format_scan_report(result: Dict[str, Any], as_json: bool = False) -> str:
    if as_json:
        return json.dumps(result, indent=2, ensure_ascii=False)

    summary = result.get("summary") or {}
    deps_sum = summary.get("dependencies") or {}
    styles_sum = summary.get("styles") or {}
    headers_sum = summary.get("headers") or {}

    lines = [
        "PROJECT SCAN COMPLETE",
        f"OPERATION: SCAN ({result['mode']})",
        f"PROJECT: {result['project']}",
        f"NEW_DISCOVERED: {len(result['new_files'])}",
        f"MODIFIED_SYNCED: {len(result['modified_files'])}",
        f"UNCHANGED_SKIPPED: {result['unchanged_files']}",
        f"STALE_RECORDS: {len(result['stale_records'])}",
        f"BROKEN_IMPORTS: {deps_sum.get('broken_imports', len(result.get('broken_imports') or []))}",
        f"CIRCULAR_DEPENDENCIES: {deps_sum.get('circular_dependencies', len(result.get('circular_dependencies') or []))}",
        f"MISSING_HEADERS: {headers_sum.get('missing', len(result.get('missing_headers') or []))}",
        f"MALFORMED_HEADERS: {headers_sum.get('malformed', len(result.get('malformed_headers') or []))}",
        f"CSS_MISSING_CLASSES: {styles_sum.get('missing_classes', 0)}",
        f"CSS_UNUSED_CLASSES: {styles_sum.get('potentially_unused_classes', 0)}"
        + (" (uncertain: dynamic classes)" if (result.get("css_analysis") or {}).get("unused_classes_uncertain") else ""),
        f"RECLASSIFICATION_CANDIDATES: {len(result.get('reclassification_candidates') or [])}",
        f"RECONCILIATION_REQUIRED: {summary.get('reconciliation_required', False)}",
    ]
    for cat, rid, path in result["new_files"][:15]:
        lines.append(f"  + [{cat}] {rid} ({path})")
    if len(result["new_files"]) > 15:
        lines.append(f"  ... and {len(result['new_files']) - 15} more new records")
    for cat, rid, path in result["stale_records"]:
        lines.append(f"  ! [STALE:{cat}] {rid} ({path})")
    for bi in (result.get("broken_imports") or [])[:10]:
        lines.append(f"  ! [BROKEN_IMPORT] {bi['file']} -> {bi['specifier']}")
    for cyc in (result.get("circular_dependencies") or [])[:10]:
        lines.append(f"  ! [CYCLE] {' -> '.join(cyc)}")
    for mh in (result.get("malformed_headers") or [])[:10]:
        lines.append(f"  ! [MALFORMED_HEADER] {mh['file']}: {mh['reason']}")

    if result.get("committed"):
        upd = result.get("updated_registries") or {}
        if upd:
            lines.append("\nUPDATED:")
            for fname, cnt in upd.items():
                lines.append(f"- {fname}: {cnt} record{'s' if cnt != 1 else ''}")
        lines.append("\nVALIDATION: PASSED")
        lines.append("TRANSACTION: COMMITTED")
    else:
        lines.append("\nTRANSACTION: DRY_RUN (no changes written)")
    return "\n".join(lines)


def _build_cli() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Project Intelligence Automated Directory & Relationship Scanner"
    )
    parser.add_argument("project", help="Registered project identifier")
    parser.add_argument("--root", type=Path, default=None, help="Override ProjectIntelligence root")
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument(
        "--incremental",
        action="store_true",
        help="Only inspect new or hash-changed files (default)",
    )
    mode_group.add_argument(
        "--full",
        action="store_true",
        help="Re-parse all tracked project files while preserving AI metadata",
    )
    mode_group.add_argument(
        "--discover",
        action="store_true",
        help="Detect unregistered and stale files without modifying registries",
    )
    mode_group.add_argument(
        "--reconcile",
        action="store_true",
        help="Reconcile filesystem state, headers, imports, CSS, and relationships",
    )
    parser.add_argument("--dry-run", action="store_true", help="Preview scan changes without writing")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Atomically commit changes during --reconcile via RegistryTransaction",
    )
    parser.add_argument(
        "--prune-missing",
        action="store_true",
        help="Delete missing-on-disk records during --reconcile --apply (source files untouched)",
    )
    parser.add_argument(
        "--require-headers",
        action="store_true",
        help="Skip registering unregistered files lacking a valid @type:/@description: header",
    )
    parser.add_argument(
        "--exclude-dirs",
        nargs="*",
        default=None,
        help="Additional directory names to exclude",
    )
    parser.add_argument(
        "--extensions",
        nargs="*",
        default=None,
        help="Restrict scan to specific file extensions (e.g. .tsx .css)",
    )
    parser.add_argument("--json", action="store_true", help="Output JSON report")
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    parser = _build_cli()
    args = parser.parse_args(argv)
    if args.discover:
        mode = "discover"
    elif args.full:
        mode = "full"
    elif args.reconcile:
        mode = "reconcile"
    else:
        mode = "incremental"
    try:
        res = scan_project(
            project_id=args.project,
            base_dir=args.root,
            mode=mode,
            dry_run=args.dry_run,
            extra_excludes=args.exclude_dirs,
            allowed_extensions=args.extensions,
            apply=args.apply,
            prune_missing=args.prune_missing,
            require_headers=args.require_headers,
        )
        print(format_scan_report(res, as_json=args.json))
        return 0
    except tm.RegistryError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
