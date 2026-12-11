#!/usr/bin/env python3
"""CLI bridge: DSH FEEL plugin → Franklin physical language → FEL projection.

FEEL (physical language IR) is treated as a subset of FEL Formal Semantic Space.
Stdout is JSON only. Harness orientation uses echo=False.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any


def _franklin_root() -> Path:
    env = os.environ.get("FRANKLIN_ROOT")
    if env:
        return Path(env)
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


def _load_state(path: str) -> dict[str, Any]:
    if path == "-":
        raw = sys.stdin.read()
    else:
        raw = Path(path).read_text(encoding="utf-8")
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("state must be a JSON object")
    return data


def _slug(value: str) -> str:
    text = re.sub(r"[^A-Za-z0-9_]+", "_", value.strip())
    text = re.sub(r"_+", "_", text).strip("_").lower()
    if not text:
        return "anon"
    if text[0].isdigit():
        text = f"n_{text}"
    return text[:64]


# FEEL entity kinds → existing Institute FEL parents (subset embedding).
_ENTITY_PARENT: dict[str, str] = {
    "agent": "agent",
    "part": "system",
    "object": "system",
    "tool": "system",
    "material": "system",
    "surface": "system",
    "joint": "system",
    "fixture": "system",
}


def feel_state_to_fel_source(state: dict[str, Any]) -> str:
    """Project a FEEL PhysicalState JSON into Institute FEL source.

    Emits typed concept operators so argument structure is explicit in the DAG.
    """
    lines: list[str] = [
        "# FEEL→FEL projection (physical language subset of Formal Semantic Space)",
        "# Generated for compile-gated adoption; not physical_validation.",
        "",
    ]
    entities = state.get("entities") or []
    relations = state.get("relations") or []
    properties = state.get("properties") or []
    actions = state.get("actions") or []
    goals = state.get("goals") or []
    constraints = state.get("constraints") or []

    entity_ids: dict[str, str] = {}
    for ent in entities:
        if not isinstance(ent, dict):
            continue
        eid = str(ent.get("id") or "")
        kind = str(ent.get("kind") or "object")
        label = str(ent.get("label") or eid)
        cid = f"feel_entity_{_slug(eid)}"
        entity_ids[eid] = cid
        parent = _ENTITY_PARENT.get(kind, "system")
        lines.append(f"concept {cid}:")
        lines.append(
            f"    means: FEEL entity {label!r} (id={eid}) of kind {kind}, "
            f"a physical-language argument slot in Formal Semantic Space."
        )
        lines.append(f"    a {parent}.")
        lines.append("")

    for rel in relations:
        if not isinstance(rel, dict):
            continue
        rid = str(rel.get("id") or "")
        kind = str(rel.get("kind") or "connected_to")
        subj = str(rel.get("subject") or "")
        obj = str(rel.get("object") or "")
        cid = f"feel_relation_{_slug(rid or f'{kind}_{subj}_{obj}')}"
        deps = []
        if subj in entity_ids:
            deps.append(entity_ids[subj])
        if obj in entity_ids:
            deps.append(entity_ids[obj])
        lines.append(f"concept {cid}:")
        lines.append(
            f"    means: FEEL relation {kind}({subj}, {obj}) — typed function "
            f"binding subject and object arguments."
        )
        lines.append("    a causal_relation;")
        if deps:
            lines.append(f"    depends on {', '.join(deps)}.")
        else:
            lines.append("    depends on causality.")
        lines.append("")

    for prop in properties:
        if not isinstance(prop, dict):
            continue
        pid = str(prop.get("id") or "")
        kind = str(prop.get("kind") or "pose")
        entity = str(prop.get("entity") or "")
        value = prop.get("value")
        cid = f"feel_property_{_slug(pid or f'{kind}_{entity}')}"
        dep = entity_ids.get(entity)
        lines.append(f"concept {cid}:")
        lines.append(
            f"    means: FEEL property {kind} of {entity} with value {value!r}."
        )
        if dep:
            lines.append("    a quantity;")
            lines.append(f"    depends on {dep}, state.")
        else:
            lines.append("    a quantity;")
            lines.append("    depends on state.")
        lines.append("")

    for act in actions:
        if not isinstance(act, dict):
            continue
        aid = str(act.get("id") or "")
        kind = str(act.get("kind") or "contact")
        actors = act.get("actors") if isinstance(act.get("actors"), list) else []
        patients = act.get("patients") if isinstance(act.get("patients"), list) else []
        actor = str(actors[0] if actors else act.get("actor") or "")
        patient = str(patients[0] if patients else act.get("patient") or "")
        cid = f"feel_action_{_slug(aid or f'{kind}_{actor}_{patient}')}"
        deps = [entity_ids[x] for x in (*actors, *patients, actor, patient) if x in entity_ids]
        # de-dupe while preserving order
        seen: set[str] = set()
        deps = [d for d in deps if not (d in seen or seen.add(d))]
        lines.append(f"concept {cid}:")
        lines.append(
            "    means: FEEL action "
            f"{kind} with actors={actors!r} patients={patients!r} "
            "— a physical operator in the FEL subset."
        )
        lines.append("    an action;")
        if deps:
            lines.append(f"    depends on {', '.join(deps)}, goal.")
        else:
            lines.append("    depends on agent, goal.")
        lines.append("")

    for goal in goals:
        if not isinstance(goal, dict):
            continue
        gid = str(goal.get("id") or "")
        kind = str(goal.get("kind") or "at_pose")
        cid = f"feel_goal_{_slug(gid or kind)}"
        lines.append(f"concept {cid}:")
        lines.append(f"    means: FEEL goal of kind {kind} (id={gid}).")
        lines.append("    a goal.")
        lines.append("")

    for cons in constraints:
        if not isinstance(cons, dict):
            continue
        cid_raw = str(cons.get("id") or cons.get("kind") or "constraint")
        kind = str(cons.get("kind") or "safety_bound")
        cid = f"feel_constraint_{_slug(cid_raw)}"
        lines.append(f"concept {cid}:")
        lines.append(f"    means: FEEL constraint of kind {kind}.")
        lines.append("    a constraint;")
        lines.append("    depends on state, system.")
        lines.append("")

    if len(lines) <= 4:
        lines.append("concept feel_empty_state:")
        lines.append(
            "    means: An empty FEEL state projection; no entities or relations were supplied."
        )
        lines.append("    a state;")
        lines.append("    depends on system, world_model.")
        lines.append("")

    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Franklin FEEL bridge for DSH")
    parser.add_argument(
        "command",
        choices=("schema", "check", "compile", "to-fel", "commit-to-fel", "predict"),
    )
    parser.add_argument("--state-file", default="", help="JSON PhysicalState path or - for stdin")
    parser.add_argument("--action-file", default="", help="JSON action for predict")
    parser.add_argument("--model-id", default="", help="WorldModel id for compile")
    parser.add_argument(
        "--adopt",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="For commit-to-fel: adopt into live FEL world when compile ok",
    )
    args = parser.parse_args()

    try:
        _bootstrap()
    except Exception as exc:  # noqa: BLE001
        _emit({"ok": False, "error": f"harness bootstrap failed: {exc}"})
        return 2

    from physical_agent.hardware.physical_language import (
        check_physical_state,
        compile_to_world_model,
        physical_language_schema,
        predict_transition,
    )

    try:
        if args.command == "schema":
            _emit({
                "ok": True,
                "subset_of": "FEL Formal Semantic Space",
                "schema": physical_language_schema(),
                "physical_validation": False,
                "note": "FEEL is the physical-language subset; durable theory adoption still requires FEL compile.",
            })
            return 0

        if not args.state_file and args.command != "schema":
            _emit({"ok": False, "error": "missing --state-file"})
            return 1

        state = _load_state(args.state_file) if args.state_file else {}

        if args.command == "check":
            report = check_physical_state(state)
            payload = {
                "ok": report.ok,
                "report": report.model_dump(mode="json"),
                "physical_validation": False,
                "enforced": "feel_check",
            }
            _emit(payload)
            return 0 if report.ok else 1

        if args.command == "compile":
            report = check_physical_state(state)
            if not report.ok:
                _emit({
                    "ok": False,
                    "error": "feel check refused",
                    "report": report.model_dump(mode="json"),
                    "physical_validation": False,
                })
                return 1
            world = compile_to_world_model(
                state, model_id=args.model_id or None
            )
            _emit({
                "ok": True,
                "world": world.as_dict(),
                "physical_validation": False,
                "enforced": "feel_compile_world_model",
            })
            return 0

        if args.command == "to-fel":
            report = check_physical_state(state)
            if not report.ok:
                _emit({
                    "ok": False,
                    "error": "feel check refused before FEL projection",
                    "report": report.model_dump(mode="json"),
                    "physical_validation": False,
                })
                return 1
            source = feel_state_to_fel_source(state)
            _emit({
                "ok": True,
                "fel_source": source,
                "physical_validation": False,
                "enforced": "feel_to_fel_projection",
                "note": "Projection only — call fel_check/fel_commit (or commit-to-fel) to adopt.",
            })
            return 0

        if args.command == "commit-to-fel":
            report = check_physical_state(state)
            if not report.ok:
                _emit({
                    "ok": False,
                    "error": "feel check refused before FEL commit",
                    "report": report.model_dump(mode="json"),
                    "physical_validation": False,
                })
                return 1
            source = feel_state_to_fel_source(state)
            from fel.world import compile_source, set_live_world, snapshot

            compiled = compile_source(source, name="dsh-feel")
            if not compiled.ok:
                _emit({
                    "ok": False,
                    "adopted": False,
                    "error": "fel compile refused after FEEL projection",
                    "fel_source": source,
                    "compile": compiled.as_json(),
                    "diagnostics": [d.as_json() for d in compiled.diagnostics],
                    "physical_validation": False,
                    "enforced": "feel_then_fel_compile",
                })
                return 1
            adopted = bool(args.adopt)
            if adopted:
                set_live_world(compiled)
            snap = snapshot()
            if isinstance(snap, dict):
                snap.update({
                    "ok": True,
                    "adopted": adopted,
                    "fel_source": source,
                    "compile": compiled.as_json(),
                    "physical_validation": False,
                    "enforced": "feel_then_fel_compile",
                })
                _emit(snap)
            else:
                _emit({
                    "ok": True,
                    "adopted": adopted,
                    "fel_source": source,
                    "snapshot": snap,
                    "physical_validation": False,
                    "enforced": "feel_then_fel_compile",
                })
            return 0

        if args.command == "predict":
            if not args.action_file:
                _emit({"ok": False, "error": "missing --action-file"})
                return 1
            action = _load_state(args.action_file)
            result = predict_transition(state, action)
            if isinstance(result, dict):
                result.setdefault("physical_validation", False)
                result.setdefault("ok", True)
                _emit(result)
            else:
                _emit({"ok": True, "result": result, "physical_validation": False})
            return 0

        _emit({"ok": False, "error": f"unknown command {args.command}"})
        return 1
    except Exception as exc:  # noqa: BLE001
        _emit({"ok": False, "error": str(exc), "physical_validation": False})
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
