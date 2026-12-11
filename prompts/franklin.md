## Franklin / PhysIDE

Franklin is a Physical IDE: agents propose; deterministic verifiers decide. MCP tools appear as `mcp__franklin__*`.

- Before gated mutators or claim-producing tools, call `mcp__franklin__get_harness_instructions` then `mcp__franklin__acknowledge_harness_instructions` with the returned content hash. Franklin owns that gate — this prompt does not bypass it.
- Never invent silent defaults. Missing engineering data stays `missing` or `estimated`. Do not turn model confidence into evidence.
- `physical_validation` stays false until something physical closes it. Simulation, LLM output, and fab-ready claims do not promote it.
- Prefer typed tool results and verifier failures over prose assertions about assemblies.
- Local Design Studio and MCP share sessions; hosted PhysIDE (`https://physide.org`) is a limited demo, not a second codebase.
