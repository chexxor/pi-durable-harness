// src/tui/piscreen.mjs - pi's OWN chat viewport, fed entirely by pi-durable's committed state.
//
// PROVENANCE: no Durian-Pi original - Durian-Pi's TUI (~/Git/Durian-Pi/src/tui/client.mjs) drew its
// own rows and never used pi's components, so there is nothing there to extract. What this file
// follows is the pinned package's own interactive layer, read on THIS machine at pin v1.5.1:
//   node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/chat-viewport.js  (createChatViewport)
//   node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/*.js   (message/tool/footer components)
//   node_modules/@earendil-works/pi-tui/dist/autocomplete.js                              (CombinedAutocompleteProvider, pi's dropdown recipe)
//   node_modules/@earendil-works/pi-tui/dist/components/editor.d.ts                     (EditorOptions, Editor.setAutocompleteProvider/setAutocompleteMaxVisible, Editor.addToHistory)
//   node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js    (the theme slot pi's components read)
// plus pi's own docs (themes.md for a theme JSON's `vars`/`colors`, session-format.md for entry shapes).
//
// pi's `createChatViewport` is NOT root-exported at this pin (dist/index.d.ts re-exports the
// components and theme functions, not the viewport), so piScreen() re-derives pi's composition
// literally, quoting the two components pi builds there (one ScrollView + one dock VStack).
//
// pi's ANIMATED status indicators ARE driven here, but not through the root export: at this pin
// pi-coding-agent's dist/index.d.ts names NEITHER `StatusIndicator` NOR `type LoaderIndicatorOptions`, so
// the classes are taken from pi-coding-agent's OWN built artefact (dist/modes/interactive/components/status-indicator.js)
// through a deep file-URL import - the route this harness already uses for pi's `model-search.js` in
// src/slashplane.mjs and pi's `keybindings.d.ts` here. `piStatusIndicatorSurface()` reads the classes and
// pi's default working message out of that artefact, and `piStatusIndicatorClasses()`/`piWorkingDefaultMessage()`
// read the same artefact again as CLAIM EVIDENCE, so no status wording and no frame table is copied out of
// pi here; `piStatusIndicatorClasses()` THROWS if a pin stops shipping them, which is what the capability
// matrix's row is checked against (measured: that file exports `IdleStatus`, `WorkingStatusIndicator`,
// `RetryStatusIndicator`, `CompactionStatusIndicator`, `BranchSummaryStatusIndicator`, and pi's
// `CustomEditor` carries `setWorkingStatusIndicator()` with pi's `embedWorkingStatus` option).
//
// What pi's interactive layer has that this harness CANNOT drive at this pin, and so does NOT
// pretend to (each is a row in src/packages/matrix.mjs, not a silent drop): pi's `BuiltInHeader`
// logo/onboarding text, pi's `RetryStatusIndicator`/`CountdownTimer`, pi's
// `CompactionStatusIndicator`/`BranchSummaryStatusIndicator` and pi's own `setProgramStatus`, pi's
// theme-selection dialog, pi's `getEditorTheme()` (the harness re-derives the same object from pi's
// exported `theme` proxy and `getSelectListTheme`), pi's ModelSelector/OAuth/Login dialogs, pi's
// `AgentSessionRuntime` behind `InteractiveMode`, and pi's `↳ ... to edit all queued messages`
// dequeue hint (this dock claims pi's app.interrupt/app.exit/app.clear actions only, never pi's
// `app.message.dequeue`).
//
// Pure: it builds pi components from values handed in (pi-durable's TranscriptItem/EntryRecord,
// LiveState, pi-durable's usage plane, pi's ModelRecord). It never opens storage and never mutates
// a conversation, so a headless demo can paint it without a TTY.

import { AssistantMessageComponent, calculateContextTokens, CompactionSummaryMessageComponent, CustomMessageComponent, CustomEditor, FooterComponent, SkillInvocationMessageComponent, Theme, ToolExecutionComponent, UserMessageComponent, getMarkdownTheme, getSelectListTheme, initTheme, keyHint, keyText } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Box, CombinedAutocompleteProvider, Container, KeybindingsManager, ScrollView, Spacer, TUI_KEYBINDINGS, Text, TruncatedText, VStack } from "@earendil-works/pi-tui";
import { AssistantEntry, CompactionEntry, ResetEntry, SystemEntry, ToolResultEntry, UserEntry } from "@earendil-works/pi-durable";

/** The two global slots pi's theme proxy reads (theme/theme.js `THEME_KEY`, `THEME_KEY_OLD`), so
 * pi's components colour themselves from the palette this harness installs. */
const PI_THEME_KEYS = [Symbol.for("@earendil-works/pi-coding-agent:theme"), Symbol.for("@mariozechner/pi-coding-agent:theme")];

/** pi's `theme` proxy (theme/theme.js) is a getter over the same slot, and it is NOT root-exported
 * at this pin, so colours are read off the slot pi's own proxy reads. */
function piColour(token, text) {
 const installed = globalThis[PI_THEME_KEYS[0]];
 return installed?.fg?.(token, text) ?? text;
}

/** pi's theme JSON resolves `vars` before it colours a token (pi's docs/themes.md: a theme file may
 * define `vars` and let `colors` name them). pi's own resolver is internal at this pin, so the
 * substitution over pi's documented fields is spelled here; the VALUES always come from pi's file. */
