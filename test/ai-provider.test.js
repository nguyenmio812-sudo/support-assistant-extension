const test = require("node:test");
const assert = require("node:assert/strict");
const common = require("../common.js");
const { ANTHROPIC_API_VERSION, createAIClient } = require("../ai-provider.js");

function setup(responseData) {
  const calls = [];
  const client = createAIClient({
    common,
    async fetchWithTimeout(url, options) {
      calls.push({ url, options, body: JSON.parse(options.body) });
      return { ok: true, status: 200, async json() { return responseData; } };
    },
    async readApiError(response, service) { throw new Error(`${service} ${response.status}`); },
  });
  return { calls, client };
}

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "priority", "tags"],
  properties: {
    summary: { type: "string" },
    priority: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
  },
};

test("OpenAI uses Responses structured output and upgrades a retired model", async () => {
  const s = setup({ output_text: '{"summary":"A","priority":"P2","tags":["bug"]}' });
  const text = await s.client.callAI({ aiProvider: "openai", openaiApiKey: "sk-test", openaiModel: "gpt-5-mini" }, "rules", "input", schema);
  assert.match(text, /"summary":"A"/);
  assert.equal(s.calls[0].url, "https://api.openai.com/v1/responses");
  assert.equal(s.calls[0].body.model, common.DEFAULT_OPENAI_MODEL);
  assert.equal(s.calls[0].body.text.format.type, "json_schema");
  assert.equal(s.calls[0].options.headers.Authorization, "Bearer sk-test");
});

test("Claude uses Messages structured output with browser and version headers", async () => {
  const s = setup({ content: [{ type: "text", text: '{"summary":"B","priority":"P3","tags":["support"]}' }] });
  const text = await s.client.callAI({ aiProvider: "claude", claudeApiKey: "sk-ant-test", claudeModel: "claude-sonnet-5-5" }, "rules", "input", schema);
  assert.match(text, /"summary":"B"/);
  assert.equal(s.calls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal(s.calls[0].body.model, common.DEFAULT_CLAUDE_MODEL);
  assert.equal(s.calls[0].body.output_config.format.type, "json_schema");
  assert.equal(s.calls[0].options.headers["anthropic-version"], ANTHROPIC_API_VERSION);
  assert.equal(s.calls[0].options.headers["anthropic-dangerous-direct-browser-access"], "true");
  assert.equal(s.calls[0].options.headers.Authorization, "Bearer sk-ant-test");
});

test("selected provider requires its own key", async () => {
  const s = setup({});
  await assert.rejects(() => s.client.callAI({ aiProvider: "claude" }, "rules", "input"), /Claude API key/);
  await assert.rejects(() => s.client.callAI({ aiProvider: "openai" }, "rules", "input"), /OpenAI API key/);
  assert.equal(s.calls.length, 0);
});
