(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SupportAssistantAI = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const ANTHROPIC_API_VERSION = "2026-10-21";

  function extractOpenAIText(data) {
    if (typeof data?.output_text === "string") return data.output_text;
    return (data?.output || [])
      .flatMap((item) => item?.content || [])
      .filter((part) => part?.type === "output_text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
  }

  function extractClaudeText(data) {
    return (data?.content || [])
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
  }

  function createAIClient({ fetchWithTimeout, readApiError, common }) {
    if (typeof fetchWithTimeout !== "function" || typeof readApiError !== "function" || !common) {
      throw new Error("Thiếu dependency cho AI client.");
    }

    async function callOpenAI(cfg, instructions, input, jsonSchema) {
      if (!cfg.openaiApiKey) throw new Error("Chưa cấu hình OpenAI API key (vào trang Cài đặt).");
      const body = {
        model: common.normalizeAIModel("openai", cfg.openaiModel),
        max_output_tokens: 1200,
        instructions,
        input,
      };
      if (jsonSchema) {
        body.text = { format: { type: "json_schema", name: "support_summary", strict: true, schema: jsonSchema } };
      }
      const response = await fetchWithTimeout("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.openaiApiKey}` },
        body: JSON.stringify(body),
      });
      if (!response.ok) await readApiError(response, "OpenAI API");
      const text = extractOpenAIText(await response.json()).trim();
      if (!text) throw new Error("OpenAI API không trả về nội dung.");
      return text;
    }

    async function callClaude(cfg, instructions, input, jsonSchema) {
      if (!cfg.claudeApiKey) throw new Error("Chưa cấu hình Claude API key (vào trang Cài đặt).");
      const body = {
        model: common.normalizeAIModel("claude", cfg.claudeModel),
        max_tokens: 1200,
        system: instructions,
        messages: [{ role: "user", content: input }],
      };
      if (jsonSchema) body.output_config = { format: { type: "json_schema", schema: jsonSchema } };
      const response = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.claudeApiKey}`,
          "anthropic-version": ANTHROPIC_API_VERSION,
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) await readApiError(response, "Claude API");
      const text = extractClaudeText(await response.json()).trim();
      if (!text) throw new Error("Claude API không trả về nội dung.");
      return text;
    }

    async function callAI(cfg, instructions, input, jsonSchema = null) {
      const provider = common.normalizeAIProvider(cfg.aiProvider);
      return provider === "claude"
        ? callClaude(cfg, instructions, input, jsonSchema)
        : callOpenAI(cfg, instructions, input, jsonSchema);
    }

    return { callAI };
  }

  return { ANTHROPIC_API_VERSION, extractOpenAIText, extractClaudeText, createAIClient };
});