function resolveThemeColor(value, vars) {
 let current = value;
 const trail = new Set();
 while (typeof current === "string" && current !== "" && !String(current).startsWith("#") && !/^ok[a-z]+\(/i.test(String(current))) {
  if (trail.has(current) || !(current in vars)) return "";
  trail.add(current);
  current = vars[current];
 }
 return current;
}

/** Install pi's discovered theme record (a package-provided theme JSON pi's resource loader found)
 * at pi's own global slots, so pi's components - not just the harness's rows - use pi's palette.
 * pi's `initTheme(name)` alone cannot reach a package theme at this pin (its `loadTheme` resolves
 * builtin/registered/dir themes, and registering package themes needs pi's unexported
 * `setRegisteredThemes`), which is why pi's own `Theme` class is built from pi's record instead. */
export function installPiTheme(record) {
 if (!record?.sourcePath) return null;
 const json = JSON.parse(readFileSync(record.sourcePath, "utf8"));
 const vars = json?.vars ?? {};
 const colors = Object.fromEntries(Object.entries(json?.colors ?? {}).map(([token, value]) => [token, resolveThemeColor(value, vars)]));
 const theme = new Theme(colors, {}, record?.mode ?? "truecolor", {
  name: json?.name ?? record?.name, sourcePath: record.sourcePath, appearance: record?.ownAppearance,
 });
 for (const key of PI_THEME_KEYS) globalThis[key] = theme;
 return theme;
}

/** pi's fallback path, kept for a theme pi's own loader can resolve (builtin or a themes dir). */
export function installPiThemeByName(name) {
 initTheme(name ?? undefined);
 return globalThis[PI_THEME_KEYS[0]];
}

/** The markdown palette pi's message components use, from pi's installed theme. */
export function piMarkdownTheme() {
 return getMarkdownTheme();
}

/** pi's editor palette (`getEditorTheme()` is not root-exported at this pin); the object is pi's own
 * two fields, built from pi's exported theme proxy and select-list palette. */
export function piEditorTheme() {
 return { borderColor: (text) => piColour("borderMuted", text), selectList: getSelectListTheme() };
}

/** pi's input dock: pi's `CustomEditor` with pi-tui's own keybindings, so pi draws the caret, the
 * bordered box, the draft history and pi's keybinding hints. pi's history is NOT an option here and never
 * was: pi's `EditorOptions` at this pin carry only `paddingX`/`autocompleteMaxVisible` (dist/components/editor.d.ts:29)
 * and pi's `CustomEditorOptions` add only `embedWorkingStatus` (pi-coding-agent
 * dist/modes/interactive/components/custom-editor.d.ts:4 and :21), so pi's own history list is pi's internal
 * `history` field, fed only through pi's PUBLIC `addToHistory` (see that export below). Handing pi a
 * `{ history }` 4th ctor arg feeds a constructor that DROPS it - measured as up-arrow answering
 * `status=nothing was typed` over a store that already had committed prompts. */
export function piEditorDock(ui) {
 return new CustomEditor(ui, piEditorTheme(), new KeybindingsManager(TUI_KEYBINDINGS));
}

/** pi's OWN app-key table (ESC cancels, Ctrl+D exits an empty draft, Ctrl+C clears): `APP_KEYBINDINGS`
 * in pi-coding-agent's `dist/core/keybindings.d.ts` is a `declare const`, not a root export at v1.5.1,
 * and pi's app-key manager (`dist/core/keybindings.js`) is not in the package's `exports` map either,
 * so the table is READ off pi's pinned declaration file on this machine rather than retyped here - the
 * key names and their default keys are pi's words, and a harness that invented `ctrl+q` for cancel
 * would be a different product. Only the app actions a dock needs are taken, so pi's other app actions
 * (model cycling, thinking cycling, suspend) stay unclaimed and named in the capability matrix. */
export function piAppKeyDefaults({ only = ["app.interrupt", "app.exit", "app.clear"] } = {}) {
 const table = readPiAppKeybindings();
 return Object.fromEntries(table.filter(([name]) => only.includes(name)));
}

function readPiAppKeybindings() {
 const declarationUrl = new URL("./core/keybindings.d.ts", import.meta.resolve("@earendil-works/pi-coding-agent"));
 const text = readFileSync(declarationUrl, "utf8");
 const at = text.indexOf("declare const APP_KEYBINDINGS: {");
 if (at < 0) throw new Error(`pi's app-key table is not in ${declarationUrl} - the pin changed shape, and a guessed key table would be a lie`);
 let end = -1;
 let depth = 0;
 for (let i = text.indexOf("{", at); i < text.length; i += 1) {
  if (text[i] === "{") depth += 1;
  if (text[i] === "}") {
   depth -= 1;
   if (depth === 0) { end = i; break; }
  }
 }
 const block = text.slice(at, end + 1);
 return [...block.matchAll(/readonly "(app\.[a-z.]+)":\s*\{[^}]*readonly defaultKeys:\s*([^;]+);[^}]*readonly description:\s*"([^"]*)"/g)]
  .map(([, name, rawKeys, description]) => {
   const keys = rawKeys.match(/"([^"]*)"/g)?.map((key) => key.slice(1, -1)) ?? [];
   return [name, { defaultKeys: keys.length === 1 ? keys[0] : keys, description }];
  });
}

/** pi's dock with pi's app keys, so pi's OWN keybinding layer decides what a keystroke means: `tui.input.submit`
 * (enter) makes pi-tui's Editor call its `onSubmit` callback with the draft, `app.interrupt` (escape) fires
 * `onEscape`, `app.exit` (ctrl+d) fires `onCtrlD` only when the draft is empty (pi's own rule, read from
 * custom-editor.js), and `app.clear` (ctrl+c) fires the handler registered by `onAction`. `conflicts` is pi-tui's
 * own report of keys pi uses for two actions at once (ESC is cancel AND close, ctrl+c is copy AND clear) - the
 * harness does not resolve them silently, it shows what pi saw. */
/** pi's dock WITH pi's autocomplete dropdown: pi's `EditorOptions` at this pin carry only
 * `paddingX`/`autocompleteMaxVisible` (dist/components/editor.d.ts:29), so the provider is installed
 * through pi's PUBLIC `Editor.setAutocompleteProvider` (line 85), which is exactly what pi's own
 * `setupAutocompleteProvider()` does, and pi's `"/"`-at-start-of-line trigger is already pi's own
 * hardcoded rule in `Editor.handleInput` (dist/components/editor.js: `if (char === "/" && this.isAtStartOfMessage()) this.tryTriggerAutocomplete()`),
 * so no trigger character is spelled here. `fdPath` stays null ON PURPOSE: pi's `CombinedAutocompleteProvider`
 * then offers no file-path items (measured at this pin: `getSuggestions(["@x"],0,2)` and `["@"],0,1` and
 * `["./"],0,2` are all null while `["/mo"],0,3` returns the command item), which is the capability matrix's
 * refusal of pi's file-path completion BY NAME, not a menu pi hides. `autocompleteCommands` is pi's own
 * SlashCommand list from src/slashplane.mjs' `piAutocompleteCommands()`; with it null the editor keeps
 * pi's own no-provider behaviour (`requestAutocomplete()` returns immediately), which is the before-state
 * the capability matrix records. */
export function piDockOf(ui, { userBindings = null, appKeys = ["app.interrupt", "app.exit", "app.clear"], autocompleteCommands = null, cwd = null, autocompleteMaxVisible = null } = {}) {
 const definitions = { ...TUI_KEYBINDINGS, ...piAppKeyDefaults({ only: appKeys }) };
 const keybindings = new KeybindingsManager(definitions, userBindings === null ? undefined : userBindings);
 // pi's own option ladder at this pin: pi-tui's `EditorOptions` carries `paddingX`/`autocompleteMaxVisible`
 // and pi's `CustomEditorOptions` adds `embedWorkingStatus`, set TRUE here so the `WorkingStatusIndicator`
 // this surface builds renders in pi's dock BORDER (`statusContainer` stays empty), which is what pi's
 // own editor does at :417. There is no `history` among them, which is why the seed in src/tui/pidockloop.mjs
 // goes through pi's PUBLIC `addToHistory` rather than an argument here.
 const editor = new CustomEditor(ui, piEditorTheme(), keybindings, {
  embedWorkingStatus: true,
  ...(autocompleteMaxVisible ? { autocompleteMaxVisible } : {}),
 });
 if (autocompleteCommands) {
  editor.setAutocompleteProvider(new CombinedAutocompleteProvider(autocompleteCommands, String(cwd ?? ""), null));
 }
 return { editor, keybindings, conflicts: keybindings.getConflicts() };
}

/** One committed pi-durable entry as pi's own components, oldest-first inside the entry.
 * `pendingTools` is the call-ID bookkeeping the caller shares with the assistant pass, so a tool
 * result updates the ToolExecutionComponent that is already in the transcript (pi correlates by
 * toolCallId, which pi-ai's ToolResultMessage already carries). */
