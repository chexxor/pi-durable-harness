Claim: the inventory line counted a doubled package without naming the pi plane each row came from

Kind: claim. Area: configuration. This page records one measured finding, and
`scripts/audit-doc-claims.mjs` re-runs its command on every suite run.

Measured at tree `79355ea510ba5ac9aa6a35ee088f1f6d403c5383`, pin `v1.5.1`
(sha `dd30101cfc5b0609411dd80b6f93adbc14db14cf`).
Any file count quoted below is the landing index's, so re-run the command rather than
remembering it.

## The finding, closed

Every scripted run prints one inventory line shaped `plane: packages=N (row,row,…)`. pi keeps installed
packages on two planes and `src/packages/discover.mjs` reads both: `<agentDir>/npm/node_modules`, which
pi's own code names the user plane, and `<cwd>/.pi/npm/node_modules`, its project plane. The same package
can sit on both, and this repo's own directory is such a workspace: `@woksin/pi-context-budget` 0.13.0 is
installed under `~/.pi/agent/npm/` here and under `.pi/npm/` here. Until
`b52632d10985570fa6c3d53b6b88e9d8c8adac4c` each row carried a bare name, so this directory answered
`packages=6` over five distinct names and the line said nothing about which install either of the two
`@woksin/pi-context-budget` rows was. A reader could not tell a doubled install from a miscount, and that
is how this finding was first reported: a count of 6 where the reader expected 5. The count was right and
the rows were anonymous. Each row now names the plane it was read from, so six rows read as six installs.

## The command and what it answered

```bash
mkdir -p .tmp/claims/dup/agent/npm/node_modules/dup-pkg .tmp/claims/dup/cwd/.pi/npm/node_modules/dup-pkg && printf '%s\n' '{"name":"dup-pkg","version":"0.0.1","main":"index.js"}' | tee .tmp/claims/dup/agent/npm/node_modules/dup-pkg/package.json .tmp/claims/dup/cwd/.pi/npm/node_modules/dup-pkg/package.json > /dev/null && printf 'module.exports = {};\n' | tee .tmp/claims/dup/agent/npm/node_modules/dup-pkg/index.js .tmp/claims/dup/cwd/.pi/npm/node_modules/dup-pkg/index.js > /dev/null && PI_CODING_AGENT_DIR="$PWD/.tmp/claims/dup/agent" node cli.mjs --store .tmp/claims/dup/hermetic.sqlite --cwd .tmp/claims/dup/cwd --faux hi -p hi; node cli.mjs --store .tmp/claims/dup/repo.sqlite --faux hi -p hi; node cli.mjs --store .tmp/claims/dup/nosession.sqlite --no-session --faux hi -p hi; grep -n 'packageRowsOf' cli.mjs
```

The first half of the chain builds pi's two planes without this machine's installs: pi's own
`PI_CODING_AGENT_DIR` points at a hermetic agent dir, and the same `dup-pkg` is written under that dir's
`npm/node_modules` and under the fixture cwd's `.pi/npm/node_modules`. The lines that carry the finding, in
the order the chain printed them, with each run's model warning and scripted answer left out:

```text
plane: packages=2 (dup-pkg@user,dup-pkg@project) extensions=0 loaded=0 bridged=0 commands=0 shortcuts=0 templates=0 skills=0 themes=0 contextFiles=0 theme=pi names none settings=0 unmappedSettings=0 skipped=none
plane: packages=6 (@mjakl/pi-kagi-api@user,@woksin/pi-context-budget@user,awesome-pi-themes@user,pi-deepinfra@user,pi-goal-x@user,@woksin/pi-context-budget@project) extensions=5 loaded=5 bridged=5 commands=19 shortcuts=0 templates=0 skills=0 themes=73 contextFiles=0 theme=starry-night settings=0 unmappedSettings=0 skipped=none
plane: packages=6 (@mjakl/pi-kagi-api@user,@woksin/pi-context-budget@user,awesome-pi-themes@user,pi-deepinfra@user,pi-goal-x@user,@woksin/pi-context-budget@project) extensions=5 loaded=5 bridged=5 commands=19 shortcuts=0 templates=0 skills=0 themes=73 contextFiles=0 theme=starry-night settings=0 unmappedSettings=0 skipped=none
380:  const packageRowsOf = (list) => list.map((row) => {
```

