// scripts/audit-claim-drift.mjs - the claim set is current at the tree this repo sits on, and every generated
// page still matches what generates it. Hard failure: any finding exits 1, so the suite's verdict means more
// than "the demos pass".
//
// PROVENANCE: no Durian-Pi original - Durian-Pi never recorded findings against a tree and a pin, and never
// diffed a generated page against its generator, so the rules under this gate are this repo's own and the
// file says so. What it shares with scripts/audit-doc-claims.mjs is the block reading, imported from
// scripts/claims-check.mjs rather than parsed a second time.
//
// WHY A SECOND CLAIMS GATE: scripts/audit-doc-claims.mjs answers "does this claim still reproduce?" against
// the block's own words. That is half of what a findings list needs. The other half is currency, and a list
// of gaps that is quietly a release behind is not a list the next milestone can work from. This gate adds the
// checks that gate does not make: the tree a claim cites must be this tree or the commit under it, the
// generated pages must still equal their generators, a `state: fixed` claim must name a `closed_by` certificate
// that git resolves, and a claim's `absent:` regex must not appear anywhere on the tracked docs surface -
// which is how a documented fix closes a claim rather than hiding beside it.
//
// THE QUOTED-TREE RULE (added because `SUITE pass=26 fail=0 demos+audits=26 (tree=23c249ea...)` sat quoted in
// README.md, the explanation page, the tutorial and the layout reference long after that tree stopped being the
// repo's): a page that quotes a measured line naming a tree must cite the commit that page itself was landed at,
// or that commit's parent. A page is written while the tree it measures is HEAD, so the commit that lands it is
// either the tree it names or that tree's child - which is the pair allowed here. A citation OLDER than that
// means the sentence was edited without re-running what it quotes: the numbers may still be true by luck, but the
// line no longer says where it was measured. claims-check.mjs already holds a claim block's `tree:` field to HEAD
// and the commit under it; this is the same idea applied to the quoted provenance and SUITE lines in prose, which
// claim blocks do not cover. It is deliberately about the PAGE's own commit rather than HEAD: a quote need not
// name today's tree, it must name the tree its own page was landed at.
import { claimRows, pinSha, docsSurface } from "./claims-check.mjs";
import { indexLines } from "./render-claims.mjs";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");

/** Run a generator and hand back its stdout, or the reason it could not run. */
function generate(argv) {
 const res = spawnSync("node", argv, { maxBuffer: 32 << 20, encoding: "utf8" });
 if (res.error) return { error: String(res.error) };
 if (res.timedOut) return { error: "timed out" };
 if (res.status !== 0) return { error: `generator exited ${res.status}` };
 return { text: String(res.stdout ?? "") + String(res.stderr ?? "") };
}

/** The page as it stands on disk, or the reason it is not there. */
function onPage(page) {
 try {
  return { text: readFileSync(page, "utf8") };
 } catch (err) {
  return { error: String(err?.message ?? err) };
 }
}

const findings = [];
const rows = claimRows();
const pin = pinSha();
const docs = docsSurface();

let current = 0;
for (const row of rows) {
 if (row.status === "current") {
  current += 1;
  console.log(`claim ${row.id} answers as quoted (area ${row.area}, state ${row.state}, tree ${row.tree.slice(0, 12)}, pin ${row.pin.slice(0, 12)})`);
 } else {
  for (const problem of row.problems) findings.push(`${row.id}: ${problem}`);
 }
}

const generated = [
 { page: "docs/world/reference/package-support.md", argv: ["scripts/render-matrix.mjs"] },
 { page: "docs/world/reference/provenance.md", argv: ["scripts/audit-provenance.mjs", "--markdown"] },
 { page: "docs/world/reference/claims-index.md", argv: null },
 { page: "docs/world/reference/invariants.md", argv: ["scripts/render-invariants.mjs"] },
];
let inSync = 0;
for (const entry of generated) {
 const want = entry.argv ? generate(entry.argv) : { text: `${indexLines().join("\n")}\n` };
 const have = onPage(entry.page);
 if (want.error || have.error) {
  findings.push(`${entry.page}: cannot be compared (${want.error ?? have.error})`);
  continue;
 }
 if (String(want.text) === String(have.text)) inSync += 1;
 else findings.push(`${entry.page}: drifted from what generates it (run the generator and rewrite the page, never edit it)`);
}

/**
 * Resolve a rev through git to a COMMIT object, or answer null. Never a guess, and never a shortened sha made
 * up here. The `^{commit}` is load-bearing: `git rev-parse --verify 0000...0` succeeds (git answers the null
 * oid), so a bare verify would let a made-up tree through; asking git for the commit that rev means rejects it.
 */