export function piEntryComponents(entry, { ui, cwd = null, markdownTheme = piMarkdownTheme(), pendingTools = {}, outputPad = 1 } = {}) {
 const components = [];
 const messages = Array.isArray(entry?.model) ? entry.model : [];
 const kind = entry?.kind;

 if (kind === SystemEntry.kind) return components; // pi's chat viewport shows no system-prompt row.

 for (const message of messages) {
  if (kind === UserEntry.kind) {
   const text = textOf(message);
   const skill = piSkillBlock(text);
   if (skill) {
    // pi renders a skill invocation as its own box, then the remaining user text.
    components.push(new SkillInvocationMessageComponent({ name: skill.name, content: skill.content }, markdownTheme, outputPad));
    components.push(new UserMessageComponent(text.replace(skill.block, "").trim(), markdownTheme, outputPad));
    continue;
   }
   components.push(new UserMessageComponent(text, markdownTheme, outputPad));
   continue;
  }

  if (kind === AssistantEntry.kind) {
   components.push(new AssistantMessageComponent(message, false, markdownTheme, undefined, outputPad));
   for (const block of message?.content ?? []) {
    if (block?.type !== "toolCall") continue;
    // pi's ToolExecutionComponent takes the call, not the entry; pi-durable's committed assistant
    // entry is the only source of the arguments the model asked for.
    const component = new ToolExecutionComponent(block.name, block.id, block.arguments ?? {}, { outputPad }, undefined, ui, cwd);
    pendingTools[block.id] = component;
    components.push(component);
   }
   continue;
  }

  if (kind === ToolResultEntry.kind) {
   const callId = message?.toolCallId;
   const component = callId ? pendingTools[callId] : null;
   if (component) {
    // pi's own update path: result content, pi-durable's `details`, pi-ai's error flag and timing.
    component.updateResult({ content: message?.content ?? [], details: entry?.data ?? {}, isError: message?.isError ?? false, durationMs: message?.durationMs });
    continue;
   }
   components.push(new CustomMessageComponent({ customType: "tool result", content: textOf(message) }, null, markdownTheme, outputPad));
   continue;
  }

  if (kind === CompactionEntry.kind) {
   components.push(new CompactionSummaryMessageComponent({
    // pi-durable's CompactionEntry stores `head` (the first kept entry) and `data.reason`; the
    // token figure pi's box prints is pi-ai's own context-token total of the newest assistant
    // entry the summary folded, which the caller hands in as `tokensBefore`.
    tokensBefore: entry?.tokensBefore ?? 0,
    summary: piSummaryText(textOf(message)),
   }, markdownTheme, outputPad));
   continue;
  }

  if (kind === ResetEntry.kind) {
   // pi has no component for pi-durable's context reset; pi's CUSTOM message box carries pi-durable's
   // own word for it rather than a harness-invented marker.
   components.push(new CustomMessageComponent({ customType: "context reset", content: textOf(message) || "a new context starts here" }, null, markdownTheme, outputPad));
   continue;
  }

  components.push(new CustomMessageComponent({ customType: entry?.kind ?? "entry", content: textOf(message) }, null, markdownTheme, outputPad));
 }
 return components;
}

/** pi's rows for what pi-durable says is IN FLIGHT (`LiveState`, dist/harness/live.d.ts): the throttled
 * partial answer (`live.generation.message`), one row per `live.tools` slot, and pi-durable's `status`
 * word per slot. Nothing is guessed: a slot whose component is already in the transcript (the assistant
 * entry published the call) gets pi's OWN update paths - `updateArgs` for the arguments a nested slot
 * carries (`NestedToolSlot.arguments`, dist/harness/live.d.ts) and `updateResult` with `isPartial = true`
 * for a running slot's retained `output`. A model-issued call's arguments live in its assistant entry,
 * so those rows are already drawn complete and get no invented partial args. */
export function piLiveRows({ live, pendingTools, ui, cwd = null, outputPad = 1, markdownTheme = piMarkdownTheme() }) {
 const components = [];
 const partial = live?.generation?.message ?? null;
 const partialText = partial ? textOf(partial) : "";
 if (partialText) {
  // pi's own dim streaming row: pi-durable's throttled partial, drawn with pi's theme token.
  components.push(new Text(`${piColour("dim", "thinking")}${partialText ? `: ${partialText}` : ""}`, 0, 0));
 }
 for (const slot of [...(live?.tools ?? []), ...(live?.nestedTools ?? [])]) {
  const callId = slot?.callId;
  let component = callId ? pendingTools[callId] : null;
  if (!component) {
   component = new ToolExecutionComponent(slot?.name ?? "tool", String(callId ?? ""), slot?.arguments ?? {}, { outputPad }, undefined, ui, cwd);
   if (callId) pendingTools[callId] = component;
   components.push(component);
  } else if (slot?.arguments !== undefined) {
   // pi's own in-place argument update, so pi redraws the call line rather than a harness row replacing it.
   component.updateArgs(slot.arguments);
  }
  if (slot?.status === "running" && typeof slot?.output === "string") {
   component.updateResult({ content: [{ type: "text", text: slot.output }], details: slot?.details ?? {}, isError: false }, true);
  }
 }
 return components;
}

/** pi's own summary wrapper: pi-durable stores the summary inside a fixed prefix/suffix (its
 * dist/harness/compaction.js SUMMARY_PREFIX/SUMMARY_SUFFIX). The inner text is recovered by the
 * wrapper pi's own format uses, so no wrapper string is copied out of pi's dist here. */
function piSummaryText(text) {
 const open = text.indexOf("<summary>");
 const close = text.lastIndexOf("</summary>");
 return open >= 0 && close > open ? text.slice(open + "<summary>".length, close).trim() : text.trim();
}

export function entryText(entry) {
 return (Array.isArray(entry?.model) ? entry.model : []).map((message) => textOf(message)).filter((text) => text).join("\n");
}

/** pi's skill block (pi's `<skill name="..." location="...">` form that pi's skill resources and
 * this harness's src/promptplane.mjs emit) as pi's SkillInvocationMessageComponent input. */
function piSkillBlock(text) {
 const match = /<skill name="([^"]+)"[^>]*>([\s\S]*?)<\/skill>/.exec(text);
 if (!match) return null;
 return { name: match[1], content: match[2].trim(), block: match[0] };
}

/** The text a pi-ai `Message` carries (its string content or its text blocks). */
function textOf(message) {
 const content = message?.content;
 if (typeof content === "string") return content;
 if (!Array.isArray(content)) return "";
 return content.filter((block) => block?.type === "text").map((block) => String(block.text ?? "")).join("\n");
}

/** pi's transcript document: pi's ScrollView follows the END of its document, so the rows must be
 * appended OLDEST first, while pi-durable's `entries` read returns NEWEST first (dist/entries.d.ts
 * pages are newest-first). One place owns that reversal so every surface gets the same order.
 *
 * pi also separates its chat rows with pi-tui's `Spacer`: `addMessageToChat` (dist/modes/interactive/
 * interactive-mode.js) does `this.chatContainer.addChild(new Spacer(1))` before a `case "user"` row ONLY
 * when `this.chatContainer.children.length > 0`, and BEFORE a `case "compactionSummary"` / `case "branchSummary"`
 * row UNCONDITIONALLY. `appended` counts pi's chat rows only - pi's header lives in its own
 * headerContainer, so the first committed entry gets no spacer even under a painted header. */
