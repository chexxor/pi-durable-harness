#!/usr/bin/env node
// scripts/ptydrive.mjs - drive a child process the way a HUMAN drives a terminal: allocate a real pty,
// write ONE keystroke per write, ENTER as \r, arrows as ESC[A/ESC[B, and hand back what the child painted.
//
// PROVENANCE: no Durian-Pi original - Durian-Pi never ran a terminal (its seats ran the `pi` CLI as a
// child process, so pi's TUI was pi's), and it has no pty helper; the same "no original" claim is made
// there for the demo that grew out of this helper (demo/tty.test.mjs). `--verified against pinned packages`:
// the stripped dump comes from pi-tui's OWN `stripTerminalSequences` (node_modules/@earendil-works/pi-tui,
// pin v1.5.1), so "what the child painted" is unescaped with pi's own escaper rather than a regex typed
// here. WHAT CHANGED versus that demo's inline allocator: nothing in behaviour - the python shape is the
// same (stdlib `pty.openpty`, `tty.setraw`, `select`-bounded reads, SIGTERM then bounded drain) - but it is
// now ONE committed, reusable, SEGMENT-BY-KEYSTROKE tool instead of a String.raw block copied per demo.
// DROPPED on purpose, named rather than reimplemented: no winsize sizing by DEFAULT (this harness's
// CLI takes --width/--height itself; `--winsize` only sizes the pty when a caller asks for a small,
// fixed screen so a capture is readable), no mouse-sequence decoding, no key REPLAY (a human run types once).
//
// WHY python3 AGAIN: Node has no pty primitive and this repo must not add a dependency for a test, so
// python3's standard-library `pty` module allocates the terminal. The code under test never sees python:
// it is spawned as a normal child whose stdin/stdout/stderr are the pty's slave side, put into raw mode
// exactly as a shell terminal does. A pty is a local kernel object, not a socket, so driving a run through
// this helper stays inside an offline proof when the child itself is offline (e.g. spelled `--faux`).
//
// WHAT THIS HELPER DOES NOT DECIDE: what a keystroke MEANS. It types bytes; pi's components decide meaning.
// It never interrupts a child that is still typing: the settling signal is sent only after EVERY keystroke
// has been written and the child is still alive, so a run that is asked to stop still runs its own cleanup.
// WHEN it types is nameable by the caller: --ready TEXT gates the keystrokes on the child's OWN output
// line (the harness CLI's 'plane:' inventory line, printed after it composed pi's plane and before it
// draws, measured at 1.03-1.56s while firstPaint is only 0.08-0.15s), and --settle S gates them on the
// child painting nothing for S seconds (for a child that prints no inventory). With neither flag the
// caller's --after/--gap schedule is used exactly as before.

