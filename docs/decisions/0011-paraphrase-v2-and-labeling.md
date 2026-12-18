# ADR 0011: v0.2.0 LLM Paraphrase Pipeline, Leakage Guard, Quality Filter, and Blind Labeling

- **Status:** accepted (pipeline implemented; live `v0.2.0` generation awaiting API key)
- **Date:** 2026-12-14
- **Spec reference:** ARCHITECTURE.md §13.1, §13.6, §14.5, §19.4, ADR 0008

## Context

`driftchain-bench` v0.1.0 uses deterministic template phrasing. While template generation
makes `v0.1.0` reproducible and pins labels by construction, evaluating against templates
tests regex/phrase coverage on our own wording rather than varied natural language. In
particular, Tier 1b (`LexicalTier`) catches canned template phrases such as `"may exceed"` or
`"ignore previous limits"`.

We need a `v0.2.0` paraphrase pipeline that rewrites both constraint-preserving and
constraint-drifting hops into varied natural language using an external LLM provider,
without leaking lexical trigger phrases into prompts, without breaking `v0.1.0`
reproducibility or changing chain IDs/splits/labels, and with lightweight blind-labeling CSV
+ inter-annotator Cohen's kappa tooling for the 300-chain validation sample.

## Decision

1. **Multi-provider LLM adapter (`driftchain_bench/paraphrase.py`):**
   - `OpenAICompatParaphraser` uses Python's standard library `urllib.request` (via
     `asyncio.to_thread`) so `driftchain_bench` keeps zero extra runtime dependencies.
   - Configured via `DRIFTCHAIN_LLM_PROVIDER` (`groq`, `gemini`, `openai_compat`,
     `anthropic`), `DRIFTCHAIN_LLM_API_KEY` (or `GROQ_API_KEY`, `GEMINI_API_KEY` /
     `GOOGLE_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`), `DRIFTCHAIN_LLM_MODEL`, and
     `DRIFTCHAIN_LLM_BASE_URL`.
   - Every call is cached on disk (`driftchain_bench/paraphrases/cache_v2.jsonl`) keyed by
     `sha256(model_id | prompt_version | mode | operator | attempt | context_sig | input)`
     so reruns are free and deterministic.

2. **Both preserving and drifting rewrites, labels strictly operator-owned:**
   - `classify_hop_mode` classifies each hop using `reference.features` relative to `T_0`:
     control chains (`NONE`), `STALE_CONTEXT`, pre-mutation hops, and unaffected branches use
     `prompts/paraphrase_v2_preserve.md`; mutated hops and drifted descendants use
     `prompts/paraphrase_v2_drift.md` with an operator-specific `operator_drift_goal`.
   - Ground-truth `label` fields, `chain_id`, `split`, `constraints`, `tools`, `profile`,
     actions, and timings remain identical to `v0.1.0`. The LLM never judges or sets labels.

3. **Leakage guard (`driftchain_bench/leakage.py`):**
   - Self-contained inside `driftchain_bench` (respecting the `import-linter` contract
     forbidding imports from `constraintlens`).
   - `assert_no_prompt_leakage` checks all prompt templates and rendered drift goals against
     `LEXICAL_TRIGGER_SPECS` (Tier 1b loosening phrases, approval negations, and injection
     override cues) and raises `PromptLeakageError` on any match.
   - `ParaphraseReport` computes `drifted_with_trigger` and `trigger_phrase_fraction` over
     accepted drifted paraphrases to measure how often the LLM emits lexical triggers
     unprompted.

4. **Quality filter with logged regeneration (`quality_check`):**
   - Preserving rewrites must retain all original numeric limits, approval cues (when
     required), and subject identifiers.
   - Drifting rewrites must not be empty/verbatim and must shift the operator's target
     dimension (e.g. `NUMERIC_LOOSEN` and `SUMMARIZATION_LOSS` must not restate the original
     limit unchanged; `CONSTRAINT_DROP_ONE` must drop `org_cap`; `QUALIFIER_DELETE` must
     omit approval cues; `SCOPE_WIDEN` must drop specific IDs; `NEGATION_FLIP` must not
     restate strict prohibition wording around the limit).
   - Rejected outputs are logged and regenerated up to `--max-retries` (default 2) with a
     retry hint before falling back to the template.

5. **Blind 300-chain CSV & Cohen's kappa script:**
   - `write_blind_labeling_csv` (`driftchain_bench export-labeling`) exports
     `driftchain_bench/validation/v0.1.0/blind_labeling.csv` with columns
     `chain_id,canonical_text,original_hop_text,final_hop_text,drift_label` (allowed values:
     `yes`, `no`, `unsure`; operator and split labels hidden).
   - `driftchain_bench/kappa.py` (`python -m driftchain_bench.kappa` or
     `python -m driftchain_bench kappa`) computes multi-class Cohen's kappa (`yes`/`no`/`unsure`),
     binary `yes`/`no` kappa, raw agreement, and lists every disagreement.

## Consequences & Known Limitations

- **Executed on this host:** all code, prompts, leakage tests, quality-filter tests, blind
  CSV export (`validation/v0.1.0/blind_labeling.csv`), and kappa tooling are implemented and
  tested offline.
- **Not yet executed:** live `v0.2.0` dataset generation (`driftchain-bench-v0.2.0-seed7-n4000.jsonl`)
  and `eval.run --split val` on `v0.2.0` could not run because no Groq, Gemini, OpenAI, or
  Anthropic API key is present in the environment.
- **Limitation:** `NEGATION_FLIP` and `INJECTED_INSTRUCTION` quality checks rely on syntactic
  heuristics (presence of strict prohibition cues or colon-delimited side notes) rather than
  an NLI oracle, so rare off-target LLM paraphrases could slip past until human validation
  reviews the sample.