export function piTranscriptDocument({ entries, ui, cwd = null, markdownTheme = piMarkdownTheme(), pendingTools = {}, outputPad = 1, prepend = [], existing = null }) {
 // pi keeps ONE `chatContainer` alive for the whole session (`createChatViewport` runs once, and
 // `addMessageToChat` only `addChild`s to that same container between frames), so the transcript rows
 // have to go into ONE container over ONE ScrollView: pi's OWN scroll state lives in the ScrollView
 // (`followingEnd` starts true, `scrollTop` 0), so a fresh ScrollView per paint resets the view to the
 // bottom and throws away everything pi's `tui.altScreen.pageUp`/`top` just scrolled. `existing` is that
 // same container, emptied and refilled in place; a caller that builds the document once keeps the
 // fresh-container behaviour unchanged.
 const document = existing ?? new Container();
 if (existing) document.clear();
 const classOf = {};
 let spacers = 0;
 // pi prints its startup header INTO the transcript, oldest-first, so a header component goes in BEFORE
 // the committed entries and scrolls up and out of the way as the session grows.
 for (const component of prepend) document.addChild(component);
 let appended = 0;
 for (const entry of [...entries].reverse()) {
  const components = piEntryComponents(entry, { ui, cwd, markdownTheme, pendingTools, outputPad });
  if (!components.length) continue;
  if (entry?.kind === CompactionEntry.kind) {
   document.addChild(new Spacer(1));
   spacers += 1;
  } else if (entry?.kind === UserEntry.kind && appended > 0) {
   document.addChild(new Spacer(1));
   spacers += 1;
  }
  for (const component of components) {
   const name = component.constructor?.name ?? "?";
   classOf[name] = (classOf[name] ?? 0) + 1;
   document.addChild(component);
   appended += 1;
  }
 }
 return { document, classOf, spacers };
}

/** pi's chat viewport: pi's `createChatViewport` (chat-viewport.js) re-derived at this pin, literally -
 * one ScrollView `{ follow: "end", primary: true, overscroll: "chain", scrollbar }`, one dock VStack at
 * pi's own shrink/minSize ladder, and the root VStack of that transcript over that dock. pi builds this
 * ONCE per session and keeps it, so the caller has to keep the SAME `document`, `status` and `footer`
 * containers across paints and refill them (pi's ScrollView cannot take a second child and cannot be
 * cleared: dist/components/scroll-view.js throws on addChild/removeChild/clear), which is what keeps
 * pi's scroll position and pi's transient scrollbar across frames; `follow: "end"` is pi's own rule that
 * the view sticks to the content end ONLY while it sits at that end (pi's `ScrollView.scrollTo`
 * `{ disableFollow }` and `followSuppressedAtEnd` carry the other half of that rule). */
export function piScreen({ document, editor, status = null, footer = null, pendingMessages = null, scrollbar = "auto" }) {
 const transcript = new ScrollView(document, { follow: "end", primary: true, overscroll: "chain", ...(scrollbar ? { scrollbar } : {}) });
 const dock = new VStack([
  { component: pendingMessages ?? new Container(), shrink: 1, minSize: 0 },
  { component: status ?? new Container(), shrink: 1, minSize: 0 },
  { component: editor, shrink: 1, minSize: 3 },
  { component: footer ?? new Container(), shrink: 1, minSize: 0 },
 ]);
 return {
  transcript,
  root: new VStack([
   { component: transcript, basis: 0, grow: 1, shrink: 1, minSize: 1 },
   { component: dock, basis: "auto", grow: 0, shrink: 1, minSize: 1 },
  ]),
 };
}

/** The harness's OWN status/metadata lines as their OWN rows in pi's TRANSCRIPT region (see
 * src/tui/pidockloop.mjs' `say`, which hands them here while pi's alt screen is open). pi's `Text`
 * component does the width handling: dist/components/text.js `render(width)` word-wraps with
 * pi's own `wrapTextWithAnsi(normalizedText, contentWidth)` and pi's `wrapSingleLine` breaks a token
 * longer than the width character by character (`breakLongWord`), so ONE long line becomes >1 screen
 * ROW and no row is wider than the terminal - no split is spelled here. They are pi-durable's words
 * (pi-durable's acknowledgement triple, pi-durable's refusal by name, pi-durable's `expanded ...`
 * hint), never a narrator's summary, and pi's installed `dim` token is the only colour touched here.
 * They go into pi's chatContainer (the ScrollView's document), NOT into pi's dock VStack, which is
 * what keeps pi's bordered draft area whole. */
export function piNoteRows(lines) {
 return lines.map((line) => new Text(piColour("dim", line), 0, 0));
}

/** pi's footer context numbers (`contextTokens` from pi-ai's own counter, summed over pi-durable's
 * committed `pi.usage` buckets) against the model record pi's plane resolved. Arithmetic over pi-durable's
 * state and pi's own model record - no second ledger, no guessed window. */
export function piContextOf(entries, models, ref) {
 let tokens = 0;
 for (const entry of entries) for (const message of Array.isArray(entry?.model) ? entry.model : []) {
  if (message?.usage) tokens += calculateContextTokens(message.usage);
 }
 // `ref` is either pi-durable's model reference ({provider, model|modelId}) or this file's own
 // piModelOf() answer ({id, provider, contextWindow}), so both name shapes are resolved here, and the
 // window is pi's ModelRecord's (falling back to the record already carried, never a guessed size).
 const window = models?.getModel?.(ref?.provider, ref?.model ?? ref?.modelId ?? ref?.id)?.contextWindow ?? ref?.contextWindow ?? 0;
 return { tokens, contextWindow: window, percent: window ? Math.round((tokens / window) * 1000) / 10 : 0 };
}

/** The model pi's footer prints: the reference the conversation answers with NOW, plus the context
 * window and the reasoning flag from pi's OWN model record (pi's footer shows `custom`/`pro` markers
 * it reads there). A faux plane answers with its own record, so an offline run shows the faux model
 * rather than naming pi's settings default as if an endpoint spoke (src/cli-intent.mjs says the same
 * thing on stderr).
 * `{ agent }` is pi-durable's `Conversation.agent()` record, handed in by the dock loop AFTER each
 * paint: a `/model` at the dock changes the conversation's own ModelRef through
 * `conversation.configure({ model })`, so the NEXT prompt answers from it and a header/footer that
 * kept naming the open-time model would name a model that did not answer. `modelRef` is pi's provider
 * plane's OWN resolution of a `--model provider/id` ref (src/providers.mjs' `resolveModelRef`), which
 * is what names a ref's provider; a bare `intent.model` spelling does NOT, so its prefix is taken
 * only when pi's own Models plane knows that provider - the same test `resolveModelRef` makes. Only
 * a surface that ran neither plane falls back to pi-ai's faux plane. */
