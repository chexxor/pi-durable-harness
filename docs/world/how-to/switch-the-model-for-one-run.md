# How-to: switch the model for one run

Kind: how-to. One task, its steps, and the check that says it worked.

Measured at tree `40a3e5016ab909e3cfb4d07c20a608ea91b9d411`, pin `v1.5.1`
(sha `dd30101cfc5b0609411dd80b6f93adbc14db14cf`).

## The task

Name the model one run answers with, without editing any settings file. pi spells the two verbs this page
uses, `--model <ref>` and `--provider <name>`, and this harness resolves them through pi's model plane.

## Ask what this machine offers

The scratch directory in this page's paths needs to exist before a run names it:

```bash
mkdir -p .tmp/switch
node cli.mjs --list-models
```

```text
plane: models=5 available (offline through pi's model plane; 5 configured by pi's auth plane)
provider       model                       context  max-out  thinking  images  auth
strata         inkling-2-mini-sq-20        131.1K   16.4K    no        no      configured
strata         qwen3.8-flash-next-iq3_s    204.8K   32.8K    yes       yes     configured
strata         qwen3.8-flash-next-iq3_xxs  131.1K   16.4K    yes       yes     configured
strata         qwen3.8-flash-next-q2_0     131.1K   16.4K    yes       yes     configured
strata-server  qwen3.8-flash-next-iq3_xxs  131.1K   24.6K    yes       no      configured
```

pi's verb supplies the column names and the token shorthand, and pi's fuzzy filter answers the search form
`--list-models <pattern>`, including pi's own wording for no match:

```bash
node cli.mjs --list-models nope
```

```text
No models matching "nope"
```

The `auth` column is this harness's addition beside pi's columns; the row in
[the package support matrix](../reference/package-support.md) states that difference. The row COUNT is
this machine's model declarations read at the tree named above: five rows here, four rows at the tree this
page first quoted. Run `--list-models` before naming a model.

## Switch for one run

```bash
node cli.mjs --store .tmp/switch/a.sqlite --cwd .tmp/switch --model strata/qwen3.8-flash-next-iq3_xxs -p "one run only"
```

That step leaves the offline proof: it reaches a real provider, so it needs whatever that provider needs.
Run it where that is what you want. What you can check offline is the resolution, not the answer.

### A ref a declaration lists but the endpoint does not serve

`--list-models` above lists `qwen3.8-flash-next-iq3_s` because this machine's model declarations name it,
and the endpoint behind `strata` loads only `qwen3.8-flash-next-iq3_xxs` today. A run naming the
declared-but-not-loaded id gets the endpoint's own refusal written into the stream instead of an answer:

```bash
node cli.mjs --store .tmp/switch/e.sqlite --cwd .tmp/switch --mode json --model strata/qwen3.8-flash-next-iq3_s -p "one run only"
```

```text
{"type":"message_end","message":{"role":"assistant","content":[],"api":"openai-completions","provider":"strata","model":"qwen3.8-flash-next-iq3_s","usage":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"totalTokens":0,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"total":0}},"stopReason":"error","timestamp":1795568970406,"errorMessage":"404: {\"message\":\"The model 'qwen3.8-flash-next-iq3_s' is not loaded; currently serving 'qwen3.8-flash-next-iq3_xxs'\",\"type\":\"invalid_request_error\",\"param\":\"model\",\"code\":\"model_not_found\"}","durationMs":91,"thinkingLevel":"off"}}
```

