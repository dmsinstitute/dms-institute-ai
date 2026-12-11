#!/usr/bin/env python3
"""CLI bridge: DSH FEL plugin → Franklin fel.world (harness-gated).

Stdout is JSON only. Harness orientation is attested with echo=False so the
contract is acknowledged without polluting the JSON channel.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path


def _franklin_root() -> Path:
    env = os.environ.get("FRANKLIN_ROOT")
    if env:
        return Path(env)
    # Default: One Touch checkout used by this machine's Franklin MCP.
    return Path("../franklin")


def _bootstrap() -> None:
    root = _franklin_root()
    src = root / "src"
    if not src.is_dir():
        raise SystemExit(json.dumps({
            "ok": False,
            "error": f"FRANKLIN_ROOT missing src/: {root}",
        }))
    sys.path.insert(0, str(src))
    # Prefer checkout venv site-packages when the launcher is not that venv.
    venv_site = root / ".venv" / "lib"
    if venv_site.is_dir():
        for child in venv_site.iterdir():
            sp = child / "site-packages"
            if sp.is_dir():
                sys.path.insert(0, str(sp))

    from physical_agent.harness_gate import get_and_acknowledge

    get_and_acknowledge(echo=False)


def _emit(payload: object) -> None:
    sys.stdout.write(json.dumps(payload, indent=2, default=str))
    sys.stdout.write("\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Franklin FEL bridge for DSH")
    parser.add_argument(
        "command",
        choices=("schema", "snapshot", "concept", "check", "commit", "propose", "reset"),
    )
    parser.add_argument("--id", default="", help="concept id for concept")
    parser.add_argument("--source", default="", help="FEL source for check/commit")
    parser.add_argument("--request", default="", help="NL request for propose")
    parser.add_argument(
        "--adopt",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="adopt compiled world (commit default true; propose default false)",
    )
    args = parser.parse_args()

    try:
        _bootstrap()
    except Exception as exc:  # noqa: BLE001 — bridge boundary
        _emit({"ok": False, "error": f"harness bootstrap failed: {exc}"})
        return 2

    from fel.world import (
        compile_source,
        live_world,
        propose_from_request,
        schema,
        set_live_world,
        snapshot,
    )

    try:
        if args.command == "schema":
            _emit({"ok": True, **schema(), "physical_validation": False})
            return 0

        if args.command == "snapshot":
            snap = snapshot()
            if isinstance(snap, dict):
                snap.setdefault("physical_validation", False)
                snap.setdefault("ok", True)
                _emit(snap)
            else:
                _emit({"ok": True, "snapshot": snap, "physical_validation": False})
            return 0

        if args.command == "concept":
            if not args.id:
                _emit({"ok": False, "error": "missing --id"})
                return 1
            world = live_world()
            concept = world.get(args.id)
            if concept is None:
                _emit({"ok": False, "error": f"no concept {args.id!r}"})
                return 1
            _emit({
                "ok": True,
                "concept": concept.as_json(),
                "dependents": world.dependents_of(args.id),
                "physical_validation": False,
            })
            return 0

        if args.command in ("check", "commit"):
            source = args.source
            if not source.strip():
                _emit({"ok": False, "error": "missing --source FEL text"})
                return 1
            adopt_default = args.command == "commit"
            adopt = adopt_default if args.adopt is None else bool(args.adopt)
            compiled = compile_source(source, name="dsh-fel")
            if not compiled.ok:
                _emit({
                    "ok": False,
                    "adopted": False,
                    "error": "compile refused",
                    "enforced": "fel_compile",
                    "physical_validation": False,
                    "compile": compiled.as_json(),
                    "diagnostics": [d.as_json() for d in compiled.diagnostics],
                })
                return 1
            adopted = bool(adopt)
            if adopted:
                set_live_world(compiled)
            payload = snapshot()
            if isinstance(payload, dict):
                payload["ok"] = True
                payload["adopted"] = adopted
                payload["compile"] = compiled.as_json()
                payload["physical_validation"] = False
                payload["enforced"] = "fel_compile"
                _emit(payload)
            else:
                _emit({
                    "ok": True,
                    "adopted": adopted,
                    "snapshot": payload,
                    "compile": compiled.as_json(),
                    "physical_validation": False,
                    "enforced": "fel_compile",
                })
            return 0

        if args.command == "propose":
            if not args.request.strip():
                _emit({"ok": False, "error": "missing --request"})
                return 1
            adopt = False if args.adopt is None else bool(args.adopt)
            result = propose_from_request(
                args.request, world=live_world(), adopt=adopt
            )
            if isinstance(result, dict):
                result.setdefault("physical_validation", False)
                _emit(result)
            else:
                _emit({"ok": True, "result": result, "physical_validation": False})
            return 0

        if args.command == "reset":
            _emit({
                **snapshot(live_world(reset=True)),
                "ok": True,
                "physical_validation": False,
            })
            return 0

        _emit({"ok": False, "error": f"unknown command {args.command}"})
        return 1
    except Exception as exc:  # noqa: BLE001 — bridge boundary
        _emit({"ok": False, "error": str(exc), "physical_validation": False})
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
