import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createEventBus, DefaultResourceLoader, initTheme, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

const extensionPath = fileURLToPath(new URL("../index.ts", import.meta.url));
const storedSentence = "You have used 87k tokens out of 272k available (used 32%).";
const approvedLine = `● Context Meter  ${"━".repeat(8)}${"─".repeat(16)}  32% used · 87k of 272k · 185k left`;

let toolDefinition;
/** The event bus Pi shares between extensions, as the extension saw it when it loaded. */
const eventBus = createEventBus();

before(async () => {
  initTheme("dark");
  const sandbox = await mkdtemp(join(tmpdir(), "pi-self-context-meter-render-"));
  try {
    const resourceLoader = new DefaultResourceLoader({
      cwd: sandbox,
      agentDir: sandbox,
      additionalExtensionPaths: [extensionPath],
      eventBus,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });
    await resourceLoader.reload();
    toolDefinition = resourceLoader.getExtensions().extensions[0].tools.get("context_meter").definition;
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

function plain(line) {
  return line.replace(/\x1b\[[0-9;:]*m/g, "").trimEnd();
}

/** Renders the tool through Pi's own tool-execution component, as the transcript does. */
function renderTool({ result, executionStarted = true, width = 110, expanded = false }) {
  const component = new ToolExecutionComponent("context_meter", "meter-1", {}, {}, toolDefinition, { requestRender() {} }, "/");
  if (executionStarted) component.markExecutionStarted();
  if (result) component.updateResult(result, false);
  component.setExpanded(expanded);
  return component.render(width);
}

test("a stored result renders as the approved one-line meter", () => {
  const lines = renderTool({ result: { content: [{ type: "text", text: storedSentence }], isError: false } });
  assert.deepEqual(lines.map(plain), ["", approvedLine]);
});

test("narrow widths keep one line that fits, with the used percent and what is left as long as they fit", () => {
  for (let width = 1; width <= 120; width++) {
    const lines = renderTool({ result: { content: [{ type: "text", text: storedSentence }], isError: false }, width });
    assert.equal(lines.length, 2, `Expected one meter line at width ${width}. Got: ${JSON.stringify(lines.map(plain))}`);
    assert.ok(visibleWidth(lines[1]) <= width, `Line exceeds width ${width}: ${JSON.stringify(plain(lines[1]))}`);
    if (width >= 22) {
      assert.match(plain(lines[1]), /32% used .*185k left/, `Width ${width} lost the figures: ${JSON.stringify(plain(lines[1]))}`);
    }
  }
});

test("an unexpected result text is shown in full, wrapped instead of dropped", () => {
  const text = "Context usage arrived in a format this renderer does not know: 1,234,567 tokens of an unknown window.\nSecond line.";
  const lines = renderTool({ result: { content: [{ type: "text", text }], isError: false }, width: 40 }).map(plain);
  assert.ok(lines.every((line) => visibleWidth(line) <= 40), `Lines exceed width 40: ${JSON.stringify(lines)}`);
  assert.equal(lines.join(" ").replace(/\s+/g, " ").includes(`Context Meter · ${text.replace(/\s+/g, " ")}`), true, `Text was dropped: ${JSON.stringify(lines)}`);
});

test("context_meter still shows the raw sentence when the percentage has no used prefix", () => {
  const text = "You have used 54k tokens out of 272k available (20%).";
  const lines = renderTool({ result: { content: [{ type: "text", text }], isError: false } }).map(plain);
  assert.deepEqual(lines, ["", `● Context Meter · ${text}`]);
});

test("an error shows the red label and its first line collapsed, every line expanded", () => {
  const text = "Context usage is unavailable\nThe model reported no usage after the last compaction.";
  const error = (options) => renderTool({ result: { content: [{ type: "text", text: options.text ?? text }], isError: true }, ...options }).map(plain);
  const firstLine = ["", "● Context Meter · Context usage is unavailable"];
  assert.deepEqual(error({}), firstLine);
  assert.deepEqual(error({ expanded: true }), [...firstLine, "  The model reported no usage after the last compaction."]);
  assert.deepEqual(error({ width: 30 }), ["", "● Context Meter · Context usa…"], "collapsed clips the first line to one row");
  const narrow = error({ width: 30, expanded: true });
  assert.ok(narrow.every((line) => visibleWidth(line) <= 30 && !line.includes("…")), `expanded wraps instead of clipping: ${JSON.stringify(narrow)}`);
  assert.equal(narrow.join(" ").replace(/\s+/g, " ").trim(), `● Context Meter · ${text}`.replace(/\s+/g, " "), "expanded shows every word");
  const single = error({ text: "Context usage is unavailable" });
  assert.deepEqual(single, firstLine);
  assert.deepEqual(error({ text: "Context usage is unavailable", expanded: true }), single, "a one-line error is not repeated when expanded");
});

test("an error's colors: the bullet and every line of its text in error, the name in text, a dim separator", () => {
  const tokenTheme = { fg: (token, text) => `[${token}:${text}]`, bold: (text) => `*${text}*` };
  const result = { content: [{ type: "text", text: "first line\nsecond line" }] };
  const [collapsed, expanded] = [false, true].map((expanded) => toolDefinition.renderResult(result, { expanded, isPartial: false }, tokenTheme, { isError: true, expanded }).render(400));
  assert.deepEqual(collapsed, ["[error:● ][text:*Context Meter*][dim: · ][error:first line]"]);
  assert.deepEqual(expanded, [collapsed[0], "  [error:second line]"]);
});

test("an error's later lines wrap under their two-space indent, not at the left edge", () => {
  const text = "Validation failed for tool \"context_meter\":\n  - root: must NOT have additional properties, but the call passed \"verbose\": true and \"window\": \"full\"";
  const lines = renderTool({ result: { content: [{ type: "text", text }], isError: true }, width: 46, expanded: true }).map(plain);
  assert.equal(lines[1], "● Context Meter · Validation failed for tool");
  const rest = lines.findIndex((line) => line.startsWith("    - root"));
  assert.ok(rest > 1 && lines.length - rest > 1, `the second line must wrap at 46 columns: ${JSON.stringify(lines)}`);
  assert.ok(lines.slice(rest + 1).every((line) => line.startsWith("  ") && line[2] !== " "), `every wrapped row sits under the indent: ${JSON.stringify(lines)}`);
  assert.ok(lines.every((line) => visibleWidth(line) <= 46), `Lines exceed width 46: ${JSON.stringify(lines)}`);
});

test("Pretty Codemode's renderer lookup gets context_meter's registered definition, and nothing for other tools", () => {
  const ask = (toolName) => {
    const request = { toolName };
    eventBus.emit("pi-tool-renderers:lookup", request);
    return request.renderers;
  };
  assert.equal(ask("context_meter"), toolDefinition);
  assert.equal(ask("how_much_context"), undefined);
  assert.equal(ask("edit_context"), undefined);
});

test("a running call shows only the label, and nothing before execution starts", () => {
  assert.deepEqual(renderTool({ executionStarted: false }), []);
  assert.deepEqual(renderTool({}).map(plain), ["", "● Context Meter"]);
});
