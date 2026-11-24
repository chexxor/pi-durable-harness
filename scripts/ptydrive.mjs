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
// WHEN it types is nameable by the caller: --ready TEXT gates the FIRST keystroke on the child's OWN
// output line (the harness CLI's 'plane:' inventory line, printed after it composed pi's plane and before it
// draws, measured at 1.03-1.56s while firstPaint is only 0.08-0.15s); --frame MARKER gates EVERY keystroke on
// the child FINISHING a repaint (default pi-tui's own end-of-frame marker ESC[?2026l, so the write lands
// between whole frames and every segment ends at a frame boundary); --settle S additionally requires the
// child to have painted nothing for S seconds. With none of those the caller's --after/--gap schedule is used
// exactly as before. --gate-max S bounds the REPAINT gates: a keystroke goes out on the schedule anyway S
// seconds after the PREVIOUS WRITE, and the number of keystrokes that went out that way is reported as
// `forced`, so a caller can tell a gated run from a run whose gate gave up. The FIRST keystroke's --ready gate
// is NOT bounded by --gate-max: it waits for the child's readiness line up to the run's own --timeout, because
// typing before that line is the measured way to LOSE a keystroke (see the ready bullet in the allocator).
// --echo N adds the strongest gate of all: every one of the first N keystrokes must come BACK in the child's
// paint (the draft in pi's dock, or the committed row) within --echo-max S, or the child never took it - the
// keystroke counts as `lost` and is typed once more, the way a person retypes when nothing appeared on screen.
// `lost` and `retyped` are reported in the summary line and in --json, so a run that needed a retype is visible
// rather than smoothed over. Callers pass --echo 1, not --echo 99, MEASURED: with every keystroke receipted,
// two keystrokes that the child HAD taken were judged lost and retyped, duplicating a row - pi's pageUp leaves
// the view scrolled so the prompt typed next is not on the screen, and `/model faux/faux-1` is painted as pi's
// own "Model: faux/faux-1" row, never as the typed text. A receipt only exists for a keystroke the child
// echoes, and the first keystroke of a run is the one the startup race can drop.