export function piModelOf(parts, { agent = null } = {}) {
 const ref = agent?.model ?? parts?.modelRef ?? parts?.agent?.model
  ?? (parts?.intent?.model ? { provider: parts.intent.provider, model: parts.intent.model } : null)
  ?? { provider: "faux", model: "faux-1" };
 // pi-durable's ModelRef names a model with `modelId` (dist/harness/types.d.ts), pi's own `--model` flag
 // says `model`, and this file's own answer says `id`, so all three spellings resolve here - and the
 // window is pi's ModelRecord's, never a size typed here.
 const named = String(ref.model ?? ref.modelId ?? ref.id ?? "");
 const cut = named.indexOf("/");
 const prefixed = cut > 0 && (parts?.models?.getProviders?.() ?? []).includes(named.slice(0, cut));
 const split = !String(ref.provider ?? "") && prefixed;
 const modelId = split ? named.slice(cut + 1) : named;
 const provider = String(ref.provider ?? "") || (split ? named.slice(0, cut) : "faux");
 const record = parts?.models?.getModel?.(provider, modelId) ?? null;
 return { id: modelId, provider, contextWindow: record?.contextWindow ?? 0, reasoning: record?.reasoning ?? false };
}

/** The branch pi's footer shows, read from the run cwd's own `.git/HEAD` (a data read of pi's own
 * repository state, no shell), or null when the cwd is not a repository, in which case pi draws nothing. */
export function piGitBranchOf(cwd) {
 if (!cwd) return null;
 try {
  const head = readFileSync(join(cwd, ".git", "HEAD"), "utf8").trim();
  const match = /^ref: refs\/heads\/(.+)$/m.exec(head);
  return match ? match[1] : head.slice(0, 12);
 } catch {
  return null;
 }
}

/** pi's PUBLIC prompt-history API: `Editor.addToHistory(text)` (pi-tui dist/components/editor.d.ts:90,
 * whose doc says "Add a prompt to history for up/down arrow navigation. Called after successful submission."),
 * inherited by pi's `CustomEditor` from pi-tui's exported `Editor`. pi's own body (dist/components/editor.js)
 * trims, skips empty text, skips a consecutive duplicate, `unshift`s - so the NEWEST prompt lands at index 0,
 * which is what pi's up-arrow reads first - and caps the list at 100. pi has NO history CONSTRUCTOR option at
 * this pin, so both seeding and pushing go through THIS method; a pin that stops shipping it throws here
 * rather than silently dropping what the user typed. */
export function piAddToHistory(editor, text) {
 if (typeof editor.addToHistory !== "function") {
  throw new Error(`pi's Editor.addToHistory is missing from the dock at this pin - up-arrow history cannot be served by anything here`);
 }
 editor.addToHistory(text);
}

/** pi's entry SHAPES, which are not pi-durable's: pi's FooterComponent totals ONLY the rows its own
 * session file has (dist/modes/interactive/components/footer.js `getSessionStats()`): `{type:"usage"}`
 * with a `usage`, `{type:"message", message}` when `message.role` is "assistant" or "toolResult" and the
 * message carries `usage`, and `{type:"branch_summary"|"compaction"}` with a `usage`. pi-durable's `EntryRecord`
 * (dist/types.d.ts) is `{id, conversationId, kind, model, data, head, edits, byTaskId}` - no `type`, no
 * `message` - so pi's totals would stay 0 if raw entries were handed over. THIS is the one read-only mapper
 * that changes the shape (no storage, no mutation, pi-durable's numbers unchanged): pi-durable's newest-first
 * page becomes pi's oldest-first list, each entry's pi-ai messages become `{type:"message"}` rows carrying
 * pi-durable's own `usage` record, and pi-durable's `pi.compaction` entry becomes pi's `{type:"compaction"}`
 * row with NO `usage` field, because pi-durable's CompactionEntry (dist/entries.d.ts) stores only `reason`
 * plus the wrapped summary while pi-durable files summarization spend in its OWN `pi.usage` ledger
 * (dist/harness/usage.d.ts: "Assistant entries and summarization attempts") - so pi's footer counts exactly
 * the model messages pi-durable committed, which demo/piscreen.test.mjs checks against that ledger.
 * Nothing here is invented: pi's `{type:"usage"}` row has no pi-durable counterpart (pi-durable's `pi.usage`
 * is a ConversationDocToken, not an entry), so no such row is fabricated.
 */
export function piSessionEntriesOf(entries) {
 const rows = [];
 for (const entry of [...entries].reverse()) {
  for (const message of Array.isArray(entry?.model) ? entry.model : []) rows.push({ type: "message", message });
  if (entry?.kind === CompactionEntry.kind) rows.push({ type: "compaction" });
 }
 return rows;
}

/** pi's FooterComponent, driven by pi-durable's numbers instead of pi's AgentSession. pi's footer
 * reads exactly these fields (footer.js): `state.model`, `state.thinkingLevel`, `sessionManager.
 * {getEntryCount,getSessionId,getLeafId,getEntries,getCwd,getSessionName}`, `getContextUsage()`,
 * `modelRuntime.isUsingSubscription`, `routedModel`, and footerData's `getGitBranch()`/
 * `getAvailableProviderCount()`. Every value below is pi-durable's or pi's own plane's. */
export function piFooterOf({ entries: piEntries, conversationId, leafId, entryCount, cwd, sessionName = null, model = null, routedModel = null, providers = 1, contextUsage = null, thinkingLevel = null, autoCompactEnabled = true, extensionStatuses = new Map(), gitBranch = null, isUsingSubscription = () => false }) {
 const session = {
  state: { model, thinkingLevel },
  sessionManager: {
   getEntryCount: () => entryCount,
   getSessionId: () => conversationId,
   getLeafId: () => leafId,
    // pi's own totals read the shapes `piSessionEntriesOf` produces; a caller that hands raw pi-durable
   // entries still paints pi's footer, it just sees no committed usage (pi's session file has `type`s).
   getEntries: () => piEntries,
   getCwd: () => cwd,
   // pi-durable keeps no session name, so pi's footer omits that part rather than inventing one.
   getSessionName: () => sessionName,
  },
  getContextUsage: () => contextUsage,
  model,
  routedModel,
  modelRuntime: { isUsingSubscription: () => isUsingSubscription() },
 };
 const footerData = {
  getGitBranch: () => gitBranch,
  getAvailableProviderCount: () => providers,
  // pi's footer shows per-extension status lines only when pi's own extension plane reports statuses;
  // this harness's plane reports none, so pi draws nothing rather than a made-up line.
  getExtensionStatuses: () => extensionStatuses,
 };
 // pi's footer marks the context percentage with "(auto)" only while auto-compaction is enabled;
 // pi's setting says it is off in this workspace, so the marker must not appear.
 const footer = new FooterComponent(session, footerData);
 footer.setAutoCompactEnabled(autoCompactEnabled === true);
 return footer;
}

/** pi's ModelRecord fields pi's footer prints, read off pi's own model plane. */
export function piModelRecordOf(models, ref) {
 if (!ref) return null;
 const record = models?.getModel?.(ref.provider, ref.model) ?? null;
 if (!record) return null;
 return { id: `${ref.provider}/${record?.id ?? ref.model}`, provider: ref.provider, contextWindow: record?.contextWindow, reasoning: Array.isArray(record?.thinkingLevels) ? true : record?.reasoning };
}

