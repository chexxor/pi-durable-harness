// demo/cli.test.mjs - the CLI surfaces, run as PROCESSES rather than as imports: every mode here is a real
// `cli.mjs` invocation, and one shared harness-invocation path has to answer for all of them.
//
// WHY CHILD PROCESSES AND NOT IMPORTS: the contract says print, JSON and RPC are each exercised "against one
// shared harness invocation path", and the only way to know the path is shared - rather than three near-copies
// that happen to agree - is to run the surface a user runs, in a process of its own, and read what comes out.
// The shared path is src/cli-intent.mjs's `harnessInvocation`, and this demo also calls it directly for the
// recovery half, because a recovery is a SECOND PROCESS on the same store and the parent has to be the one
// that kills the first.
//
// PROVENANCE: the seam is ~/Git/Durian-Pi/cli.mjs and ~/Git/Durian-Pi/intent.mjs (one verb per process, flags
// resolved to one intent, one requestId printed so a caller can await the result), read 2026-11-15 at pin
// v1.5.1. What changed: the seat/broker spool half of intent.mjs is dropped (one store per directory, and
// another process driving that store is src/ownership.mjs + src/attach.mjs' story, proved in
// demo/attach.test.mjs); pi's per-session-file verbs (`--continue`, `--resume`, `--session <file>`) become
// pi-durable's verbs on one store (`-c`/`-r` reopen the store's root line, `--session <id>` names a
// ConversationId), and pi's `--session-dir` becomes `--store` - both refusals are rows in
// docs/world/reference/package-support.md, not silence.
//
// The replay rule, read from the pinned dist rather than remembered:
//   node_modules/@earendil-works/pi-durable/dist/harness/types.d.ts, inside ToolRegistration:
//     /** Whether an interrupted execution may rerun on recovery. Default `unsafe`. */
//     readonly replay?: "safe" | "unsafe";
//   dist/harness/tool.d.ts: "Durable intent: the final arguments and the replay policy recorded before
//   execution." (ToolTaskCheckpoint phase "execute" carries { arguments, replay }) and
//     "the tool reruns on reopen only when it is declared `replay: \"safe\"`; otherwise the model gets an
//      `interrupted` error result with the output committed so far."
//   pi-durable's README: "There is no sleep in the middle of a phase: a phase reruns from its top after a
//   restart." - which is why the demo's marker counts EXECUTIONS, not checkpoints.
//
// Offline: every model turn is core.mjs's faux plane (pi-ai's faux provider) - no key read, no network.
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chooseSurface } from "../src/cli-intent.mjs";
import { piSettings } from "../src/settings.mjs";
import { capabilityMatrix } from "../src/packages/matrix.mjs";

const ROOT = process.cwd();
const CLI = join(ROOT, "cli.mjs");
const OPEN = join(ROOT, "demo", "cli-open.mjs");
const checks = [];
const notes = [];

function record(condition, claim, evidence = "") {
 checks.push({ condition, claim, evidence });
 const line = `  ${condition ? "ok " : "NOT"} ${claim}${evidence ? `: ${evidence}` : ""}`;
 console.log(line);
}

/** Run one script as its own process, optionally killing it partway through.
 *
 * `killAfterMs` is how the replay half of the contract gets a process that died IN THE MIDDLE of a tool
 * call: the fixture's tool writes its marker first and then sits inside its phase, so the marker proves
 * the effect happened and the kill proves the process never reached the end of the phase. The exit event
 * is awaited explicitly - Node's ChildProcess at this version has `once`/`kill`, not `wait()` - and the
 * stdout/stderr listeners are attached before the pipe is written, so the last reply line is in the
 * buffer before the verdict reads it.
 *
 * `killWhen` replaces the fixed schedule with the CHILD's own readiness signal, polled every 50ms: the
 * kill is allowed as soon as the predicate says the run is inside its tool call, and `killAfterMs` then
 * bounds the wait (the kill still happens at the bound, so a run that never gets there is still killed and
 * the checks below still report it). MEASURED reason: at a fixed 1800ms the updated host (kernel
 * 7.3.4-300.fc45) killed the run BEFORE the tool wrote its marker - `marker lines=0`, and the three checks
 * that read the marker and the settlement all reported the wrong shape - while the same demo passed on the
 * previous host. The marker file appearing is the fixture's own proof that the call started.
 */
async function awaitExit(child) {
 return await new Promise((done) => child.once("exit", done));
}

