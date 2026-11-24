// demo/attach-writer.mjs - the owning instance used by demo/attach.test.mjs.
// Provenance: writer/reader pair written for task-10; the ownership rule is in src/ownership.mjs
// (extracted from ~/Git/Durian-Pi/src/instance.mjs) and the transport in src/attach.mjs.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openHarness, prompt, scriptTurn } from "../src/core.mjs";
import { claimWriter, releaseWriter, touchOwner } from "../src/ownership.mjs";
import { serveOwner } from "../src/attach.mjs";
// The owner settles what an attached reader queued, so the store is left with an answer and not
// a parked run when the next process reopens it (src/cli-intent.mjs' settleInvocation, the ONE
// settle path every surface shares).
import { settleInvocation } from "../src/cli-intent.mjs";

function arg(name, fallback = null) {
	const i = process.argv.indexOf(`--${name}`);
	return i >= 0 ? process.argv[i + 1] : fallback;
}

const store = arg("store");
const cwd = arg("cwd");
// Two hold modes, and the difference is measured (2026-11-24), not stylistic. A fixed clock hold
// expires while the caller is still busy: on a loaded host the claim poll plus the refused second
// writer consumed 12.35s of a 9000ms hold, so the owner settled, released and exited BEFORE the
// attached reader started, and the reader answered "no owner claimed the store" (no lock on disk).
//   --hold-file PATH  hold until PATH appears, until a stop signal, or until the --hold-max ceiling;
//                     the marker is the signal the caller drives, the ceiling is a runaway guard.
//   --hold N          hold N milliseconds (0 = do not hold). Only for a caller that WAITS for this
//                     process to exit and never races it, because a clock cannot be a readiness rule.
// Whichever mode is used, this process reports WHY the holding stopped (see holdEnded/holdExpired).
const holdMs = arg("hold") === null ? null : Number(arg("hold"));
const holdFile = arg("hold-file");
const holdCeilingSec = Number(arg("hold-max", "120"));

if (!store || !cwd) {
	console.error("attach-writer needs --store and --cwd");
	process.exit(2);
}

let claim;
try {
	// Claim FIRST: the store is opened only by the process that owns it, so a second invocation
	// never touches the mutation line.
	claim = claimWriter(store);
} catch (err) {
	console.error(String(err?.message ?? err));
	process.exit(1);
}

const parts = await openHarness({ cwd, storePath: store });
const server = serveOwner(parts, claim.lock.socket);

scriptTurn(parts.faux, [
	{ tool: "bash", args: { command: "echo owner-turn" } },
	"the owner ran a turn",
]);
await prompt(parts.conversation, "hello from the owner", parts.context);

console.log(JSON.stringify({ owned: true, pid: process.pid, socket: claim.lock.socket, conversation: parts.conversation.id }));

// Release on signal so the demo can prove the store becomes free after a clean exit.
for (const signal of ["SIGINT", "SIGTERM"]) {
	process.on(signal, () => {
		server.close();
		releaseWriter(store);
		console.log(JSON.stringify({ released: true, pid: process.pid }));
		process.exit(0);
	});
}

const heartbeat = setInterval(() => touchOwner(store), 1000);
let holdEndedBy = null;
if (holdFile !== null) {
	const began = Date.now();
	while (holdEndedBy === null) {
		if (existsSync(holdFile)) holdEndedBy = "marker";
		else if (Date.now() - began >= holdCeilingSec * 1000) holdEndedBy = "ceiling";
		else await new Promise((r) => setTimeout(r, 100));
	}
} else {
	await new Promise((r) => setTimeout(r, holdMs ?? 5000));
}
clearInterval(heartbeat);
// Say WHY the holding stopped. "Stopped on the caller's marker" and "stopped because a clock ran out
// while the caller was still working" look identical from the outside, and the second one is a defect:
// silence here is what made the fixed hold invisible until it broke a demo.
if (holdEndedBy === "ceiling") console.log(JSON.stringify({ holdExpired: true, ceilingSeconds: holdCeilingSec, marker: holdFile }));
else if (holdEndedBy !== null) console.log(JSON.stringify({ holdEnded: { by: holdEndedBy, marker: holdFile } }));
// Attached prompts are this process's work: it waits for pi-durable's answer before it closes, so
// an attached reader that queued an input and left still finds the run it started settled.
const settled = await settleInvocation(parts);
console.log(JSON.stringify({ settled: { settlements: settled.settlements?.length ?? 0, runs: settled.runs?.length ?? 0 } }));
server.close();
releaseWriter(store);
console.log(JSON.stringify({ released: true, pid: process.pid }));
await parts.harness.close(parts.context);