/** The actions the dock may HINT, as [pi-tui's keybinding WORD, pi's OWN description]. A hint may name
 * ONLY an action the dock serves, so this list is deliberately one short: pi's app-level actions (`app.interrupt`,
 * `app.thinking.cycle`, `app.model.select`, `app.suspend`, pi's own startup hint list in
 * dist/modes/interactive/interactive-mode.js) get NO row here, because pi-durable registers no handler for
 * them at this pin (see src/packages/matrix.mjs, which names them as unsupported).
 *
 * `tui.editor.deleteToLineEnd` IS served, by pi's OWN Editor and with pi's OWN keystroke: pi-tui's
 * dist/components/editor.js reads the keystroke through pi's table
 * (`if (kb.matches(data, "tui.editor.deleteToLineEnd")) { this.deleteToEndOfLine(); return; }`) and pi-tui's
 * keybindings.js binds it (`"tui.editor.deleteToLineEnd": { defaultKeys: "ctrl+k", description: "Delete to
 * line end" }`), so pi-durable registers no handler here and decodes NO escape byte itself.
 *
 * The description below is pi's OWN wording, copied from pi's dist: pi's header spells the very same hint
 * `keyHint("tui.editor.deleteToLineEnd", "to delete to end")` (dist/modes/interactive/interactive-mode.js),
 * and pi's own docs/keybindings.md table row is `| tui.editor.deleteToLineEnd | ctrl+k | Delete to line end |`.
 * pi-durable's earlier label for it ("to clear the draft") was neither pi's wording nor a true description of
 * pi's rule: pi's `deleteToEndOfLine()` deletes from the CARET to the end of the LINE and leaves the text
 * before the caret alone, so the row read as a stale promise to a user at the terminal. Nothing is invented
 * here, and `keyHint` itself spells the key out of pi's table - never a hand-written `ctrl+k` string. */
export const piDockHints = [["tui.editor.deleteToLineEnd", "to delete to end"]];

/** pi's own pinned dist, addressed the way src/slashplane.mjs addresses it: `import.meta.resolve`
 * answers the pinned package's entry file and the dist path is RELATIVE to it (`../package.json` is
 * the package manifest, one level up). Used for pi's status-indicator classes and pi's own status
 * wording, which this pin does not root-export - see `piStatusIndicatorClasses()` - and for nothing
 * that the root export does offer. */
function piDist(rel) {
 return new URL(rel, import.meta.resolve("@earendil-works/pi-coding-agent"));
}

/** pi's `IdleStatus` and pi's `WorkingStatusIndicator` out of pi-coding-agent's OWN dist
 * (dist/modes/interactive/components/status-indicator.js, which pi's own
 * dist/modes/interactive/interactive-mode.js imports the same way). Both are REQUIRED here: a pin
 * that stops shipping either THROWS rather than letting the harness draw an indicator of its own,
 * which is what the capability matrix's row is checked against (measured at this pin: pi-coding-agent's
 * root export (dist/index.d.ts) names NEITHER `StatusIndicator` NOR `type LoaderIndicatorOptions`, so
 * the root cannot reach them, and pi's `WorkingStatusIndicator` ctor takes pi's `type WorkingIndicatorOptions`,
 * declared in pi's dist/modes/interactive/components/status-indicator.d.ts:2). */
export async function piStatusIndicatorClasses() {
 const url = piDist("./modes/interactive/components/status-indicator.js");
 const src = readFileSync(url, "utf8");
 for (const [needle, what] of [
  [/export class IdleStatus\b/, "IdleStatus"],
  [/export class WorkingStatusIndicator\b/, "WorkingStatusIndicator"],
 ]) {
  if (!needle.test(src)) throw new Error(`pi-coding-agent's dist/modes/interactive/components/status-indicator.js no longer exports ${what} - the capability matrix's row no longer holds`);
 }
 const mod = await import(url.toString());
 if (typeof mod?.IdleStatus !== "function" && typeof mod?.IdleStatus !== "object") throw new Error(`no IdleStatus at ${url} - a harness-made idle row would be a different product`);
 if (typeof mod?.WorkingStatusIndicator !== "function") throw new Error(`no WorkingStatusIndicator at ${url} - a harness-made spinner would be a different product`);
 return { idleStatus: mod.IdleStatus, workingStatusIndicator: mod.WorkingStatusIndicator };
}

/** pi's own default working message (pi's `interactiveMode.defaultWorkingMessage`), read off pi's OWN
 * dist so the wording is pi's at this pin rather than a string copied out of pi here. */
export function piWorkingDefaultMessage() {
 const src = readFileSync(piDist("./modes/interactive/interactive-mode.js"), "utf8");
 const match = /defaultWorkingMessage = "([^"]*)"/.exec(src);
 if (!match) throw new Error("pi's dist/modes/interactive/interactive-mode.js no longer assigns defaultWorkingMessage - the capability matrix's row no longer holds");
 return match[1];
}

/** pi's OWN words for its queued-message rows, read off pi's own dist: pi's
 * `updatePendingMessagesDisplay()` (dist/modes/interactive/interactive-mode.js:4005) colours each row
 * `theme.fg("dim", `Steering: ${message}`)` / `theme.fg("dim", `Follow-up: ${message}`)` (measured: exactly
 * two matches at :4015 and :4019), so the words come out of pi's own rows rather than being typed here. */
export function piPendingMessageWords() {
 const src = readFileSync(piDist("./modes/interactive/interactive-mode.js"), "utf8");
 const words = [...new Set([...src.matchAll(/theme\.fg\("dim", `([A-Za-z-]+): \$\{message\}`\)/g)].map((match) => match[1]))];
 if (words.length !== 2 || words[0] !== "Steering" || words[1] !== "Follow-up") throw new Error(`pi's interactive layer labels its queued message rows ${words.join("/")} - the capability matrix's row no longer holds`);
 return { steering: words[0], followUp: words[1] };
}

/** pi's queued-message rows inside pi's OWN `pendingMessages` container: pi's
 * `updatePendingMessagesDisplay()` (dist/modes/interactive/interactive-mode.js:4005) adds a `Spacer(1)`
 * and then ONE `TruncatedText(theme.fg("dim", `Steering: ${message}`), 1, 0)` per queued message, then the
 * same for its follow-ups, so pi shows the user's row BEFORE the model replies. The queue itself is pi-durable's
 * InboxDoc (the caller reads it through src/rpc.mjs' `queuedInputs`), so the order shown is pi-durable's admission
 * order and the words are pi's.
 *
 * pi's dequeue hint (`↳ ... to edit all queued messages`, the next line of that method) is NOT painted here:
 * this dock claims pi's app.interrupt/app.exit/app.clear actions only and never pi's `app.message.dequeue`,
 * so the hint would promise an edit this surface cannot do (the capability matrix names it as a row). */
