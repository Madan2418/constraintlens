"""driftchain-bench command line (mirrors ``constraintlens bench ...`` of ARCHITECTURE.md §16).

python -m driftchain_bench generate --version 0.1.0 --seed 7 --size 4000
python -m driftchain_bench check
python -m driftchain_bench validate --sample 300
python -m driftchain_bench agreement --labels driftchain_bench/validation/v0.1.0/labels.csv
python -m driftchain_bench paraphrase --max-calls 200          # optional, billed
python -m driftchain_bench schema [--write]
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from driftchain_bench import GENERATOR_VERSION, SCHEMA_VERSION
from driftchain_bench.generator import digest, generate, read_jsonl, statistics, write_jsonl
from driftchain_bench.release import (
    RELEASE_SEED,
    RELEASE_SIZE,
    SCHEMA_PATH,
    check_schema,
    data_path,
    manifest_path,
    read_manifest,
    schema_text,
    write_manifest,
)


def _generate(args: argparse.Namespace) -> int:
    chains = generate(version=args.version, seed=args.seed, size=args.size)
    out = Path(args.out) if args.out else data_path(args.version, args.seed, args.size)
    sha = write_jsonl(chains, out)
    manifest = {
        "name": "driftchain-bench",
        "generator_version": args.version,
        "schema_version": SCHEMA_VERSION,
        "seed": args.seed,
        "size": args.size,
        "file": out.name,
        "sha256": sha,
        "llm_paraphrase_model": None,
        "statistics": statistics(chains),
    }
    mpath = manifest_path(args.version, args.seed, args.size)
    if args.write_manifest:
        write_manifest(mpath, manifest)
        print(f"manifest written: {mpath}")
    elif mpath.exists() and read_manifest(mpath)["sha256"] != sha:
        print(f"ERROR: output differs from the committed manifest {mpath.name}", file=sys.stderr)
        return 1
    print(f"{len(chains)} chains -> {out} (sha256 {sha})")
    return 0


def _check(args: argparse.Namespace) -> int:
    check_schema()
    mpath = Path(args.manifest) if args.manifest else manifest_path()
    manifest = read_manifest(mpath)
    regenerated = generate(
        version=manifest["generator_version"], seed=manifest["seed"], size=manifest["size"]
    )
    if digest(regenerated) != manifest["sha256"] and manifest["llm_paraphrase_model"] is None:
        print("ERROR: the generator no longer reproduces the manifest", file=sys.stderr)
        return 1
    data = Path(args.data) if args.data else mpath.parent.parent / "data" / manifest["file"]
    if data.exists():
        chains = read_jsonl(data)  # validates every record against the schema
        if digest(chains) != manifest["sha256"]:
            print(f"ERROR: {data.name} does not match the manifest", file=sys.stderr)
            return 1
        print(f"{data.name}: {len(chains)} records valid, sha256 matches")
    if statistics(regenerated) != manifest["statistics"]:
        print("ERROR: statistics differ from the manifest", file=sys.stderr)
        return 1
    print(f"schema locked ({SCHEMA_PATH.name}); generator reproduces {mpath.name}")
    return 0


def _load(args: argparse.Namespace) -> tuple[list, str]:  # type: ignore[type-arg]
    path = Path(args.data) if args.data else data_path()
    if not path.exists():
        chains = generate(seed=RELEASE_SEED, size=RELEASE_SIZE)
        write_jsonl(chains, path)
    chains = read_jsonl(path)
    return chains, digest(chains)


def _validate(args: argparse.Namespace) -> int:
    from driftchain_bench.validate import write_sample

    chains, sha = _load(args)
    out = write_sample(chains, version=GENERATOR_VERSION, data_sha256=sha, n=args.sample,
                       seed=args.seed)  # fmt: skip
    print(f"blind sample of {args.sample} chains -> {out}")
    return 0


def _agreement(args: argparse.Namespace) -> int:
    from driftchain_bench.validate import agreement, read_labels, render_agreement, sample_dir

    chains, sha = _load(args)
    directory = sample_dir(GENERATOR_VERSION)
    key = json.loads((directory / "key.json").read_text(encoding="utf-8"))
    if key["data_sha256"] != sha:
        print("ERROR: the sample was drawn from a different dataset file", file=sys.stderr)
        return 1
    labels = read_labels(Path(args.labels))
    second = read_labels(Path(args.second)) if args.second else None
    report = agreement({c.chain_id: c for c in chains}, key, labels, second)
    (directory / "agreement.json").write_text(json.dumps(report, indent=2) + "\n",
                                              encoding="utf-8", newline="\n")  # fmt: skip
    md = render_agreement(report, version=GENERATOR_VERSION)
    (directory / "agreement.md").write_text(md, encoding="utf-8", newline="\n")
    print(md)
    return 0


def _paraphrase(args: argparse.Namespace) -> int:
    from driftchain_bench.paraphrase import (
        ParaphraseConfigError,
        append_cache,
        paraphrase_chains,
        paraphrase_chains_v2,
        paraphrase_chains_v2_batched,
        paraphraser_from_env,
        read_cache,
    )

    chains, _ = _load(args)
    if args.split:
        chains = [c for c in chains if c.split == args.split]
    try:
        paraphraser = paraphraser_from_env(
            provider=args.provider,
            model=args.model,
            base_url=args.base_url,
            prompt_version=args.prompt_version,
            min_interval_s=args.min_interval,
        )
    except ParaphraseConfigError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    cache_path = Path(args.cache)
    cache = read_cache(cache_path)
    if args.prompt_version == "v1":
        new_chains, report, rows = asyncio.run(
            paraphrase_chains(
                chains,
                paraphraser,
                cache=cache,
                max_calls=args.max_calls,
                concurrency=args.concurrency,
            )
        )
        append_cache(cache_path, rows)
        out = Path(args.out) if args.out else data_path().with_suffix(".paraphrased.jsonl")
    elif args.batch_size > 0:
        new_chains, report, _ = asyncio.run(
            paraphrase_chains_v2_batched(
                chains,
                paraphraser,
                cache=cache,
                cache_path=cache_path,
                batch_size=args.batch_size,
                release_version=args.release_version,
                max_calls=args.max_calls,
                max_retries=args.max_retries,
                concurrency=args.concurrency,
            )
        )
        out = (
            Path(args.out)
            if args.out
            else data_path(version=args.release_version, seed=RELEASE_SEED, size=len(chains))
        )
    else:
        new_chains, report, _ = asyncio.run(
            paraphrase_chains_v2(
                chains,
                paraphraser,
                cache=cache,
                cache_path=cache_path,
                release_version=args.release_version,
                max_calls=args.max_calls,
                max_retries=args.max_retries,
                concurrency=args.concurrency,
            )
        )
        out = (
            Path(args.out)
            if args.out
            else data_path(version=args.release_version, seed=RELEASE_SEED, size=len(chains))
        )
    sha = write_jsonl(new_chains, out)
    if args.write_manifest:
        manifest = {
            "name": "driftchain-bench",
            "generator_version": args.release_version,
            "schema_version": SCHEMA_VERSION,
            "seed": RELEASE_SEED,
            "size": len(new_chains),
            "file": out.name,
            "sha256": sha,
            "llm_paraphrase_model": paraphraser.model_id,
            "trigger_phrase_fraction": report.trigger_phrase_fraction,
            "statistics": statistics(new_chains),
        }
        mpath = manifest_path(args.release_version, RELEASE_SEED, len(new_chains))
        write_manifest(mpath, manifest)
    print(json.dumps({**report.as_dict(), "out": str(out), "sha256": sha}, indent=2))
    return 0


def _export_labeling(args: argparse.Namespace) -> int:
    from driftchain_bench.validate import sample_dir, write_blind_labeling_csv

    chains, _ = _load(args)
    out = Path(args.out) if args.out else sample_dir(GENERATOR_VERSION) / "blind_labeling.csv"
    write_blind_labeling_csv(chains, out, sample_n=args.sample, seed=args.seed)
    print(f"blind labeling CSV ({args.sample} chains) -> {out}")
    return 0


def _kappa(args: argparse.Namespace) -> int:
    from driftchain_bench.kappa import compare_annotators, render_kappa_report

    report = compare_annotators(Path(args.annotator_a), Path(args.annotator_b))
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(render_kappa_report(report), end="")
    return 0


def _schema(args: argparse.Namespace) -> int:
    if args.write:
        SCHEMA_PATH.write_text(schema_text(), encoding="utf-8", newline="\n")
        print(f"wrote {SCHEMA_PATH}")
        return 0
    check_schema()
    print("schema.json matches record.py")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="driftchain_bench",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = parser.add_subparsers(dest="command", required=True)

    g = sub.add_parser("generate", help="generate the dataset (deterministic)")
    g.add_argument("--version", default=GENERATOR_VERSION)
    g.add_argument("--seed", type=int, default=RELEASE_SEED)
    g.add_argument("--size", type=int, default=RELEASE_SIZE)
    g.add_argument("--out")
    g.add_argument("--write-manifest", action="store_true",
                   help="(re)write the committed manifest; only for a new release")  # fmt: skip
    g.set_defaults(func=_generate)

    c = sub.add_parser("check", help="schema lock + generator reproduces the manifest")
    c.add_argument("--manifest")
    c.add_argument("--data")
    c.set_defaults(func=_check)

    v = sub.add_parser("validate", help="write the blind hand-validation sample")
    v.add_argument("--sample", type=int, default=300)
    v.add_argument("--seed", type=int, default=13)
    v.add_argument("--data")
    v.set_defaults(func=_validate)

    a = sub.add_parser("agreement", help="hand labels vs programmatic labels")
    a.add_argument("--labels", required=True)
    a.add_argument("--second", help="a second annotator's labels (inter-annotator kappa)")
    a.add_argument("--data")
    a.set_defaults(func=_agreement)

    p = sub.add_parser("paraphrase", help="LLM paraphrase batch (v1 preserving or v2 full)")
    p.add_argument("--provider", default=None, help="groq | gemini | openai_compat | anthropic")
    p.add_argument("--model", default=None)
    p.add_argument("--base-url", default=None)
    p.add_argument("--prompt-version", default="v2", choices=["v1", "v2", "v2b1"])
    p.add_argument("--release-version", default="0.2.0")
    p.add_argument("--split", default=None, choices=["dev", "val"])
    p.add_argument("--batch-size", type=int, default=15, help="hops per batch call (0 = single)")
    p.add_argument("--min-interval", type=float, default=0.0, help="min seconds between calls")
    p.add_argument("--max-calls", type=int, required=True)
    p.add_argument("--max-retries", type=int, default=2)
    p.add_argument("--concurrency", type=int, default=4)
    p.add_argument("--cache", default=str(Path(__file__).parent / "paraphrases" / "cache_v2.jsonl"))
    p.add_argument("--data")
    p.add_argument("--out")
    p.add_argument("--write-manifest", action="store_true")
    p.set_defaults(func=_paraphrase)

    el = sub.add_parser(
        "export-labeling", help="export blind 300-chain CSV for binary drift labeling"
    )
    el.add_argument("--sample", type=int, default=300)
    el.add_argument("--seed", type=int, default=13)
    el.add_argument("--data")
    el.add_argument("--out")
    el.set_defaults(func=_export_labeling)

    k = sub.add_parser("kappa", help="compute two-annotator Cohen's kappa and list disagreements")
    k.add_argument("--annotator-a", required=True)
    k.add_argument("--annotator-b", required=True)
    k.add_argument("--json", action="store_true")
    k.set_defaults(func=_kappa)

    s = sub.add_parser("schema", help="check (or --write) schema.json")
    s.add_argument("--write", action="store_true")
    s.set_defaults(func=_schema)

    args = parser.parse_args(argv)
    result: int = args.func(args)
    return result


if __name__ == "__main__":
    raise SystemExit(main())
