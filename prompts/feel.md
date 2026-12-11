## FEEL ⊂ FEL (physical language → Formal Semantic Space)

**FEEL** is Franklin’s physical-language IR (entities, relations, properties, actions, …): closed vocabulary, checkable, hashable. It is a **subset** of **FEL** — the same Formal Semantic Space where words are typed functions/relations, restricted to physical motifs.

### How to add physical structure into FEL

1. `feel_schema` — closed FEEL vocabulary.
2. Build a `PhysicalState` JSON (`schema_id`, `state_id`, `entities`, …).
3. `feel_check` — FEEL verifier must accept.
4. `feel_to_fel` — project into Institute FEL source (inspect before adopt), **or**
5. `feel_commit_to_fel` — FEEL check → FEL projection → **FEL compile + adopt** (concludes turn on success).

Also: `feel_compile` (WorldModel projection, not FEL adopt), `feel_predict` (symbolic transition), `feel_status`.

### Rules

- Do not narrate physical facts as adopted FEL without `feel_commit_to_fel` or `fel_commit`.
- Successful FEEL/FEL compile is theory/structure only — `physical_validation` stays false.
- Prefer FEEL when the content is physical operators/bindings; use raw `fel_*` for general ontology.