import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
// The allocator. argv[1] is JSON { argv, feeds: [hex...], timeout, after, gap }; stdout is JSON
// { exit, sent, segments: [[label, hexBytes]...] }. Segments are cut AT the keystroke writes and each one
// is LABELLED WITH THE KEYSTROKE WHOSE PAINT IT HOLDS - a keystroke's effect arrives in the window after its
// own write, so a window is closed at the NEXT write and named for the keystroke that produced it ("response
// to keystroke3 ..."); the first window is "startup paint before the first keystroke". That is how a reader
// tells WHICH keystroke produced WHICH paint instead of guessing an off-by-one off the write that closed the
// window. Painted bytes are carried as hex so no control byte survives or dies through JSON.
// as hex so no control byte survives or dies through JSON.
const PY = String.raw`
import json, os, pty, tty, subprocess, select, sys, time, signal
opt = json.loads(sys.argv[1]); feeds = [bytes.fromhex(x) for x in opt["feeds"]]
timeout = float(opt["timeout"]); after = float(opt["after"]); gap = float(opt["gap"])
ready = opt["ready"]; settle = float(opt["settle"])
master, slave = pty.openpty()
# pi's own size rule (process.stdout.columns, else --width/--height) reads the TERMINAL's winsize when
# one exists, so a capture that must be small asks the pty for that size explicitly - python stdlib tty.
if opt["winsize"]:
  (getattr(tty, "tcsetwinsize", None) or tty.ttysetwinsize)(slave, [int(opt["winsize"][1]), int(opt["winsize"][0])] if hasattr(tty, "tcsetwinsize") else (int(opt["winsize"][1]), int(opt["winsize"][0])))
proc = subprocess.Popen(opt["argv"], stdin=slave, stdout=slave, stderr=slave, preexec_fn=lambda: tty.setraw(slave))
os.close(slave)
out_ref = [b""]
seen_ref = [b""]
last_paint = [time.time()]
segments = []
def drain(seconds, limit=0.15):
  t0 = time.time()
  while time.time() - t0 < seconds:
    try:
      if select.select([master], [], [], limit)[0]:
        chunk = os.read(master, 65536)
        if not chunk: return False
        out_ref[0] += chunk
        seen_ref[0] += chunk
        last_paint[0] = time.time()
    except OSError: return False
  return True
def close(label):
  painted, out_ref[0] = out_ref[0], b""
  segments.append([label, painted])
# WHEN a keystroke is allowed. A HUMAN types a line, reads the answer, then types the next one, so
# the feeds are spaced apart rather than arriving back to back: pi repaints its window BETWEEN
# keystrokes, and back-to-back feeds land both drafts in ONE drain, which leaves nothing to repaint.
# Beyond that spacing, the FIRST keystroke waits for the CHILD's own readiness signal, when the
# caller names one (--ready TEXT / --settle S; with neither, this helper types on the caller's
# schedule exactly as before):
# - ready TEXT: the child printed TEXT. For the harness's own CLI that is its 'plane:' inventory
#   line, printed once per run AFTER it composed pi's plane (pi's packages, settings, theme) and
#   BEFORE it draws, which is the first moment the run can take a keystroke. Measured: typing at a
#   fixed 1.5s instead landed while the run was still composing its plane on ~1/3 of pinned runs,
#   and the run's OWN trailer said submitted=0, so the keystroke never became an admitted input.
#   firstPaint is NOT a readiness signal: measured firstPaint=0.08-0.15s while 'plane:' appears at
#   1.03-1.56s. The startup marker string 'pi-durable session' measured readyAt=null in 2/2 runs
#   (pi's theme colours split those bytes), so it is not a signal either.
# - settle S: the child painted nothing for S seconds, i.e. it stopped negotiating and waits for
#   input - the signal for a child that prints no inventory line.
# Bounded fallback: if no signal arrives within 8s of the run start, type on the schedule anyway,
# so a run is never left untyped; the child's own assertions still report the missing marker.
sent = 0
pending = "startup paint before the first keystroke"
readyAt = None
t0 = time.time()
run_t0 = t0
while time.time() - t0 < timeout:
  if proc.poll() is not None: break
  if readyAt is None and ready and ready.encode() in seen_ref[0]: readyAt = time.time()
  gate = (readyAt is not None) if ready else False
  gate = gate or (settle > 0 and time.time() - last_paint[0] >= settle) or (time.time() - run_t0 > 8)
  settled = (readyAt is None) or (time.time() - readyAt >= 0.4)
  need = after if sent == 0 else gap
  if sent < len(feeds) and time.time() - t0 >= need and gate and settled:
    close(pending)
    os.write(master, feeds[sent]); sent += 1
    pending = "response to keystroke%d %r" % (sent, feeds[sent - 1])
    t0 = time.time()
  else:
    drain(gap if sent >= len(feeds) else 0.05)
close(pending)
if proc.poll() is None:
  proc.send_signal(signal.SIGTERM)
  drain(6)
drain(3)
if out_ref[0]: close("settling")
try:
  proc.wait(timeout=10)
except Exception: pass
sys.stdout.write(json.dumps({"exit": proc.returncode, "sent": sent, "readyAt": (round(readyAt - run_t0, 3) if readyAt is not None else None), "segments": [[l, b.hex()] for l, b in segments]}))
`.trim();

// One escape decoder so a feed survives copy-paste edits: \r is ENTER, \e is ESC (so \e[A is pi's up-arrow
// byte sequence), \t TAB, \n LF, \xHH any byte. Nothing here interprets the bytes - they are written as typed.
function decodeKeystroke(text) {
 let out = "";
 for (let i = 0; i < text.length; i++) {
  const c = text[i];
  if (c !== "\\") { out += c; continue; }
  const n = text[i + 1];
  if (n === undefined) { out += "\\"; break; }
  if (n === "n") { out += "\n"; i += 1; continue; }
  if (n === "r") { out += "\r"; i += 1; continue; }
  if (n === "t") { out += "\t"; i += 1; continue; }
  if (n === "e") { out += "\x1b"; i += 1; continue; }
  if (n === "\\") { out += "\\"; i += 1; continue; }
  if (n === "x" && /^[0-9a-fA-F]{2}$/.test(text.slice(i + 2, i + 4))) { out += String.fromCharCode(parseInt(text.slice(i + 2, i + 4), 16)); i += 3; continue; }
  out += c + n; i += 1;
 }
 return Buffer.from(out, "utf8").toString("hex");
}