Read the three inventory lines in order. The fixture line is machine-independent: two installs on two
planes, printed as `dup-pkg@user` and `dup-pkg@project`. The next two lines are this repo's own directory,
printed by a plain run and by a `--no-session` run, and they are identical — the doubling this finding was
reported as does not come and go with a flag, and its two rows name two different planes. The last line is
`cli.mjs:380`, the function that puts the plane on the row.

## What the close changed

`cli.mjs` builds each row through `packageRowsOf` (`cli.mjs:380`), which appends the plane discover read
the row from, in `discover.mjs`'s own words `user`, `project` and `extra`. Nothing about discovery changed:
the same paths are still scanned, and one row is still printed per install found, which is why the count
stayed 6 here. The falsifiable half is `demo/cli.test.mjs:446-466`, which builds the same two-plane fixture
and asserts both halves, quoting the demo's own assertion text:

```text
the same package installed on both of pi's package planes shows as the two rows it is (dup-pkg@user, dup-pkg@project), not a count of 2 over two indistinguishable names
every packages= row a run prints names the pi discovery plane that row was read from, so a doubled name reads as two installs
```

Those sentences are `demo/cli.test.mjs:462` and `demo/cli.test.mjs:466`, and the suite runs that demo on
every run, so an anonymous row fails the suite rather than reading as a shorter list. The close carries a
certificate the gates resolve: `closed_by: b52632d10985570fa6c3d53b6b88e9d8c8adac4c`, the commit whose
subject is `cli: a package inventory row names the pi plane it was read from`.

## The block the gate reads

```claim
id: config-inventory-rows-name-their-plane
area: configuration
state: fixed
closed_by: b52632d10985570fa6c3d53b6b88e9d8c8adac4c
claim: The inventory line printed rows named only by package name, so one package installed on both of pi's package planes read as a miscount rather than as the two installs it was.
command: mkdir -p .tmp/claims/dup/agent/npm/node_modules/dup-pkg .tmp/claims/dup/cwd/.pi/npm/node_modules/dup-pkg && printf '%s\n' '{"name":"dup-pkg","version":"0.0.1","main":"index.js"}' | tee .tmp/claims/dup/agent/npm/node_modules/dup-pkg/package.json .tmp/claims/dup/cwd/.pi/npm/node_modules/dup-pkg/package.json > /dev/null && printf 'module.exports = {};\n' | tee .tmp/claims/dup/agent/npm/node_modules/dup-pkg/index.js .tmp/claims/dup/cwd/.pi/npm/node_modules/dup-pkg/index.js > /dev/null && PI_CODING_AGENT_DIR="$PWD/.tmp/claims/dup/agent" node cli.mjs --store .tmp/claims/dup/hermetic.sqlite --cwd .tmp/claims/dup/cwd --faux hi -p hi; node cli.mjs --store .tmp/claims/dup/repo.sqlite --faux hi -p hi; node cli.mjs --store .tmp/claims/dup/nosession.sqlite --no-session --faux hi -p hi; grep -n 'packageRowsOf' cli.mjs
exit: 0
tree: 79355ea510ba5ac9aa6a35ee088f1f6d403c5383
pin: dd30101cfc5b0609411dd80b6f93adbc14db14cf
absent: (count of 2 over two indistinguishable names|an anonymous package row)
output:
  packages=2 (dup-pkg@user,dup-pkg@project)
  packages=6 (@mjakl/pi-kagi-api@user,@woksin/pi-context-budget@user,awesome-pi-themes@user,pi-deepinfra@user,pi-goal-x@user,@woksin/pi-context-budget@project)
  packages=6 (@mjakl/pi-kagi-api@user,@woksin/pi-context-budget@user,awesome-pi-themes@user,pi-deepinfra@user,pi-goal-x@user,@woksin/pi-context-budget@project)
  const packageRowsOf = (list) => list.map((row) => {
```

The two identical `packages=6` records are the point: the run printed that line twice, once with a session
and once with `--no-session`, so the doubling is the machine's two installs and not a flag's side effect.
No `absent_in` field is set, so the absent regex is searched over the default surface `README.md,docs/world`.

## Related

- [The settings inventory claim](config-settings-inventory-counts-nothing.md) records the two settings
  columns on the same line, which are still open.
- [The CLI surface](../reference/cli-surface.md) states the inventory line a run prints.
- [The package support page](../reference/package-support.md) names the two package planes
  `src/packages/discover.mjs` reads.
- [The first-run tutorial](../tutorial/first-run.md) quotes an inventory line as a reader sees it.
- [The claims index](../reference/claims-index.md) lists every claim and its state at HEAD.
- [The runbook](../runbooks/next-milestone.md) indexes this claim for the next milestone.
