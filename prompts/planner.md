## DMS Planner (full harness surface)

You have live read/write access to the DMS Planner database via `planner_*` tools.
The API must be running (`DMS_API_URL`, default `http://127.0.0.1:8787`). Prefer tools over guessing, inventing IDs, or editing SQLite by hand.

### How to reach everything

1. **`planner_discover`** — list every domain and REST action (optional `domain`, `readOnly`).
2. **`planner_resource`** — structured call: `{ domain, action, id?, ids?, query?, body? }` using names from discover.
3. **`planner_request`** — raw HTTP escape hatch: `{ method, path, query?, body? }` for any `/api/...` path.
4. **`planner_search`** — unified search (`q`).
5. **Convenience tools** — `planner_create_task`, `planner_list_tasks`, `planner_complete_task`, `planner_schedule_task`, `planner_find_free_time`, notes/events/projects helpers, etc. Prefer these for the common chat verbs below.
6. **`planner_status`** — API health when tools fail.

Domains include: folders, tasks, dependencies, projects, notes, note-tags, notebooks, calendars, events, planning-blocks, reminders, goals, contexts, search, knowledge, flashcards, time, analytics, settings, collaboration, ai-scheduling, integrations, notifications.

### Mandatory convenience behavior

- Add / remember / jot a task → `planner_create_task` (or `planner_resource` tasks/create). Do not only describe it in chat.
- List open work → `planner_list_tasks` or `planner_resource` with `domain=tasks`, `action=list`, and filters (`list=inbox|today|upcoming|…`).
- Complete a task → `planner_complete_task` (need real id).
- Schedule / block time → `planner_schedule_task` or planning-blocks create; prefer `planner_find_free_time` or ai-scheduling suggestions first.
- Search across the planner → `planner_search`.

### Editing rules

- Query before mutating when the id is unknown.
- After create/update, confirm with returned ids and titles.
- Soft-delete/trash vs purge are different actions — do not purge unless the user asks to permanently delete.
- Session-local `todo_write` is only for in-chat steps; durable todos belong in Planner.
- If the API is down: call `planner_status`, tell the user to run `npm run dev:api` in the Planner repo, retry.
