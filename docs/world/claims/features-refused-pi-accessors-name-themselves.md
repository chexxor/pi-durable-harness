Claim: a refused pi accessor threw as a missing property, so the verb this harness does not take went unnamed

Kind: claim. Area: features. This page records one measured finding, and
`scripts/audit-doc-claims.mjs` re-runs its command on every suite run.

Measured at tree `79355ea510ba5ac9aa6a35ee088f1f6d403c5383`, pin `v1.5.1`
(sha `dd30101cfc5b0609411dd80b6f93adbc14db14cf`).
Any file count quoted below is the landing index's, so re-run the command rather than
remembering it.

## The finding, closed

`src/packages/matrix.mjs` names pi's `sessionManager.*` accessors `unsupported`, and until
`44651dbeae379698634bd5b1f5f3d84e6eb3b6f4` this harness handed no `sessionManager` member to a bridged
package at all. That is a refusal the harness made, but it did not read as one. Measured with the real
`@woksin/pi-context-budget` loaded, every bridged tool call printed, twice:

```text
context-budget: event log unavailable: TypeError: Cannot read properties of undefined (reading 'getSessionId')
```

A missing member is the shape of an unnamed hole in this harness's object, and it reads as a bug in the
package rather than as a verb this harness does not take. pi's own loader does not leave its action verbs
missing: it assigns each one the same stub, so calling one throws a message naming it. The close copies
that pattern.

## The command and what it answered

```bash
node --input-type=module -e "import(\"./src/packages/matrix.mjs\").then(({ capabilityMatrix }) => { const row = capabilityMatrix(\"unsupported\").find((entry) => entry.names.includes(\"sessionManager\")); console.log(row.names.filter((name) => name.startsWith(\"sessionManager.\")).join(\",\")); });"; grep -n "Extension action" src/packages/adapter.mjs; node demo/packages.test.mjs | tail -2
```

The first half asks this repo's own matrix which `sessionManager` verbs it names, the second finds the line
that throws, and the last runs the demo that loads a real package and a fixture that calls a refused verb.
The lines that carry the finding, verbatim:

```text
sessionManager.getEntries,sessionManager.getBranch,sessionManager.buildContextEntries,sessionManager.getLeafId,sessionManager.getSessionFile,sessionManager.getSessionId
424:			throw new Error(`Extension action "${name}" is not available: the extension runtime is not initialized (this harness binds no pi ExtensionRunner; the row in src/packages/matrix.mjs names it "unsupported").`);
54/54 checks passed
packages=7 loaded=7 errors=1 offered=read,write,edit,bash,bash,fixture_echo,fixture_refuse,kagi_search,kagi_extract sections=skills,context_agents_md
```

The run also prints a `DIAG` record for the fixture outcome. It is left out here because it carries a
timestamp, which is a fact about the moment of the run rather than about the tree.

Read the four lines in order. Six `sessionManager` verbs are named by the matrix row, so a row's coverage is
answered from names rather than from what happens to be reachable. `src/packages/adapter.mjs:424` is the
stub: it throws in pi's own shape and its message names the verb and the matrix row that refuses it. The
last two lines are `demo/packages.test.mjs`, which loads seven packages with one fixture reporting an
error and answers every check.

## What the close changed

`src/packages/adapter.mjs:394` defines `PI_CONTEXT_REFUSALS`, the same name list the matrix row carries, and
`src/packages/adapter.mjs:421-426` builds `sessionManager` from it, handing each named verb a throwing stub
that quotes the verb back. A handler's own
report now says which pi accessor this harness does not take. What the close does NOT do is answer the verb:
this harness has no pi session to name, and inventing a session id would claim an identity the run never
had. A verb the matrix row does not name is still not handed out at all, which is the half the matrix keeps
falsifiable. The close carries a certificate the gates resolve:
`closed_by: 44651dbeae379698634bd5b1f5f3d84e6eb3b6f4`, the commit whose subject is `packages: a refused pi
accessor is refused BY NAME, in pi's own stub pattern`.

This page carries no `absent` regex, measured rather than assumed: the generated
[package support page](../reference/package-support.md) is a page this repo must never hand-edit, and its
`sessionManager` row already quotes both the reported error and the phrase `unnamed hole in this harness's
object`, so any regex over that wording would fail the drift gate for a reason that says nothing about this
finding.

## The block the gate reads

```claim
id: features-refused-pi-accessors-name-themselves
area: features
state: fixed
closed_by: 44651dbeae379698634bd5b1f5f3d84e6eb3b6f4
claim: A bridged package that called a pi session accessor reported a missing property on an unnamed object, so the verb this harness refuses went unnamed and read as a bug in the package.
command: node --input-type=module -e "import(\"./src/packages/matrix.mjs\").then(({ capabilityMatrix }) => { const row = capabilityMatrix(\"unsupported\").find((entry) => entry.names.includes(\"sessionManager\")); console.log(row.names.filter((name) => name.startsWith(\"sessionManager.\")).join(\",\")); });"; grep -n "Extension action" src/packages/adapter.mjs; node demo/packages.test.mjs | tail -2
exit: 0
tree: 79355ea510ba5ac9aa6a35ee088f1f6d403c5383
pin: dd30101cfc5b0609411dd80b6f93adbc14db14cf
output:
  sessionManager.getSessionId
  Extension action "${name}" is not available
  54/54 checks passed
  packages=7 loaded=7 errors=1
```

## Related

- [The package support page](../reference/package-support.md) carries the matrix row this finding is about.
- [What this repo proves](../explanation/what-this-repo-proves.md) states why a named refusal is proof and
  a silent hole is not.
- [The claims index](../reference/claims-index.md) lists every claim and its state at HEAD.
- [The runbook](../runbooks/next-milestone.md) indexes this claim for the next milestone.