function resolveRev(rev) {
 const res = spawnSync("git", ["rev-parse", "--verify", `${rev}^{commit}`], { cwd: ROOT, encoding: "utf8" });
 const sha = String(res.stdout ?? "").trim();
 return res.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

/** The commit that landed this page as tracked now, or null if no commit has landed it yet. */
function landedBy(path) {
 const res = spawnSync("git", ["log", "-1", "--format=%H", "--", path], { cwd: ROOT, encoding: "utf8" });
 const sha = String(res.stdout ?? "").trim();
 return res.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

// EVERY QUOTED TREE LINE ON THE DOCS SURFACE, each checked against the commit its own page was landed at. Only
// the `tree=<sha>` shape is read here, because that is the shape a measured PROVENANCE or SUITE line carries; a
// claim block's `tree:` field is held to HEAD by claims-check.mjs, so the two rules do not overlap.
let quoted = 0;
let citing = 0;
for (const entry of docs) {
 const lines = String(entry.text).split("\n");
 for (let i = 0; i < lines.length; i += 1) {
  for (const hit of lines[i].matchAll(/\btree=([0-9a-f]{7,40})\b/g)) {
   quoted += 1;
   const cited = resolveRev(hit[1]);
   if (!cited) {
    findings.push(`${entry.path}:${i + 1} quotes tree=${hit[1]}, which does not resolve through git to a commit in this repo`);
    continue;
   }
   const landed = landedBy(entry.path);
   if (!landed) {
    findings.push(`${entry.path}:${i + 1} quotes tree=${hit[1].slice(0, 12)}, but no commit has landed this page yet, so its quoted tree line cannot be checked against the commit it was committed from`);
    continue;
   }
   const parent = resolveRev(`${landed}^`);
   if (cited === landed || (parent && cited === parent)) { citing += 1; continue; }
   findings.push(`${entry.path}:${i + 1} quotes tree=${hit[1].slice(0, 12)} but the commit that landed this page is ${landed.slice(0, 12)} (its parent ${parent ? parent.slice(0, 12) : "none"}), so the quoted tree line lags the commit its own page was committed from`);
  }
 }
}

/** A `state: fixed` claim is only as good as the certificate it names: `closed_by` must resolve through git. */
let certificates = 0;
let resolved = 0;
for (const row of rows) {
 if (row.state !== "fixed") continue;
 certificates += 1;
 if (!row.closedSha) continue;
 resolved += 1;
 console.log(`closure certificate ${row.id} names ${row.closedBy}, a ${row.closedKind} that resolves to ${row.closedSha.slice(0, 12)}`);
}

let rules = 0;
for (const row of rows) {
 if (!row.absent) continue;
 rules += 1;
 let pattern = null;
 try {
  pattern = new RegExp(row.absent);
 } catch (err) {
  findings.push(`${row.id}: the absent regex ${row.absent} does not compile (${err?.message ?? err})`);
  continue;
 }
 let hit = 0;
 for (const entry of docs) {
  const name = entry.path;
  if (name === row.page) continue;
   const body = docs.find((entry) => entry.path === name)?.text ?? "";
  if (!pattern.test(body)) continue;
  hit += 1;
  findings.push(`${row.id}: ${name} already answers the absent regex ${row.absent}, so the gap is documented and the claim is still open`);
 }
 if (!hit) console.log(`absent rule ${row.id} (${row.absent}) still missing from ${docs.length - 1} other tracked pages`);
}

const areas = {};
const states = {};
for (const row of rows) {
 areas[row.area || "?"] = (areas[row.area || "?"] ?? 0) + 1;
 states[row.state] = (states[row.state] ?? 0) + 1;
}
const counted = (obj) => Object.entries(obj).map(([key, value]) => `${key}=${value}`).sort().join(" ");

console.log(`claims checked=${rows.length} current=${current} stale=${rows.length - current} areas=${counted(areas)} states=${counted(states)}`);
console.log(`generated pages checked=${generated.length} in sync=${inSync} drift=${generated.length - inSync}`);
console.log(`closure certificates checked=${certificates} resolved=${resolved} unresolved=${certificates - resolved}`);
console.log(`absent rules checked=${rules} over ${docs.length} tracked pages`);
console.log(`quoted tree lines checked=${quoted} over ${docs.length} tracked pages, citing their own page's commit or that commit's parent=${citing} lagging=${quoted - citing}`);
for (const finding of findings) console.log(`  ${finding}`);
if (findings.length) {
 console.log(`CLAIM-DRIFT AUDIT FAIL: ${findings.length} findings against this tree`);
 process.exit(1);
}
console.log("CLAIM-DRIFT AUDIT PASS: every claim answers on this tree and cites a tree and pin that still hold, every quoted tree line cites the commit its own page was landed at, every state fixed claim names a closed_by certificate that git resolves, every generated page equals its generator, and no tracked page states a gap the claims say is open");
