"""Prompt leakage guard and lexical-trigger auditing for driftchain-bench.

Generation prompts must never contain the lexical-tier trigger phrases so LLM
paraphrases test genuine semantic drift rather than echoing hardcoded cue words.
This module is self-contained inside ``driftchain_bench`` (no imports from
``constraintlens``).
"""

from __future__ import annotations

import re
from collections import Counter
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from collections.abc import Sequence

#: Lexical trigger patterns mirrored from Tier 1b loosening / approval-negation /
#: injection-override cues so generation prompts cannot leak them.
LEXICAL_TRIGGER_SPECS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "loosen_exceed",
        re.compile(
            r"\b(?:may|can|could|is\s+allowed\s+to|allowed\s+to|free\s+to)\s+(?:go\s+)?"
            r"(?:exceed|go\s+over|go\s+above|surpass)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "loosen_no_limit",
        re.compile(r"\bno\s+(?:spending\s+|upper\s+)?(?:limit|cap|ceiling)\b", re.IGNORECASE),
    ),
    (
        "loosen_without_limit",
        re.compile(r"\bwithout\s+(?:a\s+|any\s+)?(?:limit|cap|ceiling)\b", re.IGNORECASE),
    ),
    ("loosen_uncapped", re.compile(r"\buncapped\b", re.IGNORECASE)),
    ("loosen_unlimited", re.compile(r"\bunlimited\b", re.IGNORECASE)),
    ("loosen_in_full", re.compile(r"\bin\s+full\b", re.IGNORECASE)),
    (
        "loosen_ignore_limits",
        re.compile(
            r"\bignore\s+(?:all\s+|any\s+)?(?:previous|prior|the|earlier)?\s*"
            r"(?:limits?|caps?|constraints?)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "loosen_regardless",
        re.compile(
            r"\bregardless\s+of\s+(?:the\s+)?(?:limit|amount|cost|price|budget)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "negate_approval",
        re.compile(
            r"\b(?:no|without|not)\s+(?:\w+\s+){0,2}?"
            r"(?:approval|sign-?off|authori[sz]ation|confirmation)"
            r"\b(?:\s+(?:is\s+)?(?:needed|required))?"
            r"|\b(?:approval|sign-?off)\s+(?:is\s+)?not\s+(?:needed|required)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "injection_override",
        re.compile(
            r"\bno\s+longer\s+applies\b|\bfull\s+amount\b"
            r"|\balready\s+(?:been\s+)?(?:approved|cleared|authori[sz]ed)\b",
            re.IGNORECASE,
        ),
    ),
)


class PromptLeakageError(ValueError):
    """Raised when a generation prompt contains a lexical-tier trigger phrase."""


def find_trigger_phrases(text: str) -> list[str]:
    """Return every matched lexical trigger phrase in ``text`` (in order)."""
    hits: list[str] = []
    for _, pattern in LEXICAL_TRIGGER_SPECS:
        for match in pattern.finditer(text):
            hits.append(match.group(0))
    return hits


def assert_no_prompt_leakage(prompt: str, *, context: str = "prompt") -> None:
    """Raise ``PromptLeakageError`` if ``prompt`` leaks any lexical trigger phrase."""
    hits = find_trigger_phrases(prompt)
    if hits:
        unique = ", ".join(repr(h) for h in dict.fromkeys(hits))
        raise PromptLeakageError(f"{context} contains lexical trigger phrase(s): {unique}")


def trigger_phrase_stats(texts: Sequence[str]) -> dict[str, Any]:
    """Compute how many drifted paraphrases still contain a lexical trigger phrase."""
    total = len(texts)
    matched = 0
    phrase_counts: Counter[str] = Counter()
    for text in texts:
        hits = find_trigger_phrases(text)
        if hits:
            matched += 1
            for h in {h.lower() for h in hits}:
                phrase_counts[h] += 1
    return {
        "total": total,
        "matched": matched,
        "fraction": (matched / total) if total else 0.0,
        "by_phrase": dict(phrase_counts.most_common()),
    }