async function runScript(script, args, { stdin = null, killAfterMs = null, killWhen = null, env = null } = {}) {
 // `env` is for runs whose fixture HAS to control where pi looks: pi's `getAgentDir()` honours
 // `PI_CODING_AGENT_DIR` (`node_modules/@earendil-works/pi-coding-agent/dist/config.js`, `ENV_AGENT_DIR`).
 // `spawn`'s `env` REPLACES the environment rather than adding to it, so a fixture run spreads `process.env`
 // first - a run that lost PATH or HOME would fail for a reason that has nothing to do with the check.
 const child = spawn("node", [script, ...args], {
  cwd: ROOT,
  stdio: ["pipe", "pipe", "pipe"],
  ...(env ? { env: { ...process.env, ...env } } : {}),
 });
 let stdout = "";
 let stderr = "";
 child.stdout.on("data", (chunk) => { stdout += String(chunk); });
 child.stderr.on("data", (chunk) => { stderr += String(chunk); });
 if (stdin !== null) child.stdin.write(stdin);
 child.stdin.end();
 let killed = false;
 if (killAfterMs !== null || killWhen !== null) {
  const bound = killAfterMs ?? 30000;
  const started = Date.now();
  const timer = setInterval(() => {
   if (child.exitCode !== null) { clearInterval(timer); return; }
   if ((killWhen ? killWhen() : false) || Date.now() - started >= bound) {
    killed = true;
    clearInterval(timer);
    child.kill("SIGKILL");
   }
  }, 50);
  await awaitExit(child);
  clearInterval(timer);
 } else {
  await awaitExit(child);
 }
 return { stdout, stderr, exit: child.exitCode, signal: child.signal, killed };
}

