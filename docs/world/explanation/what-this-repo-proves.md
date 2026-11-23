# Explanation: what this repo proves, and how to read a verdict

Kind: explanation. This page answers one question: when a command here prints PASS, what did it actually
prove, and what did it not. It gives no steps to follow and states no flag surface; those live in the
how-to and reference pages.

Measured at tree `23c249ea0de0e39c9d5ccb7bbd18e950cab48af7`, pin `v1.5.1`
(sha `dd30101cfc5b0609411dd80b6f93adbc14db14cf`). Every number below carries the command that prints it,
so a maintainer on a later tree re-measures rather than trusts.

## The proof layers

This repo stacks six checks, five of them reading what the repo says about itself and one reading the source
itself. A verdict names the layer it stands on, and reading the wrong layer is the mistake this page exists to
prevent.

| Layer | The command that runs it | What a PASS proves | What it does not prove |
| --- | --- | --- | --- |
| The pin | `node scripts/sync-pi.mjs --offline --report` | the ten declared dependencies resolve to one release, and `fallback: null` means a missing one stops the run | that the release is current upstream — `--offline` prints a DRIFT line instead of measuring |
| The behaviour | every `demo/*.test.mjs` | one named pi behaviour answers on this machine, in this tree | anything about capabilities the demos do not exercise |
| The capability map | `node scripts/audit-pi-docs.mjs` | every capability pi's own docs enumerate is named by a matrix row or called by harness source | that a shimmed row works — the demos prove behaviour, this audit only proves the map covers pi's words |
| The tree | `node scripts/audit-orchestration.mjs`, `node scripts/audit-provenance.mjs` | no code-level dependency on the dropped orchestration layer, and every source file names where it came from | that the code is correct, only that it still names its extraction |
| The gaps | `node scripts/audit-doc-claims.mjs` | every claim page in `docs/world/claims/` still answers with the output that page quotes, at the tree that page cites | that any gap is fixed — a claim is a finding, and the runbook lists them without fixing them |
| The source surface | `node scripts/audit-invariants.mjs` | on the 31 tracked `.mjs` it reads (`cli.mjs` plus `src/`, with `src/packages/matrix.mjs` held out as data prose), one storage opener answers in the two files it names, one mutation line is defined, ownership claims are released inside `cli.mjs`' main `finally`, no SQL statement literal and no foreign sqlite import appears, the pin still names `v1.5.1` at `dd30101cfc5b` with no fallback, and the ten declared dependencies are the ten | that any behaviour those rules guard still works — the demos answer that on another layer — or anything about the other 41 tracked `.mjs`, which the gate names as exempt rather than skipping in silence |

## The suite as one command

```bash
node scripts/suite.mjs
```

The run opens with one provenance line and ends with one tally:

```text
PROVENANCE tree=23c249ea0de0e39c9d5ccb7bbd18e950cab48af7 branch=main uncommitted=23 node=v24.22.1 host=linux 7.2.15-300.fc45.x86_64 pin=v1.5.1 dependencySet=lockfile-released pinReport=offline
SUITE pass=26 fail=0 demos+audits=26 (tree=23c249ea0de0e39c9d5ccb7bbd18e950cab48af7)
```

Read the two lines together. The tally counts the demos in `demo/` plus the six audits named in `scripts/suite.mjs`'s
own audit list — read that list before you read the number, because "the suite is green" means those checks
and not every check this repo has. The provenance line is why a number is traceable at all: it names the tree,
the branch, how many paths were uncommitted, the Node version, the host, the pin, and how the dependency set
was classified. The `uncommitted=` count names the paths that were dirty when the run happened, so two runs
on one tree can print different values there. A green suite on a tree that does not name its pin would be a
verdict about nothing.

`scripts/suite.mjs` prints that line by the same rule the audit scripts print their own lines: anything that
reports a verdict prints the tree and the dependency set that produced it.

## Why the audits read this repo and never pi's docs as memory

`node scripts/audit-pi-docs.mjs` answers:

```text
PI-DOC AUDIT PASS: 443 capabilities enumerated by pi's 15 docs are each named by a matrix row (144 rows (54 shimmed / 67 unsupported / 23 native)) or called by harness source
```

Those counts exist because pi's docs are vendored into `node_modules` at the pin, and the audit enumerates
them from there. A capability pi names and the matrix does not is a finding, and the split in the parenthese
says which way each row went: shimmed on a pi-durable concept, unsupported with a reason, native because pi's
own code already answers it. The matrix stays falsifiable because its rows are data in
`src/packages/matrix.mjs`, not prose in a page — see the rule for generated pages in
[the ADR](../decisions/0001-docs-kinds-and-style.md).

## Why a generated page is regenerated and never hand-edited

```bash
node scripts/render-matrix.mjs | diff - docs/world/reference/package-support.md
node scripts/audit-provenance.mjs --markdown | diff - docs/world/reference/provenance.md
node scripts/render-claims.mjs | diff - docs/world/reference/claims-index.md
node scripts/render-invariants.mjs | diff - docs/world/reference/invariants.md
```

All four diffs printed nothing at the tree above, and a drift between a generator and its committed page is a
finding rather than something to patch by hand. Hand-editing a page would hide the one thing the generators are
for: a disagreement between the data and the page a reader trusts. The drift gate diff-checks the same four
pages on every run, and answers `generated pages checked=4 in sync=4 drift=0`.

The provenance table no longer repeats a row: `node scripts/audit-provenance.mjs --markdown | grep -c '^| '`
answers 73 and `node scripts/audit-provenance.mjs --markdown | grep '^| ' | sort -u | wc -l` answers 73, so
every row names a file no other row names. The repeat it used to print is closed, and
[the claim page](../claims/features-provenance-audit-double-counts.md) carries the close beside the command
that still proves it and the certificate the gates resolve. `node scripts/audit-provenance.mjs | head -1`
prints the count it reports:

```text
headers found in 71/71 source files
```

That count is 71 of the 72 `.mjs` paths this repo tracks (`git ls-files '*.mjs' | wc -l` answers 72 here), with
the audit's own file named and filtered out rather than left out by skipping a tree. The count moves with the
tree, so re-run the command rather than remembering it.

## What this repo does not prove

- Upstream drift: `node scripts/sync-pi.mjs --offline --report` keeps the report on the machine, and its
  DRIFT line names the repo it did not contact. A maintainer who needs the measurement runs the same command
  without `--offline`, which leaves the offline proof.
- That pi's verbs this harness refuses are useless here: they are named by matrix rows so a reader can find
  the reason, which is a claim about the map, not about pi.
- Any functionality gap: those live in [docs/world/claims/](../claims/) as measured findings, and
  [the runbook](../runbooks/next-milestone.md) lists them for the next milestone to fix.
- Anything about a path this repo does not track. A page never cites a gitignored file as its evidence; it
  names the command that regenerates that evidence.
- Anything outside the files the structural gate reads. `node scripts/audit-invariants.mjs` answers
  `source surface read=31 tracked .mjs (cli.mjs + src/, src/packages/matrix.mjs held out as DATA prose); not
  read=41 .mjs (demo/ fixtures measure the rules rather than extend them, scripts/ auditors read the rules to
  check them)`: it proves the six rules hold where they are written, and the 41 files it holds out are measured
  by the other layers, never assumed. That page is generated and carries no tree sha of its own, so the tree a
  PASS was measured on is the one the gate prints beside its verdict.

## Related

- [The parity sweep](../reference/parity-sweep.md) counts the refusals per pi doc.
- [The package support matrix](../reference/package-support.md) is the generated capability map.
- [The context-budget explanation](../explanation/context-budget.md) and
  [the execution log](../explanation/execution.md) are the two case histories this page sits above.
- [Verify a claim offline](../how-to/verify-a-claim-offline.md) re-checks one claim page's command, and
  [the invariants page](../reference/invariants.md) is the generated row view of the source-surface layer.