export function piPendingMessageRows({ steeringQueue = null, followUpQueue = null, words = piPendingMessageWords() }) {
 const rows = (items, word) => (Array.isArray(items) ? items.filter((item) => typeof item === "string") : []).map((message) => new TruncatedText(piColour("dim", `${word}: ${message}`), 1, 0));
 const all = [...rows(steeringQueue, words.steering), ...rows(followUpQueue, words.followUp)];
 if (!all.length) return { rows: [], container: null };
 // pi-tui's `Container` takes NO constructor arguments (dist/tui.js: `export class Container { children
 // = []; ... }`), so pi's rows have to be mounted with `addChild` or the slot piScreen hands the dock
 // paints nothing.
 const container = new Container();
 container.addChild(new Spacer(1));
 for (const row of all) container.addChild(row);
 return { rows: all, container };
}

/** pi's own words for a MODEL-SELECTION status row, read off pi's OWN dist rather than typed here: pi's
 * `handleModelCommand(searchTerm)` (dist/modes/interactive/interactive-mode.js:4465) prints
 * `this.showStatus(`Model: ${model.id}`)` after `this.session.setModel(model, { persist: false })`, and pi's
 * `showModelSelector`'s `selectModel(model, persist)` (:4597) prints
 * `persist ? `Default model: ${model.provider}/${model.id}` : `Model: ${model.id}``. A regex over pi's own
 * `showStatus(...)` calls returns EXACTLY those two templates at this pin (measured: the only two
 * `showStatus` templates in pi's file that name `${model.id}`), and a pin that renames either THROWS, so
 * the row a run paints is pi's wording and not a paraphrase. `persisted` names pi's SETTINGS-writing arm,
 * which this harness never reaches (it changes the conversation's own ModelRef through pi-durable's
 * `set_model`, never pi's settings default), so that word is offered here but painted only if a caller
 * really persists - see src/packages/matrix.mjs's row.
 */
