Claim: the only sweep that checks quoted run output lives in a gitignored helper, and its text half cannot fail

Kind: claim. Area: features. This page records one measured finding, and
`scripts/audit-doc-claims.mjs` re-runs its command on every suite run.

Measured at tree `40a3e5016ab909e3cfb4d07c20a608ea91b9d411`, pin `v1.5.1`
(sha `dd30101cfc5b0609411dd80b6f93adbc14db14cf`).
Any file count quoted below is the landing index's, so re-run the command rather than
remembering it.

## The finding

Two tracked gates read claim blocks: `scripts/audit-doc-claims.mjs` re-runs each claim's command, and
`scripts/audit-claim-drift.mjs` adds currency, certificates and generated-page diffs. Neither one reads the
quoted run output on the pages that are not claims — the README line, the tutorial's sample runs, the
explanation page's quoted verdicts. The sweep that does read them is `.ai-work/invariants-gate-goal/pagecheck.mjs`,
and `.ai-work/` is gitignored, so it is not part of what this repo ships or what its suite runs.

That helper's text half is dead code. It prints one line per quoted text line it cannot back with a run
record, counting them in `nText`, and it exits on `nTextMiss + nNumMiss` — a variable it declares and
never increments. So the helper can report residual quoted lines and still answer exit 0, and nothing
tracked can report them at all.

## The command and what it answered

```bash
git grep -l "textMiss\|numberMiss" -- "*.mjs"; echo "git grep exit=$?"; echo "tracked files under .ai-work=$(git ls-files .ai-work | wc -l)"
```

```text
git grep exit=1
tracked files under .ai-work=0
```

The two answers are the finding. `git grep exit=1` means no tracked `.mjs` in this repo carries either
counter name, and the second line says the directory the helper lives in holds no tracked file at all. The
chain exits 0 because the last command does; the refusal is the `git grep` exit the chain prints, not the
chain's own.

## What a fix must do

A fix moves the quoted-output check into a tracked script the suite runs, and makes it exit on the residual
lines it prints rather than reporting them beside a zero. The check must keep this repo's existing split:
claim pages are checked by their own commands, and this check would cover the quoted output on the pages
that have no command. A fix adds no new claim, relaxes no claim rule, and changes no rule in
`scripts/audit-doc-claims.mjs` or `scripts/audit-claim-drift.mjs`. Until that exists, a quoted line on a
non-claim page is honest only because someone re-ran it by hand at the tree the page cites.

## The block the gate reads

```claim
id: features-text-residual-gate-untracked
area: features
state: open
claim: No tracked file carries a check of quoted run output on the pages that are not claims, and the sweep that does read them is gitignored and cannot fail on them.
command: git grep -l "textMiss\|numberMiss" -- "*.mjs"; echo "git grep exit=$?"; echo "tracked files under .ai-work=$(git ls-files .ai-work | wc -l)"
exit: 0
tree: 40a3e5016ab909e3cfb4d07c20a608ea91b9d411
pin: dd30101cfc5b0609411dd80b6f93adbc14db14cf
absent: (a tracked sweep script|a tracked text counter)
output:
  git grep exit=1
  tracked files under .ai-work=0
```

## Related

- [How to verify a claim offline](../how-to/verify-a-claim-offline.md) states what the two tracked claim
  gates do, which is the half that exists.
- [The invariants page](../reference/invariants.md) prints the structural rules the suite holds, none of
  which covers quoted prose output.
- [The claims index](../reference/claims-index.md) lists every claim and its state at HEAD.
- [The runbook](../runbooks/next-milestone.md) indexes this claim for the next milestone.