import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
// The allocator. argv[1] is JSON { argv, feeds: [hex...], timeout, after, gap }; stdout is JSON
// { exit, sent, forced, readyAt, segments: [[label, hexBytes]...] }. One segment PER KEYSTROKE, and each one
// is LABELLED WITH THE KEYSTROKE WHOSE PAINT IT HOLDS ("response to keystroke3 ..."); the first is "startup
// paint before the first keystroke". A keystroke's segment holds every WHOLE FRAME the child started after
// that write and before the next one - a frame already in flight when the next keystroke is written belongs to
// the PREVIOUS keystroke, because it shows the state that keystroke produced (see feed() below for the
// measured reason). That is how a reader tells WHICH keystroke produced WHICH paint instead of guessing an
// off-by-one off the write that closed the window. Painted bytes are carried as hex so no control byte
// survives or dies through JSON.
const PY = String.raw`
import json, os, pty, tty, subprocess, select, sys, time, signal, re
opt = json.loads(sys.argv[1]); feeds = [bytes.fromhex(x) for x in opt["feeds"]]
timeout = float(opt["timeout"]); after = float(opt["after"]); gap = float(opt["gap"])
ready = opt["ready"]; settle = float(opt["settle"]); maxwait = float(opt["maxwait"]); frame = opt["frame"]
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
frame_ends = [0]
START = bytes.fromhex(opt["frameStart"]) if opt["frameStart"] else b""
END = bytes.fromhex(opt["frame"]) if opt["frame"] else b""
in_frame = [False]
frame_buf = [b""]
frame_attr = [0]
pbuf = [b""]
pieces = []
def emit(attr, data):
  if not data: return
  if pieces and pieces[-1][0] == attr: pieces[-1][1] += data
  else: pieces.append([attr, data])
# Attribute every byte to the keystroke that was CURRENT when its frame STARTED. pi-tui wraps each repaint
# in pi's OWN synchronized-update pair ESC[?2026h ... ESC[?2026l, so a frame is a whole screen the child
# committed to; a frame already in flight when the next keystroke is written belongs to the PREVIOUS
# keystroke, because it shows the state that keystroke produced. MEASURED reason this matters: on the
# updated host (kernel 7.3.4-300.fc45) a window cut at the write time sometimes held nothing but the
# 10-byte tail of a frame (ESC[?25l ESC[?2026l) whose body had landed in the window before it, so
# demo/keybindings.test.mjs read "pi's ctrl+k painted no row at all" (3 checks failed) and
# demo/renderparity.test.mjs counted 9 frames across 15 keystroke windows. Attributing whole frames fixes
# the bookkeeping without moving any byte: the concatenation of the segments is still the capture.
def feed(chunk):
  pbuf[0] += chunk
  buf = pbuf[0]
  while buf:
    if not in_frame[0]:
      i = buf.find(START) if START else -1
      if i < 0:
        # Hold back the tail that could be the first bytes of a marker split across two reads; a marker
        # that arrives as "...[?202" + "6h..." is still ONE marker, and missing it would strand the whole
        # frame's body outside any frame.
        keep = max(len(START), len(END)) - 1
        cut = max(0, len(buf) - keep)
        emit(sent, buf[:cut]); pbuf[0] = buf[cut:]; return
      emit(sent, buf[:i]); buf = buf[i:]
      in_frame[0] = True; frame_buf[0] = b""; frame_attr[0] = sent
    else:
      j = buf.find(END) if END else -1
      if j < 0:
        keep = len(END) - 1
        cut = max(0, len(buf) - keep)
        frame_buf[0] += buf[:cut]; pbuf[0] = buf[cut:]; return
      frame_buf[0] += buf[:j + len(END)]
      emit(frame_attr[0], frame_buf[0])
      in_frame[0] = False; frame_buf[0] = b""
      buf = buf[j + len(END):]
  pbuf[0] = b""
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
        if END: frame_ends[0] += chunk.count(END)
        feed(chunk)
    except OSError: return False
  return True
def flush_frame():
  if in_frame[0]:
    emit(frame_attr[0], frame_buf[0] + pbuf[0])
  else:
    emit(sent, pbuf[0])
  in_frame[0] = False; frame_buf[0] = b""; pbuf[0] = b""
# WHEN a keystroke is allowed. A HUMAN types a line, reads the answer, then types the next one, so
# the feeds are spaced apart rather than arriving back to back: pi repaints its window BETWEEN
# keystrokes, and back-to-back feeds land both drafts in ONE drain, which leaves nothing to repaint.
# Beyond that spacing, EVERY keystroke waits for the CHILD's own readiness signal, when the caller names
# one (--ready TEXT for the first, --frame MARKER / --settle S for every one; with none of them this helper
# types on the caller's schedule exactly as before):
# - ready TEXT (the FIRST keystroke): the child printed TEXT. For the harness's own CLI that is its 'plane:'
#   inventory line, printed once per run AFTER it composed pi's plane (pi's packages, settings, theme) and
#   BEFORE it draws, which is the first moment the run can take a keystroke. Measured: typing at a
#   fixed 1.5s instead landed while the run was still composing its plane on ~1/3 of pinned runs,
#   and the run's OWN trailer said submitted=0, so the keystroke never became an admitted input.
#   firstPaint is NOT a readiness signal: measured firstPaint=0.08-0.15s while 'plane:' appears at
#   1.03-1.56s. The startup marker string 'pi-durable session' measured readyAt=null in 2/2 runs
#   (pi's theme colours split those bytes), so it is not a signal either.
# - frame MARKER (EVERY keystroke, default ESC[?2026l): the child FINISHED a repaint. pi-tui wraps each
#   repaint in pi's OWN synchronized-update pair ESC[?2026h ... ESC[?2026l, so that marker names the end of
#   a WHOLE frame and typing right after it lands between frames, the way a HUMAN reads the finished screen
#   before typing the next line. MEASURED reason this is the gate that works for this child: an IDLE harness
#   run repaints forever - 178 chunks in 20s, one 29-byte frame every ~81ms, largest quiet gap 0.178s, and
#   1026 frame pairs in one 90s capture - so "painted nothing for S seconds" is unreachable for it, while a
#   schedule-only write lands inside the frame the child is already building. On the updated host (kernel
#   7.3.4-300.fc45) that swallowed keystrokes: demo/keybindings.test.mjs painted 0 bytes in the window after
#   pi's ctrl+k (3 checks failed), demo/renderparity.test.mjs painted 9 frames across 15 keystroke windows
#   and admitted 2 of 7 typed prompts on the tagged run, demo/recall.test.mjs lost its typed bytes on ~1/3
#   of runs. Cutting the window at a frame boundary is also what makes "one whole screen per keystroke"
#   countable instead of an artifact of where the write happened to fall.
# - settle S (optional, every keystroke): the child painted nothing for S seconds - the gate for a child
#   that paints no frame marker at all.
# Bounded fallback for the REPAINT gates: a keystroke is typed on the schedule anyway --gate-max S seconds
# after the PREVIOUS WRITE (not after the run start, so a child that repaints forever cannot hold a later
# keystroke hostage). Every keystroke typed that way is counted in "forced" and reported, so a reader can tell
# "the gate held" from "the gate gave up".
# The FIRST keystroke's --ready gate has NO such fallback: it waits for the readiness line until the run's own
# --timeout expires, and then types NOTHING (sent=0, readyAt=null), which the caller's assertions report as a
# run that never became ready. MEASURED reason: on a loaded host (6 busy loops pinned to the same 2 cores this
# harness pins to) the harness CLI's 'plane:' line landed at 53.9s, so a 23s bound typed keystrokes 1 and 2
# into a run that had not started reading - the child's own store then held 5 of the 7 typed prompts, starting
# at "third prompt gamma", with forced=2 and the first keystroke's segment painted 0 bytes. A bound that only
# trades "slow" for "lost" measures the machine, not the child.
sent = 0
readyAt = None
forced = 0
# THE ECHO GATE (--echo N, --echo-max S). A keystroke is only PROVEN taken when the child paints it back:
# the draft in pi's dock, or the committed row, is the child's own receipt. MEASURED reason the paint
# markers are not enough: in a keystroke-free startup capture every named marker - 'plane:', the first
# ESC[?2026h/ESC[?2026l frame pair, 'pi-durable session', the first box rule - lands in the FIRST frame
# (plane: at 8.847s, all of them at 8.980s idle; 11.385s / 11.604s under load), yet a prompt typed 0.13s
# after that first frame was DROPPED (store=[], no echo anywhere in the capture) while the same prompt
# typed ~1s later was admitted (store=["hello there"]). So the moment the child can take input is
# invisible in its paint; the echo is the only observable that names it.
# How it works: after writing a keystroke whose bytes carry no ESC (a key EVENT has nothing to echo),
# wait up to --echo-max S for the keystroke's printable text to appear in the child's cumulative paint
# (escape bytes stripped for the SEARCH only - the capture stays byte-exact, and pi's theme colours do
# split words across colour codes). No receipt within the bound means the child never took the bytes, so
# the helper types it ONCE more, exactly as a person who sees nothing appear on screen types it again.
# Every such run is counted and reported: "lost" for a keystroke the child did not take, "retyped" for a
# keystroke the helper sent a second time. A double admission is not hidden: the caller's own store count
# and its one-keystroke-one-submission check report it.
ANSI = re.compile(rb"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\x1b[@-Z\\-_]")
echoN = int(opt["echo"]); echoMax = float(opt["echoMax"]); echoCap = int(opt["echoCap"])
lost = [0]; retyped = [0]; pending = [None]; lostKeys = []
vis = [b"", -1]
def visible():
  if vis[1] != len(seen_ref[0]):
    vis[0] = ANSI.sub(b"", seen_ref[0]); vis[1] = len(seen_ref[0])
  return vis[0]
def receipt(feed):
  if b"\x1b" in feed: return b""
  txt = b" ".join(ANSI.sub(b"", feed).split())
  return txt if len(txt) >= 4 else b""
# The PAINT GATE (--paint N:TEXT, --paint-max S). A keystroke's EFFECT is only on the screen when the child
# has painted it, and the next keystroke must not outrun that paint. Each spec says: after keystroke N was
# written, do NOT write keystroke N+1 until TEXT appears in the paint the helper attributes to keystroke N
# (whole frames the child committed AFTER that write - a frame already in flight when the write landed belongs
# to the PREVIOUS keystroke, so this cannot be satisfied by older paint). MEASURED reason this gate exists:
# demo/renderparity.test.mjs failed 28/34 on a loaded host while the harness answered everything - the child
# painted 75 frame pairs instead of 158, and the frames carrying the /goal refusal had STARTED after the NEXT
# keystroke was written, so they were attributed to a later window and the demo read refusalRows=0, draftRows=0,
# row=-1. That is paint attribution, not a lost keystroke, and no echo gate can see it.
# Unlike --echo this gate NEVER retypes: the child already has the keystroke, and typing it again would
# duplicate the row the demo is counting. It waits, up to --paint-max seconds after that write (default 20),
# then says so out loud: every unmet gate is listed in paintMissed and typed on the schedule. The bounded
# --gate-max fallback does NOT bypass a pending paint gate, because typing early is exactly the defect here.
paintGates = {}
for spec in opt["paint"]:
  n, text = spec.split(":", 1)
  paintGates[int(n)] = text.encode("utf8")
paintMax = float(opt["paintMax"])
paintMissed = []; paintHit = [0]; pendingPaint = [None]
def ownPaint(n):
  return ANSI.sub(b"", b"".join([p[1] for p in pieces if p[0] == n]))
run_t0 = last_write = time.time()
t0 = run_t0
cut_ends = frame_ends[0]
while time.time() - t0 < timeout:
  if proc.poll() is not None: break
  if readyAt is None and ready and ready.encode() in seen_ref[0]: readyAt = time.time()
  need = after if sent == 0 else gap
  first = (readyAt is not None) if (ready and sent == 0) else True
  framed = (not END) or frame_ends[0] > cut_ends
  quiet = settle <= 0 or (time.time() - last_paint[0] >= settle)
  ready_now = first and framed and quiet and pending[0] is None and pendingPaint[0] is None
  waiting_ready = bool(ready) and sent == 0 and readyAt is None
  overdue = (not waiting_ready) and pendingPaint[0] is None and (time.time() - last_write >= need + maxwait)
  if pendingPaint[0] is not None:
    nGate, txtGate, deadlineGate = pendingPaint[0]
    if txtGate in ownPaint(nGate):
      paintHit[0] += 1
      pendingPaint[0] = None
    elif time.time() >= deadlineGate:
      paintMissed.append("%d:%s" % (nGate, txtGate.decode("utf8", "replace")))
      pendingPaint[0] = None
  if pending[0] is not None:
    txt, deadline, tries = pending[0]
    if txt in visible():
      pending[0] = None
    elif time.time() >= deadline:
      lost[0] += 1; lostKeys.append(txt.decode("utf8", "replace"))
      if tries and retyped[0] < echoCap:
        retyped[0] += 1
        os.write(master, feeds[sent - 1])
        pending[0] = [txt, time.time() + echoMax, 0]
      else:
        pending[0] = None
  if sent < len(feeds) and time.time() - t0 >= need and (ready_now or overdue):
    if not ready_now: forced += 1
    os.write(master, feeds[sent]); sent += 1
    last_write = time.time()
    cut_ends = frame_ends[0]
    t0 = time.time()
    if sent <= echoN:
      txt = receipt(feeds[sent - 1])
      if txt: pending[0] = [txt, time.time() + echoMax, 1]
    if sent in paintGates:
      pendingPaint[0] = [sent, paintGates[sent], time.time() + paintMax]
  else:
    drain(gap if sent >= len(feeds) else 0.05)
if proc.poll() is None:
  proc.send_signal(signal.SIGTERM)
  drain(6)
drain(3)
flush_frame()
segments = []
for k in range(0, sent + 1):
  label = "startup paint before the first keystroke" if k == 0 else "response to keystroke%d %r" % (k, feeds[k - 1])
  body = b"".join([p[1] for p in pieces if p[0] == k])
  segments.append([label, body])
try:
  proc.wait(timeout=10)
except Exception: pass
sys.stdout.write(json.dumps({"exit": proc.returncode, "sent": sent, "forced": forced, "lost": lost[0], "lostKeys": lostKeys, "retyped": retyped[0], "paintGates": len(paintGates), "paintHit": paintHit[0], "paintMissed": paintMissed, "readyAt": (round(readyAt - run_t0, 3) if readyAt is not None else None), "segments": [[l, b.hex()] for l, b in segments]}))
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
const opts = { timeout: 25, after: 1.5, gap: 0.6, capture: null, quiet: false, json: false, winsize: null, ready: "", settle: 0, maxwait: 8, frame: "1b5b3f323032366c", frameStart: "1b5b3f3230323668", echo: 0, echoMax: 5, echoCap: 3, paint: [], paintMax: 20 };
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
 if (t === "--gate-max") { opts.maxwait = Number(argv[++i]); continue; }
 if (t === "--echo") { opts.echo = Number(argv[++i]); continue; }
 if (t === "--echo-max") { opts.echoMax = Number(argv[++i]); continue; }
 if (t === "--echo-cap") { opts.echoCap = Number(argv[++i]); continue; }
 if (t === "--paint") {
  const spec = String(argv[++i]);
  const colon = spec.indexOf(":");
  if (colon < 1 || !/^\d+$/.test(spec.slice(0, colon)) || colon === spec.length - 1) { console.error(`ptydrive: --paint wants N:TEXT (a 1-based keystroke number, then the text the child must paint), got ${spec}`); process.exit(2); }
  opts.paint.push(spec);
  continue;
 }
 if (t === "--paint-max") { opts.paintMax = Number(argv[++i]); continue; }
 if (t === "--frame") { opts.frame = decodeKeystroke(String(argv[++i])); continue; }
 if (t === "--no-frame") { opts.frame = ""; opts.frameStart = ""; continue; }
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
  console.log("  --settle S additionally requires the child to have painted nothing for S seconds.");
  console.log("  --frame MARKER gates every keystroke on that end-of-repaint marker (default ESC[?2026l,");
  console.log("    pi-tui's own synchronized-update end); --no-frame turns the gate off.");
  console.log("  --gate-max S bounds the repaint gates: type on the schedule S seconds after the previous write;");
  console.log("    the first keystroke's --ready gate ignores it and waits to --timeout, then types nothing.");
  console.log("  --echo N proves the first N keystrokes landed: each keystroke's printable text must appear in the");
  console.log("    child's own paint within --echo-max S (default 5), or it counts as lost and is typed once more");
  console.log("    (at most --echo-cap times per run). --json reports lost and retyped.");
  console.log("  --paint N:TEXT holds keystroke N+1 until TEXT appears in the paint attributed to keystroke N");
  console.log("    (whole frames committed after that write), up to --paint-max S (default 20); it never retypes");
  console.log("    and --gate-max does not bypass it. --json reports paintGates, paintHit, paintMissed.");
  process.exit(0);
 }
 console.error(`ptydrive: not a helper flag: ${t}`);
 process.exit(2);
}
if (!child.length) { console.error("ptydrive: no child argv after --"); process.exit(2); }

async function awaitExit(proc) { return await new Promise((done) => proc.once("exit", done)); }

async function run(childArgv) {
 const helper = spawn("python3", ["-c", PY, JSON.stringify({ argv: childArgv, feeds, timeout: opts.timeout, after: opts.after, gap: opts.gap, ready: opts.ready, settle: opts.settle, maxwait: opts.maxwait, frame: opts.frame, frameStart: opts.frameStart, winsize: opts.winsize, echo: opts.echo, echoMax: opts.echoMax, echoCap: opts.echoCap, paint: opts.paint, paintMax: opts.paintMax })], { stdio: ["pipe", "pipe", "pipe"] });
 let out = "";
 let err = "";
 helper.stdout.on("data", (chunk) => { out += chunk.toString(); });
 helper.stderr.on("data", (chunk) => { err += chunk.toString(); });
 await awaitExit(helper);
 if (helper.exitCode !== 0) return { exit: null, segments: [], error: `pty allocator exited ${helper.exitCode}: ${err.slice(0, 300)}` };
 try {
  const parsed = JSON.parse(out);
  const segments = (parsed.segments ?? []).map(([label, hex]) => ({ label, bytes: Buffer.from(String(hex), "hex") }));
  return { exit: parsed.exit, segments, sent: parsed.sent, forced: parsed.forced, lost: parsed.lost, lostKeys: parsed.lostKeys, retyped: parsed.retyped, paintGates: parsed.paintGates, paintHit: parsed.paintHit, paintMissed: parsed.paintMissed, readyAt: parsed.readyAt, error: null };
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
 if (opts.json) console.log(JSON.stringify({ exit: result.exit, sent: result.sent, forced: result.forced, lost: result.lost, lostKeys: result.lostKeys, retyped: result.retyped, paintGates: result.paintGates, paintHit: result.paintHit, paintMissed: result.paintMissed, bytes: total, readyAt: result.readyAt, segments: result.segments.map((s) => s.label) }));
 console.log(`ptydrive: child exit=${result.exit ?? "unknown"} keystrokes written=${result.sent ?? "?"} lost=${result.lost ?? "unchecked"}${result.lostKeys?.length ? `(${result.lostKeys.join(",")})` : ""} retyped=${result.retyped ?? "unchecked"} paint gates=${result.paintHit ?? 0}/${result.paintGates ?? 0}${result.paintMissed?.length ? ` missed=${result.paintMissed.join(",")}` : ""} painted bytes=${total} capture=${opts.capture ?? "not written"}`);
 return result.exit === 0 ? 0 : 0; // the child's verdict is what a caller greps for; the helper's own failure exits 2 above
}

process.exit(await main());
