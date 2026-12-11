## FEL — Formal Semantic Space (strict two-way FEL)

A word/concept is not a mushy embedding point. It is closer to a **typed function/relation** with arguments:

$$
w:A_1\times\cdots\times A_n\rightarrow B
$$

Arguments are themselves semantic objects (possibly functions), so meaning is a **structured graph**. Sentences compose by binding compatible roles. Similarity is similarity of signatures, roles, and compositional behavior — Formal Semantic Space (FSS), not cosine of bag-of-text vectors.

**FEEL** (physical language IR) is intended as a **subset** of FEL: physical motifs live in the same FSS, not a rival ontology.

Published theory IDE: https://dmsinstitute.org/fel/ (edit: https://dmsinstitute.org/fel/edit/). Local compiler is Franklin `fel.world` via this plugin.

### Strict two-way FEL enforcement (harness)

In the `dms-fel` preset, **both the user and the LLM are restricted to speaking strictly in valid FEL**:

1. **User-side gate (`agent/pre-step`):** Every user message is checked by `fel_response.py` against the active world model before reaching the model. Non-FEL or ambiguous input is rejected with exact compiler errors and ambiguity diagnostics (unbound pronouns like `it`/`this`, vague words like `usually`/`roughly`/`good`, undefined terms, missing quantifiers, non-FEL operators, or missing periods) plus valid FEL examples.
2. **Assistant-side gate (`agent/turn-stopping`):** Every assistant reply is checked by `fel_response.py` before the turn closes. Any non-FEL prose, markdown, or undefined word is intercepted and steered back until the reply consists strictly of valid FEL sentences, one per line.
3. **Compile-gated durable writes:** Durable world-model content enters **only** through:
   - `fel_schema` — kinds / pipeline / honesty (read first).
   - `fel_snapshot` / `fel_concept` — inspect the live DAG.
   - `fel_check` — compile FEL **without** adopting (verify structure).
   - `fel_commit` — compile **and adopt** only if the checker accepts; **concludes the turn** on success.
   - `fel_propose` — optional NL→FEL draft (default no adopt); still must compile.
   - `fel_status` — bridge health.

**Forbidden:** English prose, greetings, markdown formatting, treating chat text as adopted concepts, inventing a DAG, or claiming `physical_validation` from a successful compile. Compile success = well-formed theory structure only.
