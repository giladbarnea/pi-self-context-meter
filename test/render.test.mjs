import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { DefaultResourceLoader, initTheme, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

const extensionPath = fileURLToPath(new URL("../index.ts", import.meta.url));
const storedSentence = "You have used 87k tokens out of 272k available (used 32%).";
const approvedLine = `● Context Meter  ${"━".repeat(8)}${"─".repeat(16)}  32% used · 87k of 272k · 185k left`;

let toolDefinition;
let savedRenderer;

before(async () => {
  initTheme("dark");
  const sandbox = await mkdtemp(join(tmpdir(), "pi-self-context-meter-render-"));
  try {
    const resourceLoader = new DefaultResourceLoader({
      cwd: sandbox,
      agentDir: sandbox,
      additionalExtensionPaths: [extensionPath],
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });
    await resourceLoader.reload();
    const [extension] = resourceLoader.getExtensions().extensions;
    toolDefinition = extension.tools.get("context_meter").definition;
    savedRenderer = extension.toolRenderers.reduce((next, resolver) => () => resolver("how_much_context", next), () => undefined)();
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

function plain(line) {
  return line.replace(/\x1b\[[0-9;:]*m/g, "").trimEnd();
}

/** Renders the tool through Pi's own tool-execution component, as the transcript does. */
function renderTool({ result, executionStarted = true, width = 110, expanded = false, name = "context_meter", renderers = toolDefinition }) {
  const component = new ToolExecutionComponent(name, "meter-1", {}, {}, renderers, { requestRender() {} }, "/");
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

test("an error shows the red label and its first line collapsed, every line expanded, at any width, for both names", () => {
  const text = "Context usage is unavailable\nThe model reported no usage after the last compaction.";
  const error = (options) => renderTool({ result: { content: [{ type: "text", text: options.text ?? text }], isError: true }, ...options }).map(plain);
  for (const names of [{}, { name: "how_much_context", renderers: savedRenderer }]) {
    assert.deepEqual(error({ ...names }), ["", "● Context Meter · Context usage is unavailable"]);
    assert.deepEqual(error({ ...names, expanded: true }), ["", "● Context Meter · Context usage is unavailable", "  The model reported no usage after the last compaction."]);
  }
  assert.deepEqual(error({ width: 30 }), ["", "● Context Meter · Context usa…"], "collapsed clips the first line to one row");
  const narrow = error({ width: 30, expanded: true });
  assert.ok(narrow.every((line) => visibleWidth(line) <= 30 && !line.includes("…")), `expanded wraps instead of clipping: ${JSON.stringify(narrow)}`);
  assert.equal(narrow.join(" ").replace(/\s+/g, " ").trim(), `● Context Meter · ${text}`.replace(/\s+/g, " "), "expanded shows every word");
  const single = error({ text: "Context usage is unavailable" });
  assert.deepEqual(error({ text: "Context usage is unavailable", expanded: true }), single, "a one-line error is not repeated when expanded");
});

test("an error's colors: the bullet and every line of its text in error, the name in text, a dim separator", () => {
  const tokenTheme = { fg: (token, text) => `[${token}:${text}]`, bold: (text) => `*${text}*` };
  const result = { content: [{ type: "text", text: "first line\nsecond line" }] };
  const [collapsed, expanded] = [false, true].map((expanded) => toolDefinition.renderResult(result, { expanded, isPartial: false }, tokenTheme, { isError: true, expanded }).render(400));
  assert.deepEqual(collapsed, ["[error:● ][text:*Context Meter*][dim: · ][error:first line]"]);
  assert.deepEqual(expanded, [collapsed[0], "  [error:second line]"]);
});

test("a running call shows only the label, and nothing before execution starts", () => {
  assert.deepEqual(renderTool({ executionStarted: false }), []);
  assert.deepEqual(renderTool({}).map(plain), ["", "● Context Meter"]);
});
