# DMS Institute AI

Plugin + profile overlay for upstream **DeepSeek Harness** (`dsh`). Persona, Franklin MCP,
strict **FEL** tools, FEEL, and a DMS Planner plugin.

This is **not** a fork of `deepseek-ai/DeepSeek-Harness`, and it is **not** a standalone app.
People install upstream DSH themselves, clone this repo, then load it as a web-profile patch.

Pinned against local `@deepseek-ai/dsh` **0.1.1-rc.2** (developer preview; expect breaking RC upgrades).

Coding agents: read **[AGENTS.md](AGENTS.md)** before changing plugins, presets, or the patch (how to install a new clone, what not to fork).

## Getting started (new machine)

### 1. Install DeepSeek Harness

Install whatever DeepSeek publishes for the developer preview (this overlay targets **0.1.1-rc.2**).
Typical install root: `~/.local/opt/dsh`. Override with `DSH_ROOT` if yours is elsewhere.

Run `dsh web` once so `~/.dsh/profiles/node_modules` exists, then sign in / set a DeepSeek API key.

### 2. Clone this overlay

```bash
git clone <this-repo> dms-institute-ai
cd dms-institute-ai
```

Do not copy `~/.dsh` from someone else (sessions, settings, **`.credentials.yaml`**).

### 3. Optional: Franklin and Planner

Live `fel_*` / `feel_*` tools need a Franklin checkout:

```bash
export FRANKLIN_ROOT=/path/to/Franklin
export FRANKLIN_MCP="$FRANKLIN_ROOT/scripts/franklin-mcp"   # optional full Physical IDE MCP
```

If `FRANKLIN_ROOT` is unset, the patch defaults to `../franklin`. Set the env vars if your Franklin checkout lives elsewhere.

Planner is optional (`DMS_API_URL`, default `http://127.0.0.1:8787`).

### 4. Link, install, launch

Plugin paths are **not** hardcoded. `install-web-patch.sh` replaces `__DMS_INSTITUTE_AI__` with
**this clone’s** absolute path, then writes `~/.dsh/profiles/web/cordis.patch.yml`.

```bash
./scripts/link-dsh-peers.sh
./scripts/install-web-patch.sh
```

Fully quit any already-running `dsh web` (the taskbar icon only opens the browser if `:3080` is up):

```bash
# example — adjust if your DSH_ROOT differs
pkill -f "${DSH_ROOT:-$HOME/.local/opt/dsh}/app/node_modules/@deepseek-ai/dsh/lib/bin.js web"
ss -ltnp | grep 3080   # should print nothing
```

Then:

```bash
./scripts/run-web.sh
# or, after install: dsh web
# taskbar / dsh-launcher is the same web profile
```

### 5. New blank session

Start a **new** chat. Default preset is **`dms-fel`** (theory-only). Switch to **`standard`** for bash / fs / planner / Franklin MCP.

A session that already ran under `standard` cannot change preset (`agent-preset-locked`). Leave it.

Without Franklin you still get DSH + persona/tools, but compile/bridges fail.
Without DSH this repo does nothing.

## Daily use

| Preset | Tools |
| --- | --- |
| `dms-fel` (default) | theory-only FEL/FEEL (+ `ask_user_question`) |
| `standard` | full coding agent, planner, Franklin MCP |

Durable meaning only via `fel_commit` / `feel_commit_to_fel`.

After changing patch or presets, quit DSH fully and open a **new** session.

## What to publish vs keep private

**Publish this repo:** plugins, `patches/cordis.patch.yml`, `agent-presets/`, `prompts/`, `scripts/`.

| Keep private | Why |
| --- | --- |
| `~/.local/opt/dsh` | Installed Harness (not a git checkout). Upstream is `deepseek-ai/DeepSeek-Harness`. |
| `~/.dsh` | Profile, sessions, **`.credentials.yaml`**. |
| `~/.dsh/profiles/web/cordis.patch.yml` | Rendered install (clone path substituted). |
| `~/.dsh/.agent-presets/` | Installed copy of `dms-fel`. |
| `node_modules/`, `.env` | Local / secrets. |

Franklin stays a separate checkout (`FRANKLIN_ROOT`). These plugins talk to it; they are not a fork of DSH or Franklin.

## Layout

```
AGENTS.md                             # contract for coding agents (new clone, paths)
patches/cordis.patch.yml              # persona + plugins; __DMS_INSTITUTE_AI__ substituted at install
agent-presets/dms-fel/                # theory-only (tool allow-mask)
packages/dms-institute-instructions/  # Franklin operating prompt
packages/dms-institute-fel/           # strict FEL (fel_commit)
packages/dms-institute-feel/          # FEEL ⊂ FEL (feel_commit_to_fel)
packages/dms-institute-planner/       # Planner HTTP API
prompts/                              # persona + Franklin / FEL / FEEL / Planner
scripts/fel-bridge.py
scripts/feel-bridge.py
scripts/render-patch.sh               # substitute this clone’s path into the patch
scripts/run-web.sh
scripts/install-web-patch.sh
scripts/install-fel-preset.sh
scripts/link-dsh-peers.sh
```

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `FRANKLIN_ROOT` | `../franklin` if unset | Checkout for FEL/FEEL bridges |
| `FRANKLIN_MCP` | `$FRANKLIN_ROOT/scripts/franklin-mcp` | Franklin stdio MCP |
| `DMS_API_URL` | `http://127.0.0.1:8787` | Planner API |
| `DMS_USER_ID` | `user_dev_local` | Planner user id |
| `DSH_ROOT` | `~/.local/opt/dsh` | Local dsh install |
| `DSH_HOME` | `~/.dsh` | Harness home |

## Model-facing tools

### FEL (strict Formal Semantic Space)

- `fel_schema` / `fel_snapshot` / `fel_concept` / `fel_check` / `fel_commit` / `fel_propose` / `fel_status`

### FEEL ⊂ FEL (physical language → FEL)

- `feel_schema` / `feel_check` / `feel_compile` / `feel_to_fel` / `feel_commit_to_fel` / `feel_predict` / `feel_status`
- `feel_commit_to_fel` checks FEEL, projects to FEL source, FEL-compiles, adopts only on success

### Planner

- `planner_discover` / `planner_resource` / `planner_request` / `planner_search` / `planner_status`
- Convenience: `planner_create_task`, `planner_list_tasks`, …

### Franklin MCP

- `mcp__franklin__…` — full Physical IDE (visible on **`standard`**, masked on `dms-fel`)

## Smoke

1. `./scripts/link-dsh-peers.sh && ./scripts/run-web.sh --dump-config`
2. Dump-config shows `dms-institute-fel`, `agent-presets.default: dms-fel`, and plugin `name:` paths under **this clone**.
3. New chat after a full DSH restart: FEL tools on a **blank** session. Existing `standard` chats cannot switch preset.
4. `fel_check` / `fel_commit` — refuse must not be narrated as success.
