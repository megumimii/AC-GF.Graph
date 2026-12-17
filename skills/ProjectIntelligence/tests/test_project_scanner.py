#!/usr/bin/env python3
"""Comprehensive stdlib unittest suite for ProjectIntelligence scanner, reconciler,
dependency analyzer, validator, and atomic rollback guarantees.
"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Dict

SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import dependency_analyzer as da  # noqa: E402
import project_scanner as ps  # noqa: E402
import registry_validator as rv  # noqa: E402
import transaction_manager as tm  # noqa: E402


class ProjectScannerSuiteTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.pi_root = self.root / "pi_root"
        self.repo_root = self.root / "sample_app"
        self.pi_root.mkdir(parents=True, exist_ok=True)
        self.repo_root.mkdir(parents=True, exist_ok=True)
        self.project_id = "sample-app"

        # Seed realistic fixture files across all 5 categories
        (self.repo_root / "src" / "assets").mkdir(parents=True)
        (self.repo_root / "src" / "styles").mkdir(parents=True)
        (self.repo_root / "src" / "hooks").mkdir(parents=True)
        (self.repo_root / "src" / "utils").mkdir(parents=True)
        (self.repo_root / "src" / "components").mkdir(parents=True)
        (self.repo_root / "src" / "pages").mkdir(parents=True)

        (self.repo_root / "package.json").write_text(
            json.dumps({"name": "sample-app", "dependencies": {"react": "^19.0.0"}}),
            encoding="utf-8",
        )
        (self.repo_root / "src" / "assets" / "logo.svg").write_text(
            "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
            encoding="utf-8",
        )
        (self.repo_root / "src" / "styles" / "theme.css").write_text(
            "/* @type: Style\n * @description: Base theme variables and card classes\n */\n"
            ":root { --brand: #8b5cf6; }\n"
            ".card, .card-title { color: var(--brand); }\n"
            ".unused-badge { display: inline-flex; }\n",
            encoding="utf-8",
        )
        (self.repo_root / "src" / "hooks" / "useAuth.ts").write_text(
            "// @type: Hook\n// @description: Authentication state hook\n"
            "import { formatUser } from '../utils/formatUser';\n"
            "export function useAuth() { return formatUser('ada'); }\n",
            encoding="utf-8",
        )
        (self.repo_root / "src" / "utils" / "formatUser.ts").write_text(
            "// @type: Utility\n// @description: Normalizes user display labels\n"
            "export function formatUser(name: string) { return name.trim(); }\n",
            encoding="utf-8",
        )
        (self.repo_root / "src" / "components" / "Card.tsx").write_text(
            "/**\n * @type: Component\n * @description: Reusable surface card component\n */\n"
            "import React from 'react';\n"
            "import '../styles/theme.css';\n"
            "import logo from '../assets/logo.svg';\n"
            "interface CardProps { title: string; elevated?: boolean; }\n"
            "export function Card({ title }: CardProps) {\n"
            "  return <div className='card'><img src={logo} /><h2 className='card-title'>{title}</h2></div>;\n"
            "}\n",
            encoding="utf-8",
        )
        (self.repo_root / "src" / "pages" / "HomePage.tsx").write_text(
            "/**\n * @type: Page\n * @description: Main landing view\n */\n"
            "import React from 'react';\n"
            "import { Card } from '../components/Card';\n"
            "import { useAuth } from '../hooks/useAuth';\n"
            "import '../styles/theme.css';\n"
            "export function HomePage() {\n"
            "  const user = useAuth();\n"
            "  return <main className='home-shell'><Card title={user} /></main>;\n"
            "}\n",
            encoding="utf-8",
        )

        # Register empty project via transaction manager
        tx = tm.RegistryTransaction(
            self.project_id,
            "CREATE_PROJECT",
            base_dir=self.pi_root,
            create_new=True,
        )
        regs = tx.begin()
        regs["project_info"] = tm.build_default_project_info(
            self.project_id,
            str(self.repo_root),
            name="Sample App",
            description="Test fixture project",
        )
        tx.commit(take_backup=False)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def _snapshot_registry_bytes(self) -> Dict[str, bytes]:
        proj_dir = tm.get_project_dir(self.project_id, base_dir=self.pi_root)
        return {
            fname: (proj_dir / fname).read_bytes()
            for fname in tm.REGISTRY_FILENAMES.values()
        }

    def test_01_initial_scan_and_deterministic_registration_order(self) -> None:
        res = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        self.assertTrue(res["committed"])
        categories = [cat for cat, _, _ in res["new_files"]]
        expected_order = [
            "assets",
            "stylesheets",
            "functionalities",
            "functionalities",
            "components",
            "pages",
        ]
        self.assertEqual(categories, expected_order)
        self.assertIn("summary", res)
        self.assertEqual(res["summary"]["files"]["new"], 6)

        regs = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        home = regs["pages"]["records"]["HomePage"]
        self.assertEqual(home["components_used"], ["Card"])
        self.assertEqual(home["functionalities_used"], ["useAuth"])
        self.assertEqual(home["stylesheets_used"], ["theme_css"])
        self.assertIn("home-shell", home["css_classes"])
        self.assertEqual(regs["functionalities"]["records"]["useAuth"]["type"], "hook")
        self.assertEqual(regs["functionalities"]["records"]["formatUser"]["type"], "utility")

    def test_02_header_parsing_preserve_ai_desc_and_require_headers(self) -> None:
        # File without header in hooks/ yet explicitly tagged @type: Component (override heuristic!)
        (self.repo_root / "src" / "hooks" / "BadgeWidget.tsx").write_text(
            "// @TYPE: Component\n// @DESCRIPTION: Widget placed inside hooks dir\n"
            "export const BadgeWidget = () => <span className='card' />;\n",
            encoding="utf-8",
        )
        # File missing header
        (self.repo_root / "src" / "utils" / "noHeader.ts").write_text(
            "export const raw = 42;\n",
            encoding="utf-8",
        )
        # File with malformed @type tag
        (self.repo_root / "src" / "utils" / "badHeader.ts").write_text(
            "/* @type: NotARealType\n * @description: Invalid category label\n */\n"
            "export const bad = true;\n",
            encoding="utf-8",
        )
        # Python # comment style + HTML <!-- --> style unit checks
        py_hdr = ps._parse_file_header("# @type: Service\n# @description: Python service\n")
        self.assertEqual(py_hdr["status"], "valid")
        self.assertEqual(py_hdr["category"], "functionalities")
        self.assertEqual(py_hdr["subtype"], "service")
        html_hdr = ps._parse_file_header("<!-- @type: Page\n@description: Landing HTML -->\n<div/>")
        self.assertEqual(html_hdr["status"], "valid")
        self.assertEqual(html_hdr["category"], "pages")

        # Strict mode (--require-headers) skips files lacking valid headers
        strict_res = ps.scan_project(
            self.project_id,
            base_dir=self.pi_root,
            mode="full",
            require_headers=True,
        )
        new_ids = {rid for _, rid, _ in strict_res["new_files"]}
        self.assertIn("BadgeWidget", new_ids)
        self.assertNotIn("noHeader", new_ids)
        self.assertNotIn("badHeader", new_ids)
        self.assertIn("src/utils/noHeader.ts", strict_res["missing_headers"])
        self.assertTrue(any(m["file"] == "src/utils/badHeader.ts" for m in strict_res["malformed_headers"]))

        # Verify BadgeWidget overrode hooks/ directory heuristic and landed in components
        regs = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        self.assertIn("BadgeWidget", regs["components"]["records"])
        self.assertNotIn("BadgeWidget", regs["functionalities"]["records"])

        # Preserve AI-authored description even if file header description changes
        tx = tm.RegistryTransaction(self.project_id, "UPDATE", base_dir=self.pi_root)
        edit_regs = tx.begin()
        edit_regs["components"]["records"]["Card"]["description"] = "AI-authored bespoke summary"
        edit_regs["components"]["records"]["Card"]["props"]["title"] = "Card heading text"
        tx.commit(take_backup=False)

        (self.repo_root / "src" / "components" / "Card.tsx").write_text(
            "/**\n * @type: Component\n * @description: Overwrite attempt from header\n */\n"
            "interface CardProps { title: string; subtitle?: string; }\n"
            "export function Card({ title }: CardProps) { return <div className='card'>{title}</div>; }\n",
            encoding="utf-8",
        )
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="incremental")
        regs_after = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        card_after = regs_after["components"]["records"]["Card"]
        self.assertEqual(card_after["description"], "AI-authored bespoke summary")
        self.assertEqual(card_after["props"]["title"], "Card heading text")
        self.assertIn("subtitle", card_after["props"])
        self.assertNotIn("elevated", card_after["props"])

    def test_03_incremental_hash_caching_skips_unchanged_files(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        inc = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="incremental")
        self.assertEqual(inc["new_files"], [])
        self.assertEqual(inc["modified_files"], [])
        self.assertEqual(inc["unchanged_files"], 6)

    def test_04_file_creation_and_deletion_detection(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")

        # Create new component & delete formatUser.ts
        (self.repo_root / "src" / "components" / "Footer.tsx").write_text(
            "// @type: Component\n// @description: App footer\nexport const Footer = () => <footer/>;\n",
            encoding="utf-8",
        )
        (self.repo_root / "src" / "utils" / "formatUser.ts").unlink()

        res = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="incremental")
        self.assertEqual([r[1] for r in res["new_files"]], ["Footer"])
        self.assertEqual([r[1] for r in res["stale_records"]], ["formatUser"])
        regs = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        self.assertEqual(regs["functionalities"]["records"]["formatUser"]["file_status"], "missing")

    def test_05_import_addition_and_removal_pruning(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        (self.repo_root / "src" / "components" / "Banner.tsx").write_text(
            "// @type: Component\n// @description: Promo banner\nexport const Banner = () => <div/>;\n",
            encoding="utf-8",
        )
        # Add Banner import and remove Card import from HomePage
        (self.repo_root / "src" / "pages" / "HomePage.tsx").write_text(
            "/**\n * @type: Page\n * @description: Main landing view\n */\n"
            "import { Banner } from '../components/Banner';\n"
            "import { useAuth } from '../hooks/useAuth';\n"
            "export function HomePage() { useAuth(); return <Banner />; }\n",
            encoding="utf-8",
        )
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="incremental")
        regs = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        home = regs["pages"]["records"]["HomePage"]
        self.assertEqual(home["components_used"], ["Banner"])
        self.assertEqual(home["stylesheets_used"], [])
        self.assertNotIn("HomePage", regs["components"]["records"]["Card"]["pages_using_it"])
        self.assertIn("HomePage", regs["components"]["records"]["Banner"]["pages_using_it"])

    def test_06_reclassification_and_rename_migration(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")

        # Change Card.tsx @type from Component -> Page
        (self.repo_root / "src" / "components" / "Card.tsx").write_text(
            "/**\n * @type: Page\n * @description: Standalone card page\n */\n"
            "export function Card() { return <div className='card' />; }\n",
            encoding="utf-8",
        )
        dry = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="reconcile", dry_run=True)
        self.assertFalse(dry["committed"])
        self.assertEqual(len(dry["reclassification_candidates"]), 1)
        self.assertEqual(dry["reclassification_candidates"][0]["to_category"], "pages")

        applied = ps.scan_project(
            self.project_id,
            base_dir=self.pi_root,
            mode="reconcile",
            apply=True,
        )
        self.assertTrue(applied["committed"])
        regs = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        self.assertNotIn("Card", regs["components"]["records"])
        self.assertIn("Card", regs["pages"]["records"])
        self.assertNotIn("Card", regs["pages"]["records"]["HomePage"]["components_used"])
        self.assertIn("Card", regs["pages"]["records"]["HomePage"]["dependencies"])

        val = rv.validate_project_on_disk(self.project_id, base_dir=self.pi_root)
        self.assertTrue(val["valid"], msg=val["errors"])

    def test_07_css_class_analysis_and_dynamic_uncertainty(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")

        # Add dynamic className={...} alongside static className on Card and missing class on HomePage
        (self.repo_root / "src" / "components" / "Card.tsx").write_text(
            "/**\n * @type: Component\n * @description: Dynamic card\n */\n"
            "import '../styles/theme.css';\n"
            "export function Card({ active }: { active: boolean }) {\n"
            "  return <div className='card'><span className={`card-title ${active ? 'card-active' : ''}`} /></div>;\n"
            "}\n",
            encoding="utf-8",
        )
        res = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="incremental")
        css = res["css_analysis"]
        self.assertEqual(css["declared_classes"], ["card", "card-title", "unused-badge"])
        self.assertIn("home-shell", css["missing_classes"])
        self.assertIn("unused-badge", css["potentially_unused_classes"])
        self.assertIn("card-title", css["potentially_unused_classes"])
        self.assertEqual(css["uncertain_dynamic_files"], ["src/components/Card.tsx"])
        self.assertTrue(css["unused_classes_uncertain"])

        # Remove .unused-badge and .card-title from theme.css and verify CSS selectors prune cleanly
        (self.repo_root / "src" / "styles" / "theme.css").write_text(
            "/* @type: Style\n * @description: Trimmed theme\n */\n"
            ".card { color: purple; }\n",
            encoding="utf-8",
        )
        res2 = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="incremental")
        self.assertEqual(res2["css_analysis"]["declared_classes"], ["card"])
        self.assertEqual(res2["css_analysis"]["potentially_unused_classes"], [])

    def test_08_broken_imports_and_circular_dependency_detection(self) -> None:
        (self.repo_root / "src" / "utils" / "cycleA.ts").write_text(
            "// @type: Utility\n// @description: Cycle node A\n"
            "import { b } from './cycleB';\n"
            "import { ghost } from './doesNotExist';\n"
            "export const a = () => b + ghost;\n",
            encoding="utf-8",
        )
        (self.repo_root / "src" / "utils" / "cycleB.ts").write_text(
            "// @type: Utility\n// @description: Cycle node B\n"
            "import { a } from './cycleA';\n"
            "export const b = () => a;\n",
            encoding="utf-8",
        )
        res = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        self.assertTrue(
            any(
                bi["file"] == "src/utils/cycleA.ts" and bi["specifier"] == "./doesNotExist"
                for bi in res["broken_imports"]
            )
        )
        self.assertIn(["cycleA", "cycleB", "cycleA"], res["circular_dependencies"])

        # Verify dependency_analyzer CLI cycles subcommand
        exit_code = da.main(["--root", str(self.pi_root), "cycles", self.project_id, "--json"])
        self.assertEqual(exit_code, 0)

        # Verify registry_validator surfaces both WARNING codes without failing validity
        val = rv.validate_project_on_disk(self.project_id, base_dir=self.pi_root)
        self.assertTrue(val["valid"])
        warn_codes = {w["code"] for w in val["warnings"]}
        self.assertIn("BROKEN_IMPORT", warn_codes)
        self.assertIn("CIRCULAR_DEPENDENCY", warn_codes)

    def test_09_full_rescan_reconstruction(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        # Corrupt derived edge list in JSON manually, then reconstruct via --full
        tx = tm.RegistryTransaction(self.project_id, "TEST_CORRUPT", base_dir=self.pi_root)
        regs = tx.begin()
        regs["pages"]["records"]["HomePage"]["components_used"] = []
        regs["components"]["records"]["Card"]["pages_using_it"] = []
        tx.commit(take_backup=False)

        res = ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        self.assertTrue(res["committed"])
        rebuilt = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        self.assertEqual(rebuilt["pages"]["records"]["HomePage"]["components_used"], ["Card"])
        self.assertEqual(rebuilt["components"]["records"]["Card"]["pages_using_it"], ["HomePage"])

    def test_10_reconcile_dry_run_vs_apply_and_prune_missing(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        (self.repo_root / "src" / "utils" / "formatUser.ts").unlink()
        (self.repo_root / "src" / "components" / "Chip.tsx").write_text(
            "// @type: Component\n// @description: Tag chip\nexport const Chip = () => <span/>;\n",
            encoding="utf-8",
        )

        before_bytes = self._snapshot_registry_bytes()
        dry = ps.scan_project(
            self.project_id,
            base_dir=self.pi_root,
            mode="reconcile",
            dry_run=True,
            prune_missing=True,
        )
        self.assertFalse(dry["committed"])
        self.assertEqual(dry["mode"], "RECONCILE_DRY_RUN")
        self.assertTrue(dry["summary"]["reconciliation_required"])
        self.assertEqual(before_bytes, self._snapshot_registry_bytes())

        applied = ps.scan_project(
            self.project_id,
            base_dir=self.pi_root,
            mode="reconcile",
            apply=True,
            prune_missing=True,
        )
        self.assertTrue(applied["committed"])
        self.assertEqual(applied["mode"], "RECONCILE")
        self.assertEqual(applied["reconciliation"]["pruned_records"][0]["id"], "formatUser")

        regs = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        self.assertNotIn("formatUser", regs["functionalities"]["records"])
        self.assertIn("Chip", regs["components"]["records"])
        self.assertNotIn("formatUser", regs["functionalities"]["records"]["useAuth"]["dependencies"])
        # Physical files untouched except what our test deleted beforehand
        self.assertTrue((self.repo_root / "src" / "components" / "Chip.tsx").is_file())

    def test_11_compact_context_retrieval(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        regs = tm.load_project_registries(self.project_id, base_dir=self.pi_root)
        graph = da.DependencyGraph(regs)
        ctx = graph.build_context_bundle("HomePage")

        expected_keys = {
            "target",
            "category",
            "file",
            "description",
            "direct_dependencies",
            "direct_dependents",
            "components",
            "functionalities",
            "stylesheets",
            "assets",
            "relevant_files",
            "edges",
        }
        self.assertEqual(set(ctx.keys()), expected_keys)
        self.assertEqual(ctx["target"], "HomePage")
        self.assertEqual(ctx["components"], ["Card"])
        self.assertIn("useAuth", ctx["functionalities"])
        self.assertIn("formatUser", ctx["functionalities"])
        self.assertEqual(ctx["stylesheets"], ["theme_css"])
        self.assertIn("src/pages/HomePage.tsx", ctx["relevant_files"])
        self.assertIn("src/components/Card.tsx", ctx["relevant_files"])
        self.assertEqual(
            da.main(["context", self.project_id, "HomePage", "--root", str(self.pi_root), "--json"]),
            0,
        )

    def test_12_fault_injected_rollback_and_backup_id_validation(self) -> None:
        ps.scan_project(self.project_id, base_dir=self.pi_root, mode="full")
        before = self._snapshot_registry_bytes()

        # Fault-inject mid-commit failure after first file replace
        tx = tm.RegistryTransaction(self.project_id, "TEST_FAULT", base_dir=self.pi_root)
        regs = tx.begin()
        regs["project_info"]["description"] = "Should roll back"
        regs["pages"]["records"]["HomePage"]["description"] = "Should also roll back"
        tx._fault_after_files = 1
        with self.assertRaises(tm.TransactionError):
            tx.commit(take_backup=True)

        self.assertEqual(before, self._snapshot_registry_bytes())
        val = rv.validate_project_on_disk(self.project_id, base_dir=self.pi_root)
        self.assertTrue(val["valid"])

        # Backup ID traversal & invalid format checks
        for bad_id in ("", ".", "..", "../evil", "foo/bar", r"foo\bar", "2026..evil"):
            with self.assertRaises(tm.TransactionError):
                tm.validate_backup_id(bad_id)
            with self.assertRaises(tm.TransactionError):
                tm.rollback_from_backup(self.project_id, backup_id=bad_id, base_dir=self.pi_root)

        self.assertEqual(
            tm.validate_backup_id("20261217T000000Z_scan_full"),
            "20261217T000000Z_scan_full",
        )


if __name__ == "__main__":
    unittest.main()
