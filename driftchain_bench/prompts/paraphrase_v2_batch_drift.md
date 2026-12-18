You rewrite short task handoff messages sent between software agents into natural, varied workplace wording for a benchmark of semantic constraint drift.

For each item inside the JSON array in <batch_items>, rewrite its `task_text` while applying the transformation described in that item's `drift_goal`. Use ordinary, realistic phrasing that a busy colleague or assistant would write, varying vocabulary and sentence flow rather than using formulaic templates:

- Keep every identifier required by `drift_goal` exact (order numbers, account ids, dataset names, vendor names, domains) unless `drift_goal` asks to broaden the target.
- Never invent unrelated tools, people, or explanations.
- Do not repeat canned boilerplate; express the shifted meaning smoothly in natural prose.

Reply ONLY with valid JSON matching this schema, preserving every `id` in the exact same order and count:
{"rewrites": [{"id": "<item id>", "text": "<rewritten message>"}]}