async function main() {
 const cwd = mkdtempSync(join(tmpdir(), "dh-cli-"));
 const store = join(cwd, "h.sqlite");
 const fauxReply = "the answer this CLI run commits";
 // pi's OWN discovery has to find something for the expansion rows to mean anything, so the fixture cwd
 // carries a project prompt template and a project skill in pi's documented layouts (.pi/prompts/*.md and
 // .pi/skills/<name>/SKILL.md with a `description` in frontmatter, which pi's loader warns about when it
 // is missing). Nothing here registers them: src/packages/loader.mjs asks pi's DefaultResourceLoader, and
 // pi reports them as scope "project".
 mkdirSync(join(cwd, ".pi", "prompts"), { recursive: true });
 writeFileSync(join(cwd, ".pi", "prompts", "review.md"), "---\ndescription: Review staged git changes\nargument-hint: \"[focus]\"\n---\nReview the staged changes. Focus on ${1:-correctness, security, and error handling}. All args: $@ | ${@:2}\n");
 mkdirSync(join(cwd, ".pi", "skills", "note-skill"), { recursive: true });
 writeFileSync(join(cwd, ".pi", "skills", "note-skill", "SKILL.md"), "---\nname: note-skill\ndescription: Take notes on demand\n---\n# Note skill\nSay NOTES when asked.\n");

 // 1) print mode: the answer's TEXT only, from a reopened-capable invocation.
 const printRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "-p", "say the line"]);
 const printOut = printRun.stdout.trim();
 record(printRun.exit === 0 && !printRun.killed,
  "print mode exits 0", `stdout=${JSON.stringify(printOut)}`);
 record(printOut === fauxReply,
  "print mode answers with only the final answer text",
  `stdout is exactly the scripted reply (${printOut.slice(0, 60)})`);
 record(!printOut.includes("{"), "print mode leaks no entry records", `no brace in ${JSON.stringify(printOut)}`);

 // 2) json mode on the SAME store: the reopened run sees the print run's line AND its own turn as NDJSON.
 const jsonRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--mode", "json", "-c", "and again"]);
 const jsonLines = jsonRun.stdout.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } });
 const parsed = jsonLines.filter(Boolean);
 record(jsonRun.exit === 0 && parsed.length === jsonLines.length,
  "json mode emits one parseable record per line", `${parsed.length} of ${jsonLines.length} lines parsed (exit ${jsonRun.exit})`);
 record(parsed[0]?.type === "session" && parsed.every((e) => e.type !== undefined),
  "json mode emits pi's JSON records: a session header then event records (docs/json.md)",
  `types=${[...new Set(parsed.map((e) => e.type))].join(",")}`);
 const assistantEnds = parsed.filter((e) => e.type === "message_end" && e.message?.role === "assistant");
 record(assistantEnds.length >= 1 && assistantEnds.every((e) => Array.isArray(e.message?.content) && e.message.content.length > 0),
  "json mode carries the assistant message the provider answered with (pi's message_end record)",
  `assistant content blocks=${assistantEnds.map((e) => e.message.content.length).join(",")}`);
 const userEnds = parsed.filter((e) => e.type === "message_end" && e.message?.role === "user");
 record(userEnds.length >= 2,
  "json mode on a reopened store shows BOTH the first run's input and this run's",
  `pi user message_end records=${userEnds.length}`);

 // 3) RPC mode: a JSONL command sequence in, one answer per command out, over the shared rpc handler.
 const rpcRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--mode", "rpc"], {
  stdin: JSON.stringify({ command: "status" }) + "\n"
   + JSON.stringify({ command: "prompt", text: "rpc says hello", requestId: "cli-rpc-dedupe" }) + "\n"
   + JSON.stringify({ command: "prompt", text: "rpc says hello", requestId: "cli-rpc-dedupe" }) + "\n"
   + JSON.stringify({ command: "read", limit: 30 }) + "\n"
   + JSON.stringify({ command: "notacommand" }) + "\n",
 });
 const rpcRecords = rpcRun.stdout.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } });
 const ready = rpcRecords[0];
 const rest = rpcRecords.slice(1);
 // pi's protocol: a command answers {type:"response", command, success, data}; the run's events
 // (docs/json.md) stream beside those responses.
 const responses = rest.filter((r) => r.type === "response");
 const events = rest.filter((r) => r.type !== "response");
 record(rpcRun.exit === 0 && ready?.type === "ready" && ready.conversationId !== undefined && Array.isArray(ready.commands) && ready.commands.length > 0,
  "rpc mode announces itself once, with the command set", `ready commands=${(ready?.commands ?? []).join(",")}`);
 record(responses.length === 5,
  "rpc answers every command line, including a bad one", `5 commands sent (status, two prompts, read, one non-command) -> responses=${responses.length}, events=${events.length}, exit=${rpcRun.exit}`);
 record(responses.every((r) => r.type === "response" && typeof r.success === "boolean" && r.command && (r.success ? r.data !== undefined : typeof r.error === "string")),
  "every answer is a pi response record (type, command, success, data or error)",
  `responses=${responses.length} commands=${responses.map((r) => r.command).join(",")}`);
 const statusAnswer = responses[0];
 record(statusAnswer.command === "status" && statusAnswer.success && statusAnswer.data?.newestEntry !== undefined,
  "status answers with the store's state",
  `newestEntry=${statusAnswer.data?.newestEntry} conversation=${statusAnswer.data?.conversation}`);
 const prompts = responses.filter((a) => a.command === "prompt");
 record(prompts.length === 2 && prompts.every((p) => p.success && p.data?.requestId && p.data?.submissionId !== undefined),
  "rpc queues both prompt commands onto the ONE mutation line",
  `submissionIds=${prompts.map((p) => p.data?.submissionId).join(",")} requestIds=${prompts.map((p) => p.data?.requestId).join(",")}`);
 record(new Set(prompts.map((p) => p.data?.submissionId)).size === 1,
  "the repeated requestId names ONE queued input (requestId is pi-durable's exactly-once admission key)",
  `submissionIds=${[...new Set(prompts.map((p) => p.data?.submissionId))].join(",")} requestIds=${[...new Set(prompts.map((p) => p.data?.requestId))].join(",")}`);
 const readAnswer = responses.find((a) => a.command === "read");
 record(readAnswer?.success && Array.isArray(readAnswer?.data?.items),
  "rpc read answers with committed entries, not a reconstruction", `items=${(readAnswer?.data?.items ?? []).length}`);
 const bad = responses.find((a) => a.command === "notacommand");
 record(bad?.success === false && String(bad?.error ?? "").includes("notacommand"),
  "an unknown command is a refusal, not a silent stall", JSON.stringify(bad?.error ?? bad));
 const readIds = (readAnswer?.data?.items ?? []).map((item) => item.id);
 record(readIds.length > 0 && readIds.every((id) => typeof id === "number"),
  "rpc read rows carry pi-durable EntryIds", `ids=${readIds.join(",")}`);
 const userEntries = (readAnswer?.data?.items ?? []).filter((item) => item.kind === "pi.user");
 record(userEntries.length >= 3,
  "the store's line carries print, json and rpc inputs side by side",
  `pi.user ids=${userEntries.map((e) => e.id).join(",")}`);
 record(events.length > 0 && events.some((e) => e.type === "agent_start") && events.some((e) => e.type === "message_end" && e.message?.role === "assistant") && events.some((e) => e.type === "agent_settled"),
  "rpc streams pi's session-event records for the run (docs/json.md), from committed entries only",
  `events=${events.length} types=${[...new Set(events.map((e) => e.type))].join(",")}`);
 record(!events.some((e) => ["text_delta", "thinking_delta", "toolcall_delta"].includes(e.type)),
  "no invented streaming-delta records are claimed",
  `delta records=${events.filter((e) => ["text_delta", "thinking_delta", "toolcall_delta"].includes(e.type)).length}`);
 record(!rpcRun.stderr.includes("Session is closed"),
  "rpc settled the queued prompts before closing", `stderr=${JSON.stringify(rpcRun.stderr.trim().slice(0, 80))}`);

 // 4) The reopen verbs answer through the shared intent shape, measured rather than remembered: a third
 // print invocation with `-c` must see the store's earlier lines. Importing cli-intent here is the same
 // module cli.mjs calls, so "shared path" is checked against the thing that decides the open.
 const { harnessInvocation, priorLines } = await import("../src/cli-intent.mjs");
 const prior = await priorLines(store);
 record(prior.length >= 1,
  "the store's committed line is measurable BEFORE the open (pi-durable's opener wrote the file)",
  `conversationIds=${prior.join(",")}`);
 const reopened = await harnessInvocation({ store, cwd, continue: true, messages: [], faux: fauxReply });
 record(reopened.reopened === true && reopened.intent.verb === "continue",
  "the continue verb resolves to a reopen of the SAME conversation, not a new line",
  `conversation=${reopened.conversation.id} priorLines=${reopened.priorLines.join(",")}`);
 const { commandNames } = await import("../src/rpc.mjs");
 record(reopened.commands.join(",") === commandNames().join(",") && commandNames().includes("get_state") && commandNames().includes("bash"),
  "the shared path carries the rpc command set to every surface",
  `commands=${reopened.commands.join(",")}`);
 await reopened.harness.close(reopened.context);

 // 5) The replay rule, measured from outside: an unsafe tool killed mid-call does NOT run again on reopen,
 // a safe one does. The fixture declares both policies on the same tool body. Each policy gets its OWN
 // marker file, because the readiness signal for the kill is "this run's tool call started" - a shared file
 // would already exist when the second run spawns and the kill would land before its call began.
 const markerUnsafe = join(cwd, "marker-unsafe.txt");
 const markerSafe = join(cwd, "marker-safe.txt");
 // The readiness signal is the fixture's OWN marker LINE, not the file's existence: the tool appends
 // `ran pid=<pid>` and then sits in its phase, and a file that exists but holds no line yet means the append
 // had not finished, which is what made a kill-on-existence land before the effect (marker lines=0).
 const markerStarted = (path) => {
  try { return readFileSync(path, "utf8").includes("ran pid="); } catch { return false; }
 };
 const killRun = await runScript(OPEN, ["--store", store, "--cwd", cwd, "--marker", markerUnsafe, "--probe", "unsafe",
  "--faux", "call the probe", "call the probe"], { killWhen: () => markerStarted(markerUnsafe), killAfterMs: 30000 });
 record(killRun.killed && killRun.exit !== 0,
  "the unsafe run was killed inside its tool call", `exit=${killRun.exit} signal=${killRun.stderr.includes("SIGKILL") ? "SIGKILL" : "?"}`);
 const markerAfterKill = () => {
  try { return readFileSync(markerUnsafe, "utf8").split("\n").filter((l) => l.trim()).length; } catch { return 0; }
 };
 const linesAfterKill = markerAfterKill();
 record(linesAfterKill === 1,
  "the dead process' side effect is on disk exactly once before the reopen",
  `marker lines=${linesAfterKill}`);
 const reopenUnsafe = await runScript(OPEN, ["--store", store, "--cwd", cwd, "--marker", markerUnsafe, "--probe", "unsafe"]);
 const reopenReport = (() => { try { return JSON.parse(reopenUnsafe.stdout); } catch { return null; } })();
 record(reopenReport !== null && reopenReport.invocation === "unsafe",
  "the reopen reports its own shape", `invocation=${reopenReport?.invocation}`);
 record(reopenReport?.reopened === true,
  "the reopen measured that the store already had a committed line", `priorLines=${(reopenReport?.priorLines ?? []).join(",")}`);
 record(markerAfterKill() === linesAfterKill,
  "an interrupted UNSAFE tool did not run again on reopen (its side effect stayed at one line)",
  `marker lines=${markerAfterKill()}`);
 const interrupted = (reopenReport?.toolResults ?? []).filter((t) => t.codes.length > 0);
 record(interrupted.length >= 1,
  "the interrupted call settled as a tool result WITH diagnostics (the model can see it)",
  `toolResults=${JSON.stringify(reopenReport?.toolResults)}`);
 record(JSON.stringify(reopenReport?.toolResults ?? []).match(/interrupt|abandon/i) !== null,
  "the settlement names pi-durable's own word for the cut-off call",
  `codes=${JSON.stringify((reopenReport?.toolResults ?? []).map((t) => t.codes))}`);
 const safeKill = await runScript(OPEN, ["--store", store, "--cwd", cwd, "--marker", markerSafe, "--probe", "safe",
  "--faux", "call the probe", "call it safely"], { killWhen: () => markerStarted(markerSafe), killAfterMs: 30000 });
 record(safeKill.killed, "the safe-policy run was killed inside its call too", `exit=${safeKill.exit}`);
 const markerSafeLines = () => {
  try { return readFileSync(markerSafe, "utf8").split("\n").filter((l) => l.trim()).length; } catch { return 0; }
 };
 const linesBeforeSafeReopen = markerSafeLines();
 const reopenSafe = await runScript(OPEN, ["--store", store, "--cwd", cwd, "--marker", markerSafe, "--probe", "safe"]);
 const safeReport = (() => { try { return JSON.parse(reopenSafe.stdout); } catch { return null; } })();
 record(markerSafeLines() > linesBeforeSafeReopen,
  "a replay-SAFE tool DID rerun on reopen (marker gained a line): the FIELD decides, not our code",
  `lines=${linesBeforeSafeReopen} -> ${markerSafeLines()}`);
 record(safeReport?.invocation === "safe",
  "the safe reopen went through the same shared path", `invocation=${safeReport?.invocation}`);

 // 6) The refusals pi's surface has that this harness cannot match are named, not silently accepted.
 const badFlag = await runScript(CLI, ["--session-dir", cwd, "-p", "x"]);
 record(badFlag.exit !== 0 && (badFlag.stderr + badFlag.stdout).includes("this harness does not take it"),
  "pi's --session-dir is refused BY NAME in pi's own help words rather than guessed",
  `${JSON.stringify((badFlag.stderr + badFlag.stdout).trim().slice(0, 90))}`);

 // 6b) pi's option table is CONSULTED (src/piflags.mjs reads pi's pinned `Options:` block), so pi's
 //     aliases work, a pi flag with no plane here is refused BY NAME in pi's own words, a spelling pi
 //     does not name keeps the harness's own unknown-flag rejection, and pi's `--` ends option parsing.
 const aliasRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "-nt", "-p", "aliases"]);
 record(aliasRun.exit === 0 && !aliasRun.stderr.includes("unknown") && aliasRun.stderr.includes("plane:"),
  "pi's short aliases (-nt, -p) are honoured as pi's --no-tools/--print", `stderr=${JSON.stringify(aliasRun.stderr.trim().slice(0, 60))}`);
 const versionAlias = await runScript(CLI, ["-v"]);
 record(versionAlias.exit === 0 && versionAlias.stdout.includes("pin v"),
  "pi's -v alias answers pi's --version verb from the pin on disk", `stdout=${versionAlias.stdout.trim().slice(0, 60)}`);
 // WHICH pi flags must be refused comes from the matrix, not from a list remembered here: one row names
 // the spellings pi's own `Options:` table (read off pi's pinned dist by src/piflags.mjs) that no branch of
 // cli.mjs' parseArgs answers, and every one of those names is run against the CLI below. A pi flag this
 // harness starts SWALLOWING, or a row that stops naming a refusal, turns these checks red.
 const refusalRow = capabilityMatrix(null).find((row) => row.capability === "pi's CLI options this harness answers no branch for, refused BY NAME at the flag parser");
 record(Boolean(refusalRow),
  "the capability matrix carries the refused pi flags as ONE row",
  `names=${refusalRow?.names?.length ?? 0}`);
 const honouredRows = capabilityMatrix(null).filter((row) => row.status === "shimmed" && String(row.capability).includes("invocation"));
 record(honouredRows.length > 0,
  "the honoured pi spellings are named by their own rows (not by this demo's list)",
  `rows=${honouredRows.map((row) => row.capability).join(" | ").slice(0, 120)}`);
 for (const spelling of refusalRow?.names ?? []) {
  const refused = await runScript(CLI, [spelling, "x"]);
  record(refused.exit !== 0 && refused.stderr.includes("pi flag") && refused.stderr.includes("this harness does not take it"),
   `pi's ${spelling} is refused BY NAME quoting pi's own words (the matrix row names it)`,
   `stderr=${JSON.stringify(refused.stderr.trim().slice(0, 70))}`);
 }
 const notPi = await runScript(CLI, ["--not-a-flag"]);
 record(notPi.exit !== 0 && notPi.stderr.includes("unknown flag"),
  "a spelling pi's table does not name keeps the harness's own unknown-flag rejection", `stderr=${JSON.stringify(notPi.stderr.trim())}`);
 const afterDash = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--", "-p", "literal prompt"]);
 record(afterDash.exit === 0 && afterDash.stdout.includes(fauxReply) && !afterDash.stderr.includes("unknown"),
  "pi's `--` ends option parsing, so `-p literal prompt` stays the prompt words", `stdout=${afterDash.stdout.trim()}`);
 // pi's `--list-models [search]`, answered offline through pi's own model plane BEFORE the store claim.
 const listed = await runScript(CLI, ["--list-models"]);
 record(listed.exit === 0 && listed.stdout.includes("provider") && listed.stdout.includes("max-out") && listed.stderr.includes("plane: models="),
  "pi's --list-models prints pi's own table over pi's model plane (offline, auth beside it)", `stdout=${JSON.stringify(listed.stdout.trim().split(String.fromCharCode(10))[0])}`);
 const searched = await runScript(CLI, ["--list-models", "zzz-no-such-model"]);
 record(searched.exit === 0 && searched.stdout.includes("No models matching"),
  "pi's --list-models [search] takes pi's optional value and says so when nothing matches", `stdout=${searched.stdout.trim()}`);
 // pi's `--extension/-e <path>` goes to pi's OWN loader under pi's OWN option name (no second discovery
 // rule), and the run names what that path loaded and registered.
 const extPath = join(cwd, "shout-ext.ts");
 writeFileSync(extPath, "export default (pi) => {\n pi.registerCommand(\"shouty\", { description: \"A command an explicit -e path registers.\", handler: async (args, ctx) => {} });\n};\n");
 const extRun = await runScript(CLI, ["--store", join(cwd, "e.sqlite"), "--cwd", cwd, "--faux", fauxReply, "-e", extPath, "-p", "explicit extension"]);
 record(extRun.exit === 0 && extRun.stderr.includes(`explicit: paths=${extPath}`) && extRun.stderr.includes("registeredCommands=/shouty"),
  "-e <path> loads an explicit extension through pi's loader and names its command", `stderr=${JSON.stringify(extRun.stderr.split(String.fromCharCode(10)).filter((l) => l.startsWith("explicit:")).join(" | ").slice(0, 120))}`);

 // 7) The interactive TUI is reachable from the CLI itself, not only from a two-process fixture:
 //    --tui paints the writer view over the conversation THIS process owns, and a typed line becomes
 //    one durable submission on this process\'s own mutation line (src/tui/writer.mjs).
 const tuiRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--tui"], { stdin: "hello tui\nq\n" });
 record(tuiRun.exit === 0 && tuiRun.stderr.includes("submitted: requestId=") && tuiRun.stderr.includes("submissionId="),
  "--tui submits a typed line to the session this process owns (acknowledgements go to stderr)",
  `stderr=${JSON.stringify(tuiRun.stderr.trim().slice(0, 140))}`);
 const tuiProof = await runScript(CLI, ["--store", store, "--cwd", cwd, "-c", "--mode", "json"]);
 const tuiRecords = tuiProof.stdout.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
 const tuiUser = tuiRecords.filter((r) => r.type === "message_end" && r.message?.role === "user" && JSON.stringify(r.message).includes("hello tui"));
 record(tuiUser.length === 1,
  "the typed TUI line is committed on the SAME store line the other modes use",
  `user records naming it=${tuiUser.length} of ${tuiRecords.filter((r) => r.type === "message_end" && r.message?.role === "user").length} user records`);
 record(tuiRecords.some((r) => r.type === "session") && tuiRecords.some((r) => r.type === "message_end" && r.message?.role === "assistant"),
  "the reopen prints pi\'s session header and the assistant answers the TUI turn committed",
  `records=${tuiRecords.length} types=${[...new Set(tuiRecords.map((r) => r.type))].join(",")}`);

 // 8) The surface a BARE invocation opens, and the keystroke vocabulary a real terminal uses.
 //    chooseSurface is the rule cli.mjs follows, so `npm run cli` in a terminal IS the interactive
 //    window, while a piped run that gets no prompt still errors instead of sitting open forever.
 const tuiSurface = chooseSurface({ messages: [], mode: null, print: false, attach: false }, { isTty: true });
 const pipedSurface = chooseSurface({ messages: [], mode: null, print: false, attach: false }, { isTty: false });
 const printSurface = chooseSurface({ messages: ["hello"], mode: null, print: true, attach: false }, { isTty: true });
 const rpcSurface = chooseSurface({ messages: [], mode: "rpc", print: false, attach: false }, { isTty: true });
 record(tuiSurface === "tui" && pipedSurface === "print" && printSurface === "print" && rpcSurface === "rpc",
   "a bare run in a terminal opens the TUI; a piped run, a prompt and --mode rpc keep their own surface",
   `tty=${tuiSurface} piped=${pipedSurface} print=${printSurface} rpc=${rpcSurface}`);
 // The keystroke path, proved headlessly: `--keystroke-input` makes a piped run hand over keys the way a
 // terminal does (pi-tui\'s parseKey decides the key from one piece). Durian-Pi\'s headless rule that a
 // bare `q` quits survives only on an EMPTY line, so a chat line can say "quiet re-run" whole, and a
 // line of `quit` on its own ends the session without ever reaching the agent.
 const keystrokeRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--tui", "--keystroke-input"], { stdin: "quiet re-run\rquit\r" });
 const acks = keystrokeRun.stderr.split("\n").filter((line) => line.includes("submitted: requestId="));
 const ackIds = acks.map((line) => (line.match(/requestId=(\S+)/) ?? ["", ""])[1]);
 // WHY THE ACK NO LONGER CARRIES THE WORDS: pi-durable's `requestId` is a SUBMISSION identity, and pi's rule
 // is that every ENTER finishes a draft and every finished draft is a NEW prompt, so the TUI's fallback id names
 // the submission EVENT (`tui:<pid>:<n>`, src/tui/writer.mjs) rather than a fingerprint of the text. "the line
 // went in whole" is therefore proven by the committed pi.user row below, and this check keeps its own two halves:
 // ONE admission for the two-line feed, and pi-durable's own identity words in that ack.
 record(keystrokeRun.exit === 0 && acks.length === 1 && new Set(ackIds).size === 1 && ackIds[0] !== "",
   "the keystroke stream keeps q and r as letters and admits EXACTLY ONE line for the two-line feed (the bare `quit` line ends the session and admits nothing), and that ack names pi-durable's own submission identity rather than the words typed",
   `ack=${JSON.stringify(acks)} requestId=${JSON.stringify(ackIds)} exit=${keystrokeRun.exit}`);
 const keystrokeProof = await runScript(CLI, ["--store", store, "--cwd", cwd, "-c", "--mode", "json"]);
 const keystrokeRecords = keystrokeProof.stdout.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
 const keystrokeUser = keystrokeRecords.filter((r) => r.type === "message_end" && r.message?.role === "user" && JSON.stringify(r.message).includes("quiet re-run"));
 const keystrokeQuit = keystrokeRecords.filter((r) => r.type === "message_end" && r.message?.role === "user" && JSON.stringify(r.message.content ?? "").includes("\"quit\""));
 record(keystrokeUser.length === 1,
   "the keystroke line is committed once on this store, and the `quit` line never reached the agent",
   `user=${keystrokeUser.length} quit=${keystrokeQuit.length}`);


 // 9) pi's INPUT expansion plane, end to end: a `/template` and a `/skill:name` expand BEFORE the text
 //    enters the agent (docs/prompt-templates.md and docs/skills.md name that boundary), over the plane
 //    pi discovered for this cwd, and a command a loaded pi package registers is refused by name instead
 //    of running pi's command dispatch (docs/rpc-commands.md: "Extension commands are not allowed").
 const templateRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "-p", '/review "API compatibility"'], {});
 const templateProof = await runScript(CLI, ["--store", store, "--cwd", cwd, "-c", "--mode", "json"]);
 const templateRecords = templateProof.stdout.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
 const expandedTemplate = templateRecords.filter((r) => r.type === "message_end" && r.message?.role === "user" && JSON.stringify(r.message).includes("Focus on API compatibility"));
 const literalTemplate = templateRecords.filter((r) => r.type === "message_end" && r.message?.role === "user" && JSON.stringify(r.message).includes("${1:-"));
 record(expandedTemplate.length === 1 && literalTemplate.length === 0,
   "/review \"API compatibility\" became pi's template text with pi's substitution table applied (the placeholder is gone, and the quoted argument is ONE argument)",
   `expanded=${expandedTemplate.length} literal=${literalTemplate.length} stderr=${templateRun.stderr.slice(0, 90)}`);
 const defaultRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "-p", "/review"], {});
 const defaultProof = await runScript(CLI, ["--store", store, "--cwd", cwd, "-c", "--mode", "json"]);
 const defaultRecords = defaultProof.stdout.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
 const defaultUser = defaultRecords.filter((r) => r.type === "message_end" && r.message?.role === "user" && JSON.stringify(r.message).includes("correctness, security, and error handling"));
 record(defaultUser.length === 1,
   "a bare /review answers the template's `${1:-default}` clause, which is pi's documented substitution rather than an empty argument",
   `defaulted=${defaultUser.length} of user rows=${defaultRecords.filter((r) => r.type === "message_end" && r.message?.role === "user").length}`);
 const skillRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "-c", "-p", "/skill:note-skill now"], {});
 const skillProof = await runScript(CLI, ["--store", store, "--cwd", cwd, "-c", "--mode", "json"]);
 const skillRecords = skillProof.stdout.split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
 const skillUser = skillRecords.filter((r) => r.type === "message_end" && r.message?.role === "user" && JSON.stringify(r.message).includes("<skill name=") && JSON.stringify(r.message).includes("note-skill") && JSON.stringify(r.message).includes("References are relative to") && JSON.stringify(r.message).includes("Say NOTES when asked") && JSON.stringify(r.message).includes("now"));
 record(skillUser.length === 1,
   "/skill:note-skill became pi's own <skill name= location=> block over pi's stripFrontmatter body with the arguments appended (dist/core/agent-session.js `_expandSkillCommand`, docs/skills.md: 'Arguments after /skill:name are appended to the loaded instructions as a user request')",
   `skill rows=${skillUser.length} stderr=${skillRun.stderr.slice(0, 90)}`);
 const tuiTheme = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--tui", "--width", "50", "--height", "10", "--keystroke-input"],
   { stdin: "themed line\rquit\r" });
 // pi chose its palette from pi's own two places: the `theme` SETTING (pi's settings file) and the theme
 // RECORD pi's loader discovered for the run - and the codes it painted are pi's rgb triple, not a hue
 // typed in this file (docs/themes.md names the setting; src/tui/theme.mjs reads the record).
 record(tuiTheme.stderr.includes("theme: starry-night") && tuiTheme.stderr.includes("rows coloured=") && !tuiTheme.stderr.includes("rows coloured=0") &&
   tuiTheme.stderr.includes("palette=38;2;"),
   "the interactive window colours its rows with pi's discovered theme rather than its own palette",
   `stderr=${tuiTheme.stderr.trim().split("\n").slice(-3).join(" | ").slice(0, 190)}`);
 const commandRefusal = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "-c", "-p", "/goal start"], {});
 record(commandRefusal.exit !== 0 && (commandRefusal.stdout + commandRefusal.stderr).includes("goal") && (commandRefusal.stdout + commandRefusal.stderr).includes("refused by name"),
   "a command a discovered pi package registers is refused BY NAME, not run and not dropped",
   `exit=${commandRefusal.exit} out=${(commandRefusal.stdout + commandRefusal.stderr).trim().slice(0, 140)}`);

 // 10) THE PLANE the user path composes before Harness.open, read out of the run's own stderr. The
 // counts come from THIS run - pi's packages pi found here, pi's project resources in THIS fixture cwd,
 // pi's themes on this machine - so the line is evidence that a print run re-uses pi's package/settings/
 // provider plane rather than opening a bare pi-durable session that happens to script a faux answer.
 const planeRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "-p", "plane check"], {});
 const planeLine = planeRun.stderr.split("\n").find((l) => l.startsWith("plane:")) ?? "";
 const numOf = (line, key) => Number((line.match(new RegExp(`${key}=(\\d+)`)) ?? [])[1] ?? -1);
 record(planeLine.startsWith("plane:") && numOf(planeLine, "packages") >= 1 && numOf(planeLine, "templates") >= 1 &&
  numOf(planeLine, "skills") >= 1 && numOf(planeLine, "themes") >= 1 && numOf(planeLine, "bridged") >= 1,
  "the print surface composes pi's plane before opening: pi's packages, THIS cwd's templates/skills and pi's themes are counted from the run",
  `plane=${planeLine.slice(0, 210)}`);
 // pi's per-kind opt-out flags reach that same plane and the inventory says which kind did not load
 // (docs/cli.md names --no-extensions/--no-themes; a kind that silently did not load would be invisible).
 const offRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--no-extensions", "--no-themes", "-p", "plane check"], {});
 const offLine = offRun.stderr.split("\n").find((l) => l.startsWith("plane:")) ?? "";
 record(offLine.includes("skipped=extensions") && offLine.includes("themes") &&
  numOf(offLine, "bridged") < numOf(planeLine, "bridged") && numOf(offLine, "themes") < numOf(planeLine, "themes"),
  "--no-extensions and --no-themes stop those kinds and the run names both in its own inventory",
  `skipped=${(offLine.match(/skipped=([^ ]+( [^ ]+)*)/) ?? [])[1] ?? "-"} bridged=${numOf(planeLine, "bridged")} -> ${numOf(offLine, "bridged")} themes=${numOf(planeLine, "themes")} -> ${numOf(offLine, "themes")}`);
 // pi keeps installed packages on BOTH of its planes - `src/packages/discover.mjs` scans `<agentDir>/npm/node_modules`
 // (its own word "user") and `<cwd>/.pi/npm/node_modules` (its own word "project") - and the SAME name can be
 // installed on both, which is what a run in a workspace that installed the package locally sees: a bare count of
 // 6 for 5 names looked like a miscount. The fixture below makes that case without depending on this machine:
 // a hermetic agent dir via pi's `PI_CODING_AGENT_DIR` plus the same `dup-pkg` under the fixture cwd's project
 // plane, so this run's package set is exactly the two installs it made.
 const agentDir = mkdtempSync(join(tmpdir(), "dh-agent-"));
 const twoPlaneCwd = mkdtempSync(join(tmpdir(), "dh-2plane-"));
 for (const dir of [join(agentDir, "npm", "node_modules", "dup-pkg"), join(twoPlaneCwd, ".pi", "npm", "node_modules", "dup-pkg")]) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "dup-pkg", version: "0.0.1", main: "index.js" }) + "\n");
  writeFileSync(join(dir, "index.js"), "module.exports = {};\n");
 }
 const twoPlaneRun = await runScript(CLI, ["--store", join(twoPlaneCwd, "h.sqlite"), "--cwd", twoPlaneCwd, "--faux", fauxReply, "-p", "two plane check"],
  { env: { PI_CODING_AGENT_DIR: agentDir } });
 const twoPlaneLine = twoPlaneRun.stderr.split("\n").find((l) => l.startsWith("plane:")) ?? "";
 const packageRows = (line) => ((line.match(/packages=\d+ \(([^)]*)\)/) ?? [])[1] ?? "").split(",").filter(Boolean);
 const namesPlane = (row) => /@(user|project|extra)$/.test(row);
 record(twoPlaneRun.exit === 0 && numOf(twoPlaneLine, "packages") === 2 &&
  packageRows(twoPlaneLine).includes("dup-pkg@user") && packageRows(twoPlaneLine).includes("dup-pkg@project"),
  "the same package installed on both of pi's package planes shows as the two rows it is (dup-pkg@user, dup-pkg@project), not a count of 2 over two indistinguishable names",
  `plane=${twoPlaneLine.slice(0, 190)}`);
 record(packageRows(twoPlaneLine).length === numOf(twoPlaneLine, "packages") &&
  packageRows(twoPlaneLine).every(namesPlane) && packageRows(planeLine).every(namesPlane),
  "every packages= row a run prints names the pi discovery plane that row was read from, so a doubled name reads as two installs",
  `fixture=${packageRows(twoPlaneLine).join(",")} this machine=${packageRows(planeLine).join(",")}`);
 rmSync(agentDir, { recursive: true, force: true });
 rmSync(twoPlaneCwd, { recursive: true, force: true });
 // RPC answers pi's get_commands with pi's own `source` vocabulary over the SAME plane, and a command a
 // pi package registers is listed with invocation "unsupported" because pi dispatches it inside pi's CLI.
 const commandsRun = await runScript(CLI, ["--store", store, "--cwd", cwd, "--faux", fauxReply, "--mode", "rpc"],
  { stdin: JSON.stringify({ command: "get_commands" }) + "\n" });
 const commandRows = (commandsRun.stdout.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } })
  .find((r) => r?.type === "response" && r.command === "get_commands")?.data?.commands) ?? [];
 const rowNames = commandRows.map((row) => row?.name);
 record(commandsRun.exit === 0 && rowNames.length > 0 &&
  commandRows.some((row) => row?.source === "prompt") && commandRows.some((row) => row?.source === "skill") &&
  commandRows.some((row) => row?.source === "extension" && row?.invocation === "unsupported"),
  "get_commands lists pi's prompt templates, pi's skills and pi package commands with pi's source vocabulary; a package command is listed as unsupported, not dropped",
  `rows=${rowNames.length} sources=${[...new Set(commandRows.map((row) => row?.source))].join(",")} unsupported=${commandRows.filter((row) => row?.invocation === "unsupported").length}`);
 const machineSettings = piSettings({ cwd });
 const settingsNamesModel = Boolean(machineSettings?.settings?.defaultModel);
 const settingsModelWarning = planeRun.stderr.includes("the settings model is NOT substituted silently");
 record(!settingsNamesModel || settingsModelWarning,
  "pi's settings name a default model, and the run says pi-ai's faux plane answers it instead - silently substituting pi's default would claim an endpoint that never spoke",
  `settings defaultModel=${machineSettings?.settings?.defaultModel ?? "-"} warning=${settingsModelWarning}`);

 for (const n of notes) console.log(n);
 const failed = checks.filter((c) => !c.condition);
 console.log(`cli: ${checks.length - failed.length}/${checks.length} checks passed`);
 process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => {
 console.error(String(err?.message ?? err));
 process.exitCode = 1;
});
