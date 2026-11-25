# How-to: verify a claim offline

Kind: how-to. One task: re-check one claim page in `docs/world/claims/` and then re-check the whole set.
A claim page is a finding, not a fix, so "verified" here means the finding still answers.

Measured at tree `40a3e5016ab909e3cfb4d07c20a608ea91b9d411`, pin `v1.5.1`
(sha `dd30101cfc5b0609411dd80b6f93adbc14db14cf`). Every output block below is copied from a run on this
machine at that tree, so re-run the commands rather than copying the numbers. Any file count quoted below
is the landing index's.

## Read the block before running anything

Each claim page ends with a fenced block opened with the word `claim`. On
[the inventory claim page](../claims/config-settings-inventory-counts-nothing.md), as it reads on `main` once
this page lands, the lines inside those fences read, verbatim, except for the one line this page leaves out:
that page carries an `absent:` line whose text is a regex, and printing that regex anywhere but on the claim's
own page is the miss the second gate looks for, so it stays unquoted here. The block below carries that page's
own `tree:` cite, the tree its run happened on — the claim set re-baselines onto the tree under each commit that
lands it, so a later commit rewrites that one line and this quote stops matching the page. Read the page for the
sha it cites now, and re-run its command for the numbers:

```text
id: config-settings-inventory-counts-nothing
area: configuration
state: open
claim: The inventory line prints settings=0 and unmappedSettings=0 while pi's settings for this directory exist.
command: node cli.mjs --store .tmp/claims/inv.sqlite --cwd .tmp/claims --faux hi -p hi; node scripts/diagnose-context-budget.mjs | head -1; grep -n 'const count = ' cli.mjs; grep -n 'settingsUnmapped:' src/agentplane.mjs
exit: 0
tree: 40a3e5016ab909e3cfb4d07c20a608ea91b9d411
pin: dd30101cfc5b0609411dd80b6f93adbc14db14cf
output:
  settings=0 unmappedSettings=0
  settings [cwd=/home/chexxor/Git/pi-durable-harness]: compaction.enabled=false
  const count = (list) => (Array.isArray(list) ? list.length : 0);
  settingsUnmapped: mappedSettings.unmapped,
```

Five fields decide whether the page is evidence at all: the `command` that ran, the `exit` code it answered,
the `state` the finding carries, and the `tree` and `pin` it was measured at. The `output` lines are what a
later run must still print. `state` is `open` while the finding is a finding, and `fixed` once a commit
closes it, so a closed page still carries the command that proves the close.

## Check that the tree and the pin still resolve

```bash
git rev-parse --verify 40a3e5016ab909e3cfb4d07c20a608ea91b9d411
git rev-parse --verify dd30101cfc5b0609411dd80b6f93adbc14db14cf
```

```text
40a3e5016ab909e3cfb4d07c20a608ea91b9d411
dd30101cfc5b0609411dd80b6f93adbc14db14cf
```

Both print their own sha and exit 0. A sha that no longer resolves exits 1 and prints no sha: the claim
then cites a tree this repo does not hold, so its quoted output proves nothing about this code. The pin
sha must equal the one `pi-main.pin.json` carries, which is what these two commands read back:

```bash
node scripts/sync-pi.mjs --offline --report | grep -E 'DRIFT|via=' | head -1
node cli.mjs --version
```

```text
  @earendil-works/pi-durable       pin=1.5.1 declared=1.5.1 resolved=1.5.1 via=lockfile-released
pin v1.5.1 (dd30101cfc5b) - 10 @earendil-works packages declared, 1.5.1/1.5.1/1.5.1/1.5.1/1.5.1/1.5.1/1.5.1/1.5.1/1.5.1/1.5.1
```

`--offline` keeps both commands on this machine. The report line says the pin was read from the committed
lockfile rather than from the network, and `--version` says the same release the harness resolves.

## Run the command the claim names

```bash
node cli.mjs --store .tmp/claims/inv.sqlite --cwd .tmp/claims --faux hi -p hi 2>&1 | head -1
node scripts/diagnose-context-budget.mjs | head -1
```

```text
plane: packages=5 (@mjakl/pi-kagi-api@user,@woksin/pi-context-budget@user,awesome-pi-themes@user,pi-deepinfra@user,pi-goal-x@user) extensions=5 loaded=5 bridged=5 commands=19 shortcuts=0 templates=0 skills=0 themes=73 contextFiles=0 theme=starry-night settings=0 unmappedSettings=0 skipped=none
settings [cwd=/home/chexxor/Git/pi-durable-harness]: compaction.enabled=false defaultModel=qwen3.8-flash-next-iq3_xxs defaultProvider=strata-server theme=starry-night packages=["npm:@woksin/pi-context-budget"]
```

Both lines still answer, so the finding still holds: the run counts nothing in its two settings columns
while pi's settings for this directory exist. Compare a claim the same way: read the block's `output` list
top to bottom, and look for those strings in the run's combined stdout and stderr, in that order. Extra
lines are fine; a missing one is not.