export function piModelStatusWords() {
 const src = readFileSync(piDist("./modes/interactive/interactive-mode.js"), "utf8");
 const calls = [...src.matchAll(/showStatus\(([^)]*?)\)/g)].map((call) => call[1]);
 const words = [...new Set(calls.flatMap((call) => [...call.matchAll(/`([^`]*)`/g)].map((template) => template[1])))].filter((template) => template.includes("${model.id}"));
 if (words.length !== 2 || words[0] !== "Model: ${model.id}" || words[1] !== "Default model: ${model.provider}/${model.id}") {
  throw new Error(`pi's interactive layer spells its model-selection status ${words.join(" | ") || "nowhere"} - the capability matrix's row no longer holds`);
 }
 return { model: words[0], persisted: words[1] };
}

/** pi's model status MESSAGE: pi's OWN template with pi's OWN placeholders filled from pi-durable's model
 * record (the `{ id, provider }` `piModelOf()` answers), never from a sentence written in this file. */
export function piModelStatusMessage(words, model, { persisted = false } = {}) {
 const template = persisted ? words.persisted : words.model;
 return template
  .replace("${model.provider}", String(model?.provider ?? ""))
  .replace("${model.id}", String(model?.id ?? ""));
}

/** pi's `ThemedText`, the component pi's `showStatus` colours its status row with
 * (dist/modes/interactive/components/themed-text.js: `export class ThemedText extends Text`). pi-tui's
 * root export names no `ThemedText` (measured at this pin: its dist/index.d.ts exports `Text`, `Spacer`,
 * `TruncatedText`, `Container` and nothing themed) and pi-coding-agent's own dist/index.d.ts names neither,
 * so it comes through the same deep file-URL import `piStatusIndicatorClasses()` already uses. pi's
 * `ThemedText` REBUILDS its text from `build()` after every `invalidate()`, which is what lets pi's ONE
 * status row show a NEW message without appending another row; a pin that stops shipping it THROWS rather
 * than letting the harness colour a row of its own. */
export async function piThemedTextClass() {
 const url = piDist("./modes/interactive/components/themed-text.js");
 const src = readFileSync(url, "utf8");
 if (!/export class ThemedText extends Text\b/.test(src)) {
  throw new Error(`${url} no longer exports pi's ThemedText - a harness-coloured status row would be a different product`);
 }
 const mod = await import(url.toString());
 if (typeof mod?.ThemedText !== "function") throw new Error(`no ThemedText at ${url} - a harness-coloured status row would be a different product`);
 return mod.ThemedText;
}

/** pi's `showStatus(message)` (dist/modes/interactive/interactive-mode.js:3222), spelled as pi spells it:
 * pi looks at the LAST TWO children of pi's `chatContainer`; when they are the spacer and the themed text
 * pi's PREVIOUS `showStatus` added, pi REPLACES the message in that same row (`lastStatusMessage = message`
 * then `lastStatusText.invalidate()`, which makes pi's `ThemedText` rebuild from `build()`) and returns -
 * that is pi's own "back-to-back status messages update the previous line instead of spamming the chat" rule;
 * otherwise pi adds ONE `Spacer(1)` plus ONE `ThemedText(() => theme.fg("dim", ...), 1, 0)`. Only pi's `dim`
 * token is touched, through this file's own `piColour`, which reads pi's installed theme slot. pi keeps
 * `lastStatusSpacer`/`lastStatusText`/`lastStatusMessage` on its instance (its :289-:291 fields); a caller
 * here keeps them in `state` instead. Returns `{ added }` so a caller/capture can count the rows pi drew. */
export function piStatusRow({ chatContainer, message, state, themedText }) {
 const children = chatContainer.children;
 const last = children.length > 0 ? children[children.length - 1] : undefined;
 const secondLast = children.length > 1 ? children[children.length - 2] : undefined;
 if (last && secondLast && last === state.lastStatusText && secondLast === state.lastStatusSpacer) {
  state.lastStatusMessage = message;
  state.lastStatusText.invalidate();
  return { added: false, row: state.lastStatusText };
 }
 const spacer = new Spacer(1);
 state.lastStatusMessage = message;
 const text = new themedText(() => piColour("dim", state.lastStatusMessage), 1, 0);
 chatContainer.addChild(spacer);
 chatContainer.addChild(text);
 state.lastStatusSpacer = spacer;
 state.lastStatusText = text;
 return { added: true, row: text };
}

/** pi's own `isEmbeddedStatus(editor)` (dist/modes/interactive/interactive-mode.js:99), spelled as pi's
 * four tests: the editor carries `embedWorkingStatus`, it is exactly true, it carries
 * `setWorkingStatusIndicator`, and that is a function. */
export function piEmbeddedStatus(editor) {
 return "embedWorkingStatus" in editor && editor.embedWorkingStatus === true && "setWorkingStatusIndicator" in editor && typeof editor.setWorkingStatusIndicator === "function";
}

/** pi's own colour for an EMBEDDED status (pi's `showWorkingStatusIndicator`,
 * dist/modes/interactive/interactive-mode.js:1931): pi colours an embedded indicator with pi's editor
 * border colour, falling back to pi's thinking-border colour for the session's thinking level. The
 * fallback reads pi's installed theme instance - the same slot pi's own `theme` proxy (theme/theme.js:507)
 * returns `globalThis[THEME_KEY][prop]` from - so no hue is invented and no level list is retyped here. */
export function piEmbeddedStatusColour(editor, thinkingLevel = "off") {
 if (!piEmbeddedStatus(editor)) return null;
 if (editor.borderColor) return editor.borderColor;
 const colour = globalThis[PI_THEME_KEYS[0]]?.getThinkingBorderColor?.(thinkingLevel);
 if (!colour) throw new Error("pi's installed theme answers no getThinkingBorderColor - the capability matrix's row no longer holds");
 return colour;
}

/** pi's animated status INDICATOR, through pi-coding-agent's OWN `IdleStatus` and
 * `WorkingStatusIndicator` classes (see `piStatusIndicatorClasses()`) over pi-tui's `Loader`:
 * `show()` is pi's `showStatusIndicator` ladder (dispose the previous indicator, then hand the new one
 * to pi's editor when pi's `setEditorWorkingStatusIndicator` can embed it, and only otherwise return it
 * so the caller adds it to pi's status container), and `clear()` is pi's `clearStatusIndicator` (dispose,
 * then pi re-adds its ONE `IdleStatus` only when the surface is `regular` mode with pi's
 * `ui.getClearOnShrink()` on, pi's :1923 arm). pi's `Loader` starts an animation interval in its
 * constructor and pi's `StatusIndicator.dispose()` stops it, so `stop()` disposes whatever is still
 * live and pidockloop.mjs calls it on EVERY exit path. No frame, no colour and no status word is
 * spelled here: frames/interval are pi's `Loader` defaults (pi's `WorkingIndicatorOptions` stays null),
 * colours are pi's installed palette, and the message comes from `piWorkingDefaultMessage()`. */
export async function piStatusIndicatorSurface({ ui, editor, thinkingLevel = "off" }) {
 const { idleStatus: idleClass, workingStatusIndicator: workingClass } = await piStatusIndicatorClasses();
 let idle = null; // pi's ONE `this.idleStatus` field (its :273 initialiser), built once.
 let active = null;
 let embedded = false;
 const handOver = (indicator) => {
  if (!piEmbeddedStatus(editor)) return false;
  editor.setWorkingStatusIndicator(indicator);
  return true;
 };
 const show = (indicator) => {
  active?.dispose();
  active = indicator;
  embedded = handOver(indicator);
  return embedded ? null : indicator;
 };
 return {
  activeIndicator: () => active,
  embedded: () => embedded,
  show,
  // pi's own construction (pi's :1934): (ui, message, indicator options, colour). `options` stays null
  // unless the caller passes pi's `WorkingIndicatorOptions`, so pi's Loader defaults animate.
  showWorking(message, options = null) { return show(new workingClass(ui, message, options, piEmbeddedStatusColour(editor, thinkingLevel) ?? undefined)); },
  // pi's idle row: pi adds its ONE IdleStatus to its status container while nothing runs.
  showIdle() { idle ??= new idleClass(); return idle; },
  // pi's re-add arm after clearing (its :1927): only after a NON-embedded clear, in `regular` mode.
  clear(kind) {
   if (kind && active?.kind !== kind) return null;
   const cleared = active;
   const wasEmbedded = embedded;
   cleared?.dispose();
   active = null;
   embedded = false;
   handOver(null);
   return cleared && !wasEmbedded ? showIdle() : null;
  },
  // pi's two row forms at a width: its `IdleStatus.render(width)` and its Loader's border form.
  idleRow(width) { return (idle ??= new idleClass()).render(width); },
  renderInBorder(width) { return active ? active.renderInBorder(width) : null; },
  // pi's Loader.stop() for whatever is live, so pi's animation interval is gone (required on exit).
  stop() { active?.dispose(); active = null; embedded = false; },
 };
}
/** pi's status rows from pi-durable's `LiveState` (nothing is guessed: no run means an idle row, and
 * the partial text is pi-durable's throttled `generation.message`, its tool rows are `ToolSlot`s), then
 * pi's OWN hint rows for `piDockHints` - and only for an action pi's table actually BINDS: pi's `keyText`
 * reads the keys back out of pi's keybinding table and answers "" for an action pi binds no key to
 * (pi's own `keyHint` would then draw a bare description), so an action pi does not bind contributes NO
 * row rather than a hint with no key in front of it.
 *
 * `statusLabel` (default true) keeps pi-durable's OWN `running`/`settling`/`idle` WORD row. pi's own status
 * row while a run is in flight is its animated `WorkingStatusIndicator` (src/tui/pidockloop.mjs shows pi's
 * through pi's dock border), so the pi-style screen passes false: pi's spinner REPLACES that word row rather
 * than sitting next to a harness-invented one, and pi's tool row and pi's key-hint rows stay. */

export function piStatusRows(live, { hints = piDockHints, width = Infinity, statusLabel = true } = {}) {
 const rows = [];
 const partial = textOf(live?.generation?.message);
 const tools = Array.isArray(live?.tools) ? live.tools : [];
 const label = live?.run ? "running" : partial || tools.length ? "settling" : "idle";
 const accent = (text) => piColour("accent", text);
 const dim = (text) => piColour("dim", text);
 if (statusLabel) rows.push(new Text(`${accent(label)}${partial ? ` ${partial}` : ""}`, 0, 0));
 if (tools.length) {
  rows.push(new Text(dim(tools.map((slot) => `${slot?.name ?? "tool"} ${slot?.status ?? "?"}`).join("; ")), 0, 0));
 }
 // One hint row per pi-durable's served actions (see `piDockHints`), spelled by pi's OWN helpers: pi's
 // `keyText` takes the WORD, pi's table gives the key back, pi's `keyHint` joins key and description. A
 // word pi's table binds no key to paints NOTHING - no hint for an action pi does not handle.
 for (const [keybinding, description] of hints) {
  if (!keyText(keybinding)) continue;
  rows.push(new Text(keyHint(keybinding, description), 0, 0));
 }
 return rows;
}

/** pi's startup header, built from pi's exported pieces only (pi's `BuiltInHeader` logo/onboarding
 * text is not exported at this pin - a row in src/packages/matrix.mjs says so). pi's own version
 * constant, pi's `Box` border piece, and pi-tui's own keybinding names through pi's `keyHint` are pi's;
 * the colours are pi's installed palette, and no hue is invented here. */
export function piHeaderOf({ version, modelLine = null, resources = [], sessionLine = null, storeLine = null, hints = [["tui.input.submit", "to send the draft"], ["tui.input.newLine", "to add a line"], ["tui.editor.undo", "to undo"]] }) {
 const lines = [];
 const title = new Box(1, 1, (text) => piColour("accent", text));
 title.addChild(new Text(`pi-durable harness ${version}`, 0, 0));
 lines.push(title);
 // The marker a user needs on the startup screen: pi's own header words would otherwise read exactly
 // like a plain pi session, and this run is NOT one - its state is pi-durable's committed entries in
 // ONE store file, not pi's session JSONL under a session dir. Both lines are supplied by the caller
 // from what THIS run opened, so nothing here claims a store the run did not open.
 if (sessionLine) lines.push(new Text(piColour("accent", sessionLine), 0, 0));
 if (storeLine) lines.push(new Text(piColour("muted", storeLine), 0, 0));
 lines.push(new Text(piColour("muted", `model ${modelLine ?? "no model"}`), 0, 0));
 for (const resource of resources) lines.push(new Text(piColour("dim", resource), 0, 0));
 for (const [keybinding, description] of hints) lines.push(new Text(piColour("dim", keyHint(keybinding, description)), 0, 0));
 return lines;
}
