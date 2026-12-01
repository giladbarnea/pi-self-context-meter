import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import {
  createAgentSession,
  DefaultResourceLoader,
  initTheme,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  ToolExecutionComponent,
} from "@earendil-works/pi-coding-agent";

const extensionPath = fileURLToPath(new URL("../index.ts", import.meta.url));
const toolsExamplePath = join(dirname(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent")))), "examples", "extensions", "tools.ts");

async function startSession(sandbox, sessionManager, { withExtension, tools, savedSelection = false }) {
  const faux = fauxProvider({ models: [{ id: "faux-resume" }] });
  const modelRuntime = await ModelRuntime.create({
    authPath: join(sandbox, "auth.json"),
    modelsPath: null,
    refreshOnCreate: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);
  await modelRuntime.setRuntimeApiKey(faux.provider.id, "local-test");
  const resourceLoader = new DefaultResourceLoader({
    cwd: sandbox,
    agentDir: sandbox,
    additionalExtensionPaths: [...(savedSelection ? [toolsExamplePath] : []), ...(withExtension ? [extensionPath] : [])],
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
  });
  await resourceLoader.reload();
  assert.deepEqual(resourceLoader.getExtensions().errors, [], "Extensions must load without errors");
  const { session } = await createAgentSession({
    cwd: sandbox,
    agentDir: sandbox,
    model: faux.getModel(),
    modelRuntime,
    resourceLoader,
    sessionManager,
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: false } }),
    tools,
  });
  await session.bindExtensions({});
  return { session, faux };
}

async function saveAndResume(context, { tools, savedSelection = false, recordedRemoval = false } = {}) {
  const sandbox = await mkdtemp(join(tmpdir(), "pi-self-context-meter-resume-"));
  context.after(() => rm(sandbox, { recursive: true, force: true }));
  const sessionManager = SessionManager.create(sandbox, join(sandbox, "sessions"));
  const saved = await startSession(sandbox, sessionManager, { withExtension: recordedRemoval });
  try {
    saved.faux.setResponses([fauxAssistantMessage("Noted."), fauxAssistantMessage("Noted again.")]);
    await saved.session.prompt("Remember this session.");
    if (savedSelection) {
      sessionManager.appendCustomEntry("tools-config", { enabledTools: ["read"] });
      saved.session.setActiveToolsByName(["read"]);
      await saved.session.prompt("Continue with the selected tools.");
    }
    if (recordedRemoval) {
      saved.session.setActiveToolsByName(saved.session.getActiveToolNames().filter((name) => name !== "context_meter"));
      await saved.session.prompt("Continue without the context tool.");
    }
  } finally {
    saved.session.dispose();
  }
  const resumed = await startSession(sandbox, SessionManager.open(sessionManager.getSessionFile()), {
    withExtension: true, tools, savedSelection,
  });
  context.after(() => resumed.session.dispose());
  return resumed;
}

async function callContextMeter({ session, faux }) {
  faux.setResponses([fauxAssistantMessage(fauxToolCall("context_meter", {})), fauxAssistantMessage("Noted.")]);
  await session.prompt("How much context do you have?");
  return session.messages.filter((message) => message.role === "toolResult" && message.toolName === "context_meter").at(-1);
}

for (const { suffix, legacy, current, figures } of [
  {
    suffix: "(used 20%).",
    legacy: "You have used 198k tokens out of 1000k available (used 20%).",
    current: "You have used 198k tokens out of 1000k available (used 20%).",
    figures: "20% used · 198k of 1000k · 802k left",
  },
  {
    suffix: "(20%).",
    legacy: "You have used 54k tokens out of 272k available (20%).",
    current: "You have used 54k tokens out of 272k available (used 20%).",
    figures: "20% used · 54k of 272k · 218k left",
  },
]) {
  test(`saved how_much_context results ending in ${suffix} draw the current meter`, (context) =>
    assertSavedReplay(context, { legacy, current, figures }));
}

