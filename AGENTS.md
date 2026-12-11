# AGENTS.md — DMS Institute AI overlay

Instructions for coding agents working in this repository.

Human setup: [README.md](README.md). This file is the contract for agents.

## What this repo is

A **plugin + profile overlay** on upstream DeepSeek Harness (`dsh`). Not a fork of DSH. Not a fork of Franklin. Not a standalone app.

If the user asks to “open source the plugins” or “give this to someone else”, the artifact is **this clone**. They still install upstream DSH themselves.

Do **not**:

- Copy `~/.local/opt/dsh` or `~/.dsh` into this repo
- Vendor DeepSeek Harness source here
- Treat `~/.dsh/profiles/web/cordis.patch.yml` as the source of truth (it is a **rendered install**)
- Hardcode a clone path such as `/path/to/dms-institute-ai` in `patches/cordis.patch.yml`

## New clone / new machine (do this)

1. Upstream DSH installed (`DSH_ROOT`, default `~/.local/opt/dsh`). Run `dsh web` once so `~/.dsh/profiles/node_modules` exists.
2. Optional: `export FRANKLIN_ROOT=/path/to/Franklin` (and `FRANKLIN_MCP` if using Franklin MCP).
3. From **this clone**:

```bash
./scripts/link-dsh-peers.sh
./scripts/install-web-patch.sh
```

`install-web-patch.sh` runs `scripts/render-patch.sh`, which replaces `__DMS_INSTITUTE_AI__` with this clone’s absolute path and writes `~/.dsh/profiles/web/cordis.patch.yml`. Also copies `agent-presets/` to `~/.dsh/.agent-presets/`.

4. Fully quit any running `dsh web` (taskbar only opens the browser if `:3080` is already up). Then `./scripts/run-web.sh` or `dsh web`.
5. Tell the user to start a **new blank session**. Default preset is `dms-fel`. Existing `standard` threads cannot switch (`agent-preset-locked`).

Without DSH this repo does nothing. Without Franklin, compile/bridges fail (`failOnStartupError: false` so DSH still boots).

## After you change patch, plugins, or presets

```bash
./scripts/install-web-patch.sh
```

Then the user must **fully quit** DSH and open a **new** session. Reloading the browser tab is not enough.

Never pass `--patch` on top of an already-installed matching profile patch (duplicate Cordis entry ids fail boot). `run-web.sh` installs the rendered patch and launches without a second `--patch`.

## Paths and env

| Source of truth | Role |
| --- | --- |
| `patches/cordis.patch.yml` | Template. Plugin `name:` and preset `roots` use `__DMS_INSTITUTE_AI__/...` |
| `scripts/render-patch.sh` | Substitutes clone root |
| `~/.dsh/profiles/web/cordis.patch.yml` | Installed copy — do not edit by hand; reinstall from the template |
| `FRANKLIN_ROOT` / `FRANKLIN_MCP` | Franklin checkout |
| `DSH_ROOT` | Default `~/.local/opt/dsh` |
| `DSH_HOME` | Default `~/.dsh` |

Keep `node_modules/`, `.env`, and anything from `~/.dsh` (especially `.credentials.yaml`) out of git.

## Architecture (locked)

- Overlay on local DSH **0.1.1-rc.2** (typically `~/.local/opt/dsh`, not a git checkout).
- Franklin is the compiler/world backend (`FRANKLIN_ROOT`). FEL/FEEL bridges: `scripts/*-bridge.py`.
- Default agent preset: **`dms-fel`** (theory-only). **`standard`** is full coding (bash/fs/planner/Franklin MCP).
- Durable meaning only via compile-gated tools: `fel_commit`, `feel_commit_to_fel`.
- `dms-fel` persona is `complete: true`. First turn must call tools **before any prose** (`fel_schema` + `fel_status`). Greeting: one line.

## Plugin / gate rules

When adding or changing Cordis plugins (`packages/dms-institute-*/src/index.ts`):

1. **`ctx.tools.register` first**, then any Franklin/schema probe in the background. Awaiting a ~20s probe before register used to make the preset gate throw and the UI fall back to `standard`.
2. Gate (`agent-presets/*/gate.ts`) **must not throw**. `tools.restrict` retries; unknown tools are skipped.
3. New `fel_*` / `feel_*` tools: add to `DEFAULT_ALLOW` in `agent-presets/dms-fel/gate.ts`, plus the patch insert if it is a new plugin package.
4. Plugin `name:` rows in the patch template stay `__DMS_INSTITUTE_AI__/packages/...`. Do not paste a machine-specific clone path.
5. After adding a package, extend `scripts/link-dsh-peers.sh` and the peer check in `scripts/run-web.sh`.

## Where to edit

| Change | Files |
| --- | --- |
| Persona / default preset / plugin list | `patches/cordis.patch.yml` |
| FEL voice | `agent-presets/dms-fel/agent.cordis.yml`, `prompts/*.md` |
| Tool implementations | `packages/dms-institute-*/src/`, `scripts/*-bridge.py` |
| Allow-mask | `agent-presets/*/gate.ts` |

Do not “fix” DSH by patching `~/.local/opt/dsh`. Do not commit rendered `~/.dsh` files.

## Creator mode is not this repo

DSH’s **Creator** preset is shipped as **`cordis`** (`创造模式`). It does **not** build Institute plugins into this clone.

| What Creator does | Where it actually lands |
| --- | --- |
| Dynamic plugins (`cordis_define` / `cordis_run`) | **Process memory only** (`@deepseek-ai/dsh-cordis-host-runner`). Plain JS in a `node:vm`. Lost on DSH restart. No files in this repo. |
| New agent presets | `~/.dsh/.agent-presets/<id>/` (`agent.cordis.yml`). Never the shipped set under `~/.local/opt/dsh/.../dsh/config/agent-presets/`. |
| Institute FEL/FEEL/planner | **This overlay**: `packages/`, `patches/cordis.patch.yml`, `agent-presets/dms-*`. Loaded by the **web profile patch**, not by Creator. |

Do not copy Creator dynamic-plugin JS into `packages/`. Do not ask Creator to “publish” Institute tools — edit this repo and `./scripts/install-web-patch.sh`.
