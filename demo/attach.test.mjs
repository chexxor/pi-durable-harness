// demo/attach.test.mjs - task-10 contract, proved with two real processes in one directory.
// Provenance: written for the multiplexer requirement; rules live in src/ownership.mjs and
// src/attach.mjs, which are extracted from ~/Git/Durian-Pi/src/instance.mjs (identity) and
// ~/Git/Durian-Pi/src/readonlystore.mjs + brokerread.mjs (second-process reads), 2026-11-14.
// Offline: no keys, no network.
import { spawn } from "node:child_process";
import { mkdtempSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOwner } from "../src/ownership.mjs";

const checks = [];
function check(name, ok, detail = "") {
	checks.push({ name, ok: !!ok, detail });
	if (!ok) console.log(`FAIL ${name} :: ${detail}`);
}

function run(script, args) {
	return new Promise((resolve) => {
		const p = spawn(process.execPath, [join(import.meta.dirname, script), ...args], { stdio: ["ignore", "pipe", "pipe"] });
		let out = "";
		let err = "";
		p.stdout.on("data", (d) => (out += d.toString()));
		p.stderr.on("data", (d) => (err += d.toString()));
		p.on("exit", (code) => resolve({ code, out, err }));
	});
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), "dh-attach-"));
const store = join(dir, "session.sqlite");
const base = ["--store", store, "--cwd", dir];

// Phase A: the owner must be ALIVE while other processes try to attach, so spawn it without
// waiting for exit. A single instance running to completion is covered by step 4's successor.
// The owner holds until THIS demo tells it to stop (the marker file below), not for a fixed number
// of milliseconds: MEASURED 2026-11-24, on a loaded host the claim poll plus the refused second
// writer took 12.35s of a 9000ms clock hold, the owner released at 15.43s and the reader started at
// 17.98s, answering "no owner claimed the store". A clock that can run out mid-demo is a defect;
// a stop the demo drives cannot.
const stopMarker = join(dir, "stop-owner.hold");
const owner = spawn(process.execPath, [join(import.meta.dirname, "attach-writer.mjs"), ...base, "--hold-file", stopMarker, "--hold-max", "120"], { stdio: ["ignore", "pipe", "pipe"] });
let ownerOut = "";
owner.stdout.on("data", (d) => (ownerOut += d.toString()));
// Readiness, not a sleep: the owner must have CLAIMED the store AND reported itself holding before
// the demo does anything with that claim. MEASURED 2026-11-24: the lock file appears the moment
// claimWriter runs, which is BEFORE the owner opens its socket or registers its stop handlers, so a
// demo that acts on the lock file alone can attach too early or stop a half-started owner (the
// latter died to SIGTERM's DEFAULT action with code=null and no output). A fixed sleep was measured
// flaky on a slower machine too (absent at 3s, present at 12s), so poll for both, bounded.
const claimDeadline = Date.now() + 60000;
let ownerSeen = readOwner(store);
while ((!ownerSeen.owned || !ownerOut.includes('"owned":true')) && Date.now() < claimDeadline) {
	await wait(250);
	ownerSeen = readOwner(store);
}
check("owner claimed the store", existsSync(join(dir, ".pi-harness")) && ownerSeen.owned, JSON.stringify(ownerSeen));
const ownerJson = () => ownerOut.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
check("the owner reported itself holding, with its socket", ownerJson().some((j) => j.owned && j.pid === owner.pid && typeof j.socket === "string"), ownerOut.slice(0, 240));

const ownerState = readOwner(store);
check("reader sees a live owner", ownerState.owned && ownerState.lock.pid === owner.pid, JSON.stringify(ownerState));

// 2. a second WRITER must be refused LOUDLY, naming the holder.
const secondWriter = await run("attach-writer.mjs", [...base, "--hold", "0"]);
check("second writer refused", secondWriter.code === 1, `code=${secondWriter.code} err=${secondWriter.err.slice(0, 200)}`);
check("refusal names the holder pid", secondWriter.err.includes(`pid ${owner.pid}`), secondWriter.err.slice(0, 200));
check("refusal names the store and the holder's start time", secondWriter.err.includes(ownerState.lock.storePath) && secondWriter.err.includes("since"), secondWriter.err.slice(0, 200));