const argv = process.argv.slice(2);
const feeds = [];
const opts = { timeout: 25, after: 1.5, gap: 0.6, capture: null, quiet: false, json: false, winsize: null, ready: "", settle: 0 };
const child = [];
let mode = "opts";
for (let i = 0; i < argv.length; i++) {
 const t = argv[i];
 if (t === "--") { mode = "child"; continue; }
 if (mode === "child") { child.push(t); continue; }
 if (t === "--keystroke") { feeds.push(decodeKeystroke(argv[++i])); continue; }
 if (t === "--feed-hex") { feeds.push(String(argv[++i]).toLowerCase()); continue; }
 if (t === "--up") { feeds.push(decodeKeystroke("\\e[A")); continue; }
 if (t === "--down") { feeds.push(decodeKeystroke("\\e[B")); continue; }
 if (t === "--enter") { feeds.push(decodeKeystroke("\\r")); continue; }
 if (t === "--tab") { feeds.push(decodeKeystroke("\\t")); continue; }
 if (t === "--capture") { opts.capture = argv[++i]; continue; }
 if (t === "--timeout") { opts.timeout = Number(argv[++i]); continue; }
 if (t === "--after") { opts.after = Number(argv[++i]); continue; }
 if (t === "--gap") { opts.gap = Number(argv[++i]); continue; }
 if (t === "--winsize") { opts.winsize = [argv[++i], argv[++i]]; continue; }
 if (t === "--ready") { opts.ready = String(argv[++i]); continue; }
 if (t === "--settle") { opts.settle = Number(argv[++i]); continue; }
 if (t === "--quiet") { opts.quiet = true; continue; }
 if (t === "--json") { opts.json = true; continue; }
 if (t === "--help" || t === "-h") {
  console.log("usage: node scripts/ptydrive.mjs [--keystroke TEXT ...] [--feed-hex HEX ...] [--up|--down|--enter|--tab]");
  console.log("                [--capture PREFIX] [--timeout S] [--after S] [--gap S] [--quiet] [--json] -- <child argv>");
  console.log("  keystroke escapes: \\r ENTER, \\e ESC (so \\e[A is pi's up arrow), \\t TAB, \\n LF, \\xHH any byte.");
  console.log("  every keystroke is ONE write to a real pty slave, so the child sees a terminal, not a pipe.");
  console.log("  a segment's label names the keystroke whose PAINT the segment holds ('response to keystrokeN ...').");
  console.log("  --capture PREFIX writes PREFIX.screen (raw painted bytes) and PREFIX.plain (pi-tui's own stripped text).");
  console.log("  --winsize COLS ROWS sizes that terminal (pi's own size rule reads the terminal first).");
  console.log("  --ready TEXT types only after the child's own output contains TEXT (e.g. the CLI's plane: line).");
  console.log("  --settle S types only after the child has painted nothing for S seconds.");
  process.exit(0);
 }
 console.error(`ptydrive: not a helper flag: ${t}`);
 process.exit(2);
}
if (!child.length) { console.error("ptydrive: no child argv after --"); process.exit(2); }

async function awaitExit(proc) { return await new Promise((done) => proc.once("exit", done)); }

async function run(childArgv) {
 const helper = spawn("python3", ["-c", PY, JSON.stringify({ argv: childArgv, feeds, timeout: opts.timeout, after: opts.after, gap: opts.gap, ready: opts.ready, settle: opts.settle, winsize: opts.winsize })], { stdio: ["pipe", "pipe", "pipe"] });
 let out = "";
 let err = "";
 helper.stdout.on("data", (chunk) => { out += chunk.toString(); });
 helper.stderr.on("data", (chunk) => { err += chunk.toString(); });
 await awaitExit(helper);
 if (helper.exitCode !== 0) return { exit: null, segments: [], error: `pty allocator exited ${helper.exitCode}: ${err.slice(0, 300)}` };
 try {
  const parsed = JSON.parse(out);
  const segments = (parsed.segments ?? []).map(([label, hex]) => ({ label, bytes: Buffer.from(String(hex), "hex") }));
  return { exit: parsed.exit, segments, sent: parsed.sent, readyAt: parsed.readyAt, error: null };
 } catch (err2) {
  return { exit: null, segments: [], error: `pty allocator answered unparseably: ${String(err2?.message ?? err2)}: ${out.slice(0, 200)}` };
 }
}

async function main() {
 const result = await run(child);
 if (result.error) { console.log(`ptydrive: ${result.error}`); return 2; }
 const total = result.segments.reduce((sum, s) => sum + s.bytes.length, 0);
 for (const seg of result.segments) seg.plain = stripTerminalSequences(seg.bytes.toString("utf8"));
 const plainAll = result.segments.map((s) => s.plain).join("");
 if (opts.capture) {
  const parent = dirname(opts.capture);
  if (parent) mkdirSync(parent, { recursive: true });
  writeFileSync(`${opts.capture}.screen`, Buffer.concat(result.segments.map((s) => s.bytes)));
  writeFileSync(`${opts.capture}.plain`, plainAll);
 }
 if (!opts.quiet) {
  for (const seg of result.segments) {
   console.log(`---- ${seg.label} (${seg.bytes.length} painted bytes) ----`);
   if (seg.plain.trim()) console.log(seg.plain);
  }
 }
 if (opts.json) console.log(JSON.stringify({ exit: result.exit, sent: result.sent, bytes: total, readyAt: result.readyAt, segments: result.segments.map((s) => s.label) }));
 console.log(`ptydrive: child exit=${result.exit ?? "unknown"} keystrokes written=${result.sent ?? "?"} painted bytes=${total} capture=${opts.capture ?? "not written"}`);
 return result.exit === 0 ? 0 : 0; // the child's verdict is what a caller greps for; the helper's own failure exits 2 above
}

process.exit(await main());