The full command in that block also writes its store under `.tmp/claims/`, which this repo ignores. Keep
scratch stores there, so a verification run never dirties a tracked path.

## Check every claim in one step

```bash
node scripts/audit-doc-claims.mjs
```

The run answers one line per page, then a tally, one closure-certificate line, and a verdict:

```text
claim config-faux-takes-one-value answers as quoted (area configuration, tree 40a3e5016ab9, pin dd30101cfc5b)
claim config-inventory-rows-name-their-plane answers as quoted (area configuration, tree 40a3e5016ab9, pin dd30101cfc5b)
claim config-settings-inventory-counts-nothing answers as quoted (area configuration, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-conversation-id-refusal-names-the-other-flag answers as quoted (area edge, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-cwd-must-exist answers as quoted (area edge, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-faux-swallows-print-flag answers as quoted (area edge, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-store-swallows-next-flag answers as quoted (area edge, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-no-cli-way-to-inspect-a-store answers as quoted (area features, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-provenance-audit-double-counts answers as quoted (area features, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-refused-pi-accessors-name-themselves answers as quoted (area features, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-text-residual-gate-untracked answers as quoted (area features, tree 40a3e5016ab9, pin dd30101cfc5b)
claim install-dependencies-not-vendored answers as quoted (area install, tree 40a3e5016ab9, pin dd30101cfc5b)
claim install-node-floor-undocumented answers as quoted (area install, tree 40a3e5016ab9, pin dd30101cfc5b)
claims checked=13 pass=13 fail=0 areas=configuration=3 edge=4 features=4 install=2 (pages under docs/world/claims=13)
closure certificates checked=3 resolved=3 unresolved=0
DOC-CLAIM AUDIT PASS: every claim page under docs/world/claims re-answers with the output it quotes, at a tree and pin that resolve, and no page on the docs surface states what a claim says is missing
```

The tally counts pages in the findings directory, and the area counts say the set covers four areas. The
verdict also names the third check the gate runs: a page whose `absent` regex already appears in another
page on the docs surface fails, so the docs cannot state a gap the claim says is missing.

## The second claims gate, and what it adds

`scripts/audit-claim-drift.mjs` reads the same blocks once and adds four checks the gate above does not make:
the tree a claim cites must be the tree this repo sits on or the commit under it, a page that carries
`state: fixed` must name a `closed_by` certificate that git resolves, the four generated pages must still
equal what generates them, and a claim's `absent` regex must not appear on any tracked page but the claim's
own. It imports the same read the index prints from, so the index and the gate cannot disagree
about one block.

```bash
node scripts/audit-claim-drift.mjs
```

The answers carry the state each page holds, then one line per fixed page names the closure certificate it
resolves, and the twelve lines after them name each claim's `absent` regex; those twelve are left out here,
because writing one of them on this page is exactly the miss the gate looks for. The rest reads, verbatim:

```text
claim config-faux-takes-one-value answers as quoted (area configuration, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim config-inventory-rows-name-their-plane answers as quoted (area configuration, state fixed, tree 40a3e5016ab9, pin dd30101cfc5b)
claim config-settings-inventory-counts-nothing answers as quoted (area configuration, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-conversation-id-refusal-names-the-other-flag answers as quoted (area edge, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-cwd-must-exist answers as quoted (area edge, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-faux-swallows-print-flag answers as quoted (area edge, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim edge-store-swallows-next-flag answers as quoted (area edge, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-no-cli-way-to-inspect-a-store answers as quoted (area features, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-provenance-audit-double-counts answers as quoted (area features, state fixed, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-refused-pi-accessors-name-themselves answers as quoted (area features, state fixed, tree 40a3e5016ab9, pin dd30101cfc5b)
claim features-text-residual-gate-untracked answers as quoted (area features, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim install-dependencies-not-vendored answers as quoted (area install, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
claim install-node-floor-undocumented answers as quoted (area install, state open, tree 40a3e5016ab9, pin dd30101cfc5b)
closure certificate config-inventory-rows-name-their-plane names b52632d10985570fa6c3d53b6b88e9d8c8adac4c, a commit that resolves to b52632d10985
closure certificate features-provenance-audit-double-counts names checkpoint-claims-current, a tag that resolves to b2a6792f31d3
closure certificate features-refused-pi-accessors-name-themselves names 44651dbeae379698634bd5b1f5f3d84e6eb3b6f4, a commit that resolves to 44651dbeae37
claims checked=13 current=13 stale=0 areas=configuration=3 edge=4 features=4 install=2 states=fixed=3 open=10
generated pages checked=4 in sync=4 drift=0
closure certificates checked=3 resolved=3 unresolved=0
absent rules checked=12 over 32 tracked pages
quoted tree lines checked=6 over 32 tracked pages, citing their own page's commit or that commit's parent=6 lagging=0
CLAIM-DRIFT AUDIT PASS: every claim answers on this tree and cites a tree and pin that still hold, every state fixed claim names a closed_by certificate that git resolves, every generated page equals its generator, and no tracked page states a gap the claims say is open
```