// 3. an attached reader reads the owner's committed transcript without opening a mutation line.
const reader = await run("attach-reader.mjs", [...base, "--prompt", "queued input from the attached client"]);
check("reader attached and exited 0", reader.code === 0, `code=${reader.code} err=${reader.err.slice(0, 300)}`);
const readerJson = reader.out.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
check("reader reports attached-as-reader", readerJson.some((j) => j.attached && j.as === "reader"), JSON.stringify(readerJson));
check("reader could read committed entries", readerJson.some((j) => j.readableEntries > 0), JSON.stringify(readerJson));
check("queued input landed exactly once", readerJson.some((j) => j.requestId && j.sameSubmission === true && j.userEntriesWithText === 1), JSON.stringify(readerJson));

// 4. clean exit releases the store: the next invocation may become the writer. The stop is the
// marker THIS demo drives, so the holder ends on a signal, never on a clock it outlived.
writeFileSync(stopMarker, "stop holding\n");
const ownerEnded = await Promise.race([
	new Promise((resolve) => owner.on("exit", (code) => resolve({ code }))),
	wait(60000).then(() => ({ timedOut: "the holder never exited after the marker appeared" })),
]);
check(
	"the holder stopped on the demo's marker, not a clock",
	!ownerEnded.timedOut && ownerOut.includes('"by":"marker"') && !ownerOut.includes("holdExpired"),
	JSON.stringify(ownerEnded) + " out=" + ownerOut.slice(-240),
);
// Readiness, not a sleep: poll until the lock reads free (bounded), then keep the SAME check.
const releaseDeadline = Date.now() + 30000;
let afterRelease = readOwner(store);
while (afterRelease.owned && Date.now() < releaseDeadline) {
	await wait(250);
	afterRelease = readOwner(store);
}
check("clean exit releases the lock", !afterRelease.owned, JSON.stringify(afterRelease));

// 4b. the OTHER stop path, so the demo does not quietly lose it: an owner that is stopped with a
// signal (what a person does when they read "stop that process" in the refusal) must release too.
const signalled = spawn(process.execPath, [join(import.meta.dirname, "attach-writer.mjs"), ...base, "--hold-file", join(dir, "no-marker.hold"), "--hold-max", "120"], { stdio: ["ignore", "pipe", "pipe"] });
let signalledOut = "";
signalled.stdout.on("data", (d) => (signalledOut += d.toString()));
const sigClaimDeadline = Date.now() + 60000;
let sigState = readOwner(store);
// Same rule as phase A: stop it only once it is fully up, or the demo is testing SIGTERM's default
// behaviour instead of this program's release-on-signal rule.
while ((!sigState.owned || !signalledOut.includes('"owned":true')) && Date.now() < sigClaimDeadline) {
	await wait(250);
	sigState = readOwner(store);
}
check("a second owner claims after the first released", sigState.owned && sigState.lock.pid === signalled.pid, JSON.stringify(sigState));
signalled.kill("SIGTERM");
const signalledEnded = await Promise.race([
	new Promise((resolve) => signalled.on("exit", (code) => resolve({ code }))),
	wait(60000).then(() => ({ timedOut: "the SIGTERM'd holder never exited" })),
]);
check(
	"a SIGTERM'd owner releases the store itself",
	!signalledEnded.timedOut && signalledEnded.code === 0 && signalledOut.includes('"released":true') && !readOwner(store).owned,
	JSON.stringify(signalledEnded) + " out=" + signalledOut.slice(-240),
);

const successor = await run("attach-reader.mjs", [...base, "--become-writer"]);
check("a new writer can claim after release", successor.code === 0, `code=${successor.code} err=${successor.err.slice(0, 300)}`);

// 5. a KILLED owner leaves a stale lock, which must read as free, not as owned.
const killable = spawn(process.execPath, [join(import.meta.dirname, "attach-writer.mjs"), ...base, "--hold-file", join(dir, "killed-before-marker.hold"), "--hold-max", "120"], { stdio: ["ignore", "pipe", "pipe"] });
const killableDeadline = Date.now() + 60000;
let killableState = readOwner(store);
while (!killableState.owned && Date.now() < killableDeadline) {
	await wait(250);
	killableState = readOwner(store);
}
check("killable owner is holding", killableState.owned, JSON.stringify(killableState));killable.kill("SIGKILL");
const staleDeadline = Date.now() + 60000;
let after = readOwner(store);
while (!(after.stale && !after.owned) && Date.now() < staleDeadline) {
	await wait(250);
	after = readOwner(store);
}
check("killed owner leaves a stale (free) lock", !after.owned && after.stale, JSON.stringify(after));
const reclaim = await run("attach-writer.mjs", [...base, "--hold", "0"]);
check("store is reclaimable after SIGKILL", reclaim.code === 0, `code=${reclaim.code} err=${reclaim.err.slice(0, 200)}`);

console.log(`attach: ${checks.filter((c) => c.ok).length}/${checks.length} checks passed`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);