async function assertSavedReplay(context, { legacy, current, figures }) {
  const sandbox = await mkdtemp(join(tmpdir(), "pi-self-context-meter-replay-"));
  context.after(() => rm(sandbox, { recursive: true, force: true }));
  const saved = SessionManager.create(sandbox, join(sandbox, "sessions"));
  const timestamp = Date.now();
  const calls = ["how_much_context", "context_meter"].map((name) => fauxToolCall(name, {}));
  saved.appendMessage({ role: "user", content: "Measure context usage.", timestamp });
  saved.appendMessage({ ...fauxAssistantMessage(calls), stopReason: "toolUse" });
  for (const [{ id, name }, text] of [[calls[0], legacy], [calls[1], current]]) {
    saved.appendMessage({ role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text }], isError: false, timestamp });
  }

  const { session } = await startSession(sandbox, SessionManager.open(saved.getSessionFile()), { withExtension: true });
  try {
    initTheme("dark");
    const restoredCalls = session.messages
      .filter((message) => message.role === "assistant")
      .flatMap((message) => message.content.filter((block) => block.type === "toolCall"));
    assert.deepEqual(restoredCalls.map((call) => call.name), ["how_much_context", "context_meter"]);
    const rows = restoredCalls.map((call) => {
      const result = session.messages.find((message) => message.role === "toolResult" && message.toolCallId === call.id);
      assert.ok(result, `Expected a saved result for ${call.name}`);
      const renderer = session.extensionRunner.resolveToolRenderers(call.name, () => session.getToolDefinition(call.name));
      const component = new ToolExecutionComponent(call.name, call.id, call.arguments, {}, renderer, { requestRender() {} }, sandbox);
      component.updateResult(result);
      return component.render(110);
    });
    assert.ok(rows[1].join("").replace(/\x1b\[[0-9;:]*m/g, "").includes(figures), `Expected current meter figures: ${figures}`);
    assert.deepEqual(rows[0], rows[1], "The saved legacy call and result must match the live tool's meter, including styling");
  } finally {
    session.dispose();
  }
}

test("a session saved before the install resumes with a callable context_meter", async (context) => {
  const resumed = await saveAndResume(context);
  const result = await callContextMeter(resumed);
  assert.equal(result?.isError, false, `Expected a successful call. Got: ${JSON.stringify(result?.content)}`);
});

test("/tree back to before the install keeps context_meter callable", async (context) => {
  const resumed = await saveAndResume(context);
  const firstPrompt = resumed.session.sessionManager.getBranch().find((entry) => entry.type === "message" && entry.message.role === "user");
  await resumed.session.reload();
  const before = await callContextMeter(resumed);
  assert.equal(before?.isError, false, `Expected a callable tool before the rewind. Got: ${JSON.stringify(before?.content)}`);
  await resumed.session.navigateTree(firstPrompt.id, { summarize: false });
  const result = await callContextMeter(resumed);
  assert.equal(result?.isError, false, `Expected a successful call after the rewind. Got: ${JSON.stringify(result?.content)}`);
});

test("an SDK removal keeps context_meter off when resuming a pre-install session", async (context) => {
  const { session } = await saveAndResume(context, { tools: ["-context_meter"] });
  assert.equal(session.getActiveToolNames().includes("context_meter"), false, `SDK removal was overridden: ${session.getActiveToolNames()}`);
});

test("a saved /tools selection stays unchanged when resuming a pre-install session", async (context) => {
  const { session } = await saveAndResume(context, { savedSelection: true });
  assert.deepEqual(session.getActiveToolNames(), ["read"], "The extension must respect the saved /tools selection");
});

test("a recorded removal keeps context_meter off on resume", async (context) => {
  const { session } = await saveAndResume(context, { recordedRemoval: true });
  assert.equal(session.getActiveToolNames().includes("context_meter"), false, `Recorded removal was overridden: ${session.getActiveToolNames()}`);
});
