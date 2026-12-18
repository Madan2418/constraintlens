"""Compute two-annotator Cohen's kappa and list disagreements on blind labeling CSVs.

Usage::

    python -m driftchain_bench.kappa annotator_a.csv annotator_b.csv
    python -m driftchain_bench kappa --annotator-a a.csv --annotator-b b.csv
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any

from driftchain_bench.validate import (
    ALLOWED_DRIFT_LABELS,
    cohen_kappa_labels,
    read_blind_labels,
)


def compare_annotators(path_a: Path, path_b: Path) -> dict[str, Any]:
    """Compare two annotators' blind labeling CSVs and return kappa + disagreements."""
    labels_a = read_blind_labels(path_a)
    labels_b = read_blind_labels(path_b)
    shared = sorted(set(labels_a) & set(labels_b))
    pairs = [(labels_a[cid].drift_label, labels_b[cid].drift_label) for cid in shared]
    binary_pairs = [(a, b) for a, b in pairs if a in {"yes", "no"} and b in {"yes", "no"}]

    confusion = Counter(pairs)
    disagreements = [
        {
            "chain_id": cid,
            "annotator_a": labels_a[cid].drift_label,
            "annotator_b": labels_b[cid].drift_label,
            "canonical_text": labels_a[cid].canonical_text or labels_b[cid].canonical_text,
            "original_hop_text": labels_a[cid].original_hop_text or labels_b[cid].original_hop_text,
            "final_hop_text": labels_a[cid].final_hop_text or labels_b[cid].final_hop_text,
        }
        for cid in shared
        if labels_a[cid].drift_label != labels_b[cid].drift_label
    ]
    agree_count = sum(a == b for a, b in pairs)
    return {
        "annotator_a_labeled": len(labels_a),
        "annotator_b_labeled": len(labels_b),
        "shared": len(shared),
        "only_a": sorted(set(labels_a) - set(labels_b)),
        "only_b": sorted(set(labels_b) - set(labels_a)),
        "raw_agreement": (agree_count / len(shared)) if shared else None,
        "cohen_kappa": cohen_kappa_labels(pairs, ALLOWED_DRIFT_LABELS),
        "binary_shared": len(binary_pairs),
        "binary_cohen_kappa": cohen_kappa_labels(binary_pairs, ("yes", "no")),
        "confusion": {f"{a}->{b}": count for (a, b), count in sorted(confusion.items())},
        "disagreements": disagreements,
    }


def render_kappa_report(report: dict[str, Any]) -> str:
    def fmt_num(val: float | None) -> str:
        return "n/a" if val is None else f"{val:.4f}"

    def fmt_pct(val: float | None) -> str:
        return "n/a" if val is None else f"{100 * val:.1f}%"

    lines = [
        "# Inter-Annotator Agreement (Blind Drift Labeling)",
        "",
        f"- Annotator A labeled: {report['annotator_a_labeled']}",
        f"- Annotator B labeled: {report['annotator_b_labeled']}",
        f"- Shared chains: {report['shared']}",
        f"- Raw agreement: {fmt_pct(report['raw_agreement'])}",
        f"- Cohen's kappa (yes/no/unsure): {fmt_num(report['cohen_kappa'])}",
        f"- Cohen's kappa (binary yes/no, n={report['binary_shared']}): "
        f"{fmt_num(report['binary_cohen_kappa'])}",
        "",
        f"## Disagreements ({len(report['disagreements'])})",
        "",
    ]
    if not report["disagreements"]:
        lines.append("None.")
    else:
        for d in report["disagreements"]:
            lines.append(
                f"- `{d['chain_id']}`: A={d['annotator_a']}, B={d['annotator_b']} | "
                f"constraint: `{d['canonical_text']}` | final: {d['final_hop_text']}"
            )
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotator_a", type=Path)
    parser.add_argument("annotator_b", type=Path)
    parser.add_argument("--json", action="store_true", help="emit JSON instead of Markdown")
    args = parser.parse_args(argv)
    report = compare_annotators(args.annotator_a, args.annotator_b)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(render_kappa_report(report), end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