Each part of the tally answers a different question. `current=13 stale=0` is the currency claim: every page
re-answered here, and every page cites a tree this repo can still reach. A claim may cite the commit under
HEAD because the commit that lands a claim is never inside its own tree, so the landing commit is read as
cited by the page it just wrote. `states=fixed=3 open=10` counts the three findings this repo closed at that
tree, whose pages carry `state: fixed` and name the change beside the command that still proves it, beside
the ten still open. The certificate lines above the tally are the fourth check: `resolved=3 unresolved=0`
says git answers every tag and commit those pages name, so a close that never landed would fail here. The
`quoted tree lines` line is the fifth: a page that quotes `tree=<sha>` must cite the commit its own page was
landed at, or that commit's parent, and `lagging=0` says none cited an older one. `in sync=4 drift=0` is
the generated-page check: a hand-edit to one of those four pages fails here rather than quietly shipping.

## The structural gate, and what it reads

```bash
node scripts/audit-invariants.mjs
```

This gate reads the source surface instead of the findings pages: it takes the tracked `.mjs` files under
`cli.mjs` and `src/` and holds `src/packages/matrix.mjs` out as data prose. Its answer, verbatim:

```text
source surface read=31 tracked .mjs (cli.mjs + src/, src/packages/matrix.mjs held out as DATA prose); not read=41 .mjs (demo/ fixtures measure the rules rather than extend them, scripts/ auditors read the rules to check them)
storage_opener: opener calls=2 in 2 file(s) (src/core.mjs, src/readapi.mjs), opener imports=2, harness opens=2
mutation_line: definitions=1 (src/tui/writer.mjs:85), call sites=3 in 3 file(s)
ownership_sites: claims=1, releases=1, owner reads=1, ownership verbs defined=4 in src/ownership.mjs, main=286..513, release inside finally=yes
raw_sql: sql statement literals=0, foreign sqlite imports=0
pin_unmoved: pin sha=dd30101cfc5b ref=v1.5.1 refType=tag fallback=null
dependencies_added: declared=10 pinned=10 added=0 missing=0
INVARIANTS AUDIT PASS: 6/6 rules kept on 31 tracked .mjs at tree 40a3e5016ab909e3cfb4d07c20a608ea91b9d411 - one storage opener in the two files it names, one mutation line, the ownership claim released in cli.mjs' main finally, no raw SQL, the pin unmoved, no dependency added
```

One counted line per rule, and the verdict names the tree it ran on. What falsifies it: a second storage
opener, a second mutation line, an ownership release outside `cli.mjs`'s main `finally`, a raw SQL literal,
a moved pin, or a declared dependency that is not one of the ten. Each of those prints an indented finding
naming the file and the line, and the run exits 1.

`node scripts/render-invariants.mjs` writes [the invariants page](../reference/invariants.md) from the same
rows the gate computed, so the page and the gate cannot disagree. The page carries no tree sha: a page that
cited the tree it was committed on could never equal its own generator's output, so the gate prints the tree
beside its verdict instead.

## Tell that the check worked

```bash
node scripts/audit-doc-claims.mjs > /dev/null; echo $?
node scripts/audit-claim-drift.mjs > /dev/null; echo $?
ls docs/world/claims | wc -l
```

```text
0
0
13
```

| What you check | What it means |
| --- | --- |
| exit 0 and one line per page | every page re-answered with the output it quotes |
| exit 1 and indented findings | a page drifted, a sha stopped resolving, or a docs page states a gap |
| tally equals the page count | the set is complete, so a page outside the directory is not being counted |

A stale line fails rather than passing quietly. Written for this check, and deleted afterwards, one scratch
page in `docs/world/claims/` whose expected line names a release this machine never answered:

```text
claims checked=14 pass=13 fail=1 areas=configuration=3 edge=4 features=5 install=2 (pages under docs/world/claims=14)
closure certificates checked=3 resolved=3 unresolved=0
  scratch-drift-demo: no output line answers pin v1.0.0
DOC-CLAIM AUDIT FAIL: 1 claim findings
```

That run exits 1. The gate also refuses a command that reaches the network, before running it, so a claim
cannot pass on whatever upstream says today.

## Where the gate runs by itself

`node scripts/suite.mjs` runs both claim gates and the structural gate as three of its six audits, and its
last line counts them:

```text
SUITE pass=26 fail=0 demos+audits=26 (tree=40a3e5016ab909e3cfb4d07c20a608ea91b9d411)
```

Read the audit list in `scripts/suite.mjs` before you read that number, because the tally counts the demos
and the named audits, not every check this repo has.

## Related

- [The claim pages](../claims/) hold the findings this page re-checks, and
  [the runbook](../runbooks/next-milestone.md) lists them for the next milestone.
  [The claims index](../reference/claims-index.md) is generated from the same rows the two gates read, and
  lists every page with the state and tree it cites.
- [What this repo proves](../explanation/what-this-repo-proves.md) states what each verdict layer proves,
  and [the invariants page](../reference/invariants.md) is the fourth generated page.
- [The first-run tutorial](../tutorial/first-run.md) runs the suite before it runs any claim.