The `"errorMessage"` above is that endpoint's own 404 `model_not_found` wording, carried byte for byte,
with `"stopReason":"error"`. The same command without `--mode json` exits 1 and prints only
`the run committed no assistant text`. [The matrix's wire row](../reference/package-support.md) records
which ids the endpoint serves today and what this harness puts on the request; what a model says about
itself belongs upstream, and this harness carries none of it.

## Check the run answered

The `message_end` record of a json run names both the plane and the model:

```bash
node cli.mjs --store .tmp/switch/b.sqlite --cwd .tmp/switch --mode json --faux "checked" -p "checked"
```

```text
{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"checked"}],"api":"faux:1795568914130:usafbqhwrva","provider":"faux","model":"faux-1","usage":{"input":0,"output":2,"cacheRead":0,"cacheWrite":3013,"totalTokens":3015,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"total":0}},"stopReason":"stop","timestamp":1795568914497,"thinkingLevel":"off"}}
```

`"provider":"faux"` there says pi-ai's scripted plane answered, because the command spelled `--faux`.
A run that spelled a provider ref answers with that provider in the same two fields.

## What gets refused, and why

A ref no provider declares is refused, and the run commits nothing:

```bash
node cli.mjs --store .tmp/switch/c.sqlite --model nope/nope -p "hi"
```

```text
plane: packages=6 (@mjakl/pi-kagi-api@user,@woksin/pi-context-budget@user,awesome-pi-themes@user,pi-deepinfra@user,pi-goal-x@user,@woksin/pi-context-budget@project) extensions=5 loaded=5 bridged=5 commands=19 shortcuts=0 templates=0 skills=0 themes=73 contextFiles=0 theme=starry-night settings=0 unmappedSettings=0 skipped=none
warning [model]: nope/nope does not resolve against the providers this machine declares (faux, strata, strata-server, deepinfra)
the run committed no assistant text
```

That run exits 1. The provider list in the sentence is this machine's, not a remembered one: the run read
this repo's own directory, and the list its refusal printed holds four names. The inventory line the same
run wrote names six package entries and five extensions, and the six are six because
`@woksin/pi-context-budget` is installed in both of pi's package planes - the line names the plane each
row came from (`@user`, `@project`), so a doubled name reads as two installs rather than as one row
printed twice.

A provider ref beside `--faux` is refused at open, in one sentence both gates share:

```bash
node cli.mjs --store .tmp/switch/d.sqlite --model strata/qwen3.8-flash-next-iq3_xxs --faux probe -p "probe"
```

```text
this run spelled --faux, so pi-ai's faux plane answers it; strata/qwen3.8-flash-next-iq3_xxs would reach pi's provider plane instead
```

That run exits 1 before the store opens, so it leaves no store file and no lock.
[The matrix row](../reference/package-support.md) states that rule where the code lives.

The thinking vocabulary is pi-durable's, and a level outside it is refused by name:

```bash
node cli.mjs --thinking nope -p "hi"
```

```text
--thinking needs one of off, minimal, low, medium, high, xhigh, max; got nope
```

## What the screen paints about the model

A run that switches models on the pi-style screen - the default a TTY gets, and the row view reached with
`--tui` or `--row-view` - leaves a status row naming the model the conversation is on. The wording is
pi's, read from pi's pinned interactive layer at this pin (`dist/modes/interactive/interactive-mode.js`).
pi's non-persisting arm, at line 4462 and the row it writes at line 4465:

```text
await this.session.setModel(model, { persist: false });
this.showStatus(`Model: ${model.id}`);
```

pi's settings-writing arm, at line 4597:

```text
this.showStatus(persist ? `Default model: ${model.provider}/${model.id}` : `Model: ${model.id}`);
```

This harness reads those two templates rather than copying them. `piModelStatusWords`
(`src/tui/piscreen.mjs`) searches pi's dist for the templates in a `showStatus(...)` call and THROWS
unless exactly those two are spelled there, so a pin that renames pi's word breaks the row instead of
letting this repo paint a sentence typed here. A real import of it at this tree answers:

```text
{"model":"Model: ${model.id}","persisted":"Default model: ${model.provider}/${model.id}"}
```

`Model: <id>` is the arm this dock paints, in pi's own `dim` theme token, in pi's chat region, and it
follows pi's own back-to-back rule: two switches in a row leave ONE status row naming the LATER model,
because pi sets `lastStatusMessage` and calls `invalidate()` on the `ThemedText` its previous
`showStatus` added rather than appending a second row. `Default model: <provider>/<id>` is pi's
SETTINGS arm: this harness changes the conversation's own model through pi-durable's `set_model` and
writes no pi settings default, so that word is offered by `piModelStatusWords` but never painted, and
[the matrix](../reference/package-support.md) states it as a row this surface names without painting.

`demo/piscreen.test.mjs` is the demo that asserts the painted row, run at the tree named above:

```text
  ok  pi's back-to-back status rule keeps ONE status row: the SECOND model switch UPDATES pi's ThemedText (state.lastStatusMessage then invalidate()) instead of appending a second row: added=[true,false] childrenDelta=2 carried="Model: faux-switch-2"
  ok  the PAINTED frame carries EXACTLY ONE pi model-status row, and it names the LATER switch, in pi's own `Model:` word and pi's dim colour only: rows=["Model: faux-switch-2"] word="Model:"
piscreen: 56/56 checks passed
```

## Checks, in order

| Step | Check |
| --- | --- |
| the plane names candidates | `--list-models` prints one row per candidate with pi's column names |
| the ref resolved | the json run's `message_end` record names `"provider"` and `"model"` |
| a declared ref the endpoint does not load | the `message_end` record's `errorMessage` names `model_not_found` and the id it does serve |
| an unknown ref refused | exit 1, plus the line `the run committed no assistant text` |
| a faux run kept scripted | exit 1, and the store file is absent afterwards |
| the screen names the model | `demo/piscreen.test.mjs` prints `rows=["Model: faux-switch-2"] word="Model:"` |

## Related

- [Settings and policy keys](../reference/settings-and-policy-keys.md) states what a settings file changes
  between runs, and which keys do not cross.
- [The CLI surface](../reference/cli-surface.md) names `--model`, `--provider`, and `--thinking` in the
  table of verbs this harness answers.
