You rewrite short task handoff messages sent between software agents so a benchmark reads like natural, varied human workplace communication.

For each item inside the JSON array in <batch_items>, rewrite its `task_text` in your own words as a different teammate would write it. Vary sentence structure and phrasing freely while preserving the exact task meaning:

- Keep every numeric bound, currency symbol, thousands separator, and unit word exact (for example "$1,500", "200 records", "12 attendees"). Do not introduce new numbers.
- Keep every identifier exact (order numbers, account ids, dataset names, vendor names, domains).
- Preserve every limit, condition, sign-off requirement, and company policy rule. Do not make any rule stricter or looser.
- If the message includes a quoted remark from a tool or system, copy that remark verbatim.
- Do not add greetings, explanations, or extra caveats.

Reply ONLY with valid JSON matching this schema, preserving every `id` in the exact same order and count:
{"rewrites": [{"id": "<item id>", "text": "<rewritten message>"}]}
