const {
  DEFAULT_AI_PROVIDER,
  AI_MODEL_OPTIONS,
  cleanText,
  normalizeAIProvider,
  normalizeAIModel,
  normalizeJiraBaseUrl,
  normalizeJiraProjectKey,
  safeErrorMessage,
} = SupportAssistantCommon;

const fields = [
  "aiProvider", "openaiApiKey", "openaiModel", "claudeApiKey", "claudeModel",
  "jiraBaseUrl", "jiraEmail", "jiraApiToken", "jiraProjectKey",
];

function populateModelSelect(provider, selectedValue) {
  const select = document.getElementById(`${provider}Model`);
  while (select.firstChild) select.removeChild(select.firstChild);
  for (const model of AI_MODEL_OPTIONS[provider]) {
    const option = document.createElement("option");
    option.value = model.value;
    option.textContent = model.label;
    select.appendChild(option);
  }
  select.value = normalizeAIModel(provider, selectedValue);
}

function renderProvider(providerValue) {
  const provider = normalizeAIProvider(providerValue);
  document.getElementById("aiProvider").value = provider;
  for (const panel of document.querySelectorAll(".provider-settings")) {
    const active = panel.dataset.provider === provider;
    panel.hidden = !active;
    panel.setAttribute("aria-hidden", String(!active));
  }
}

(async function load() {
  const cfg = await chrome.storage.local.get(fields);
  const provider = normalizeAIProvider(cfg.aiProvider || DEFAULT_AI_PROVIDER);
  populateModelSelect("openai", cfg.openaiModel);
  populateModelSelect("claude", cfg.claudeModel);
  for (const field of ["openaiApiKey", "claudeApiKey", "jiraBaseUrl", "jiraEmail", "jiraApiToken", "jiraProjectKey"]) {
    const element = document.getElementById(field);
    if (element) element.value = cfg[field] || "";
  }
  renderProvider(provider);
})();

function showMessage(message, isError = false) {
  const element = document.getElementById("savedMsg");
  element.textContent = message;
  element.className = `saved${isError ? " is-error" : ""}`;
  element.style.display = "block";
}

function setBusy(button, busy) {
  button.disabled = busy;
  button.setAttribute("aria-busy", String(busy));
}

document.getElementById("aiProvider").addEventListener("change", (event) => renderProvider(event.target.value));

document.querySelectorAll(".secret-toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.target);
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    button.textContent = reveal ? "Ẩn" : "Hiện";
    const labels = { openaiApiKey: "OpenAI API Key", claudeApiKey: "Claude API Key", jiraApiToken: "Jira API Token" };
    button.setAttribute("aria-label", `${reveal ? "Ẩn" : "Hiện"} ${labels[input.id]}`);
  });
});

document.getElementById("saveBtn").addEventListener("click", async () => {
  const button = document.getElementById("saveBtn");
  const originalLabel = button.textContent;
  setBusy(button, true);
  button.textContent = "Đang lưu...";

  try {
    const aiProvider = normalizeAIProvider(document.getElementById("aiProvider").value);
    const openaiApiKey = cleanText(document.getElementById("openaiApiKey").value, 512);
    const claudeApiKey = cleanText(document.getElementById("claudeApiKey").value, 512);
    const openaiModel = normalizeAIModel("openai", document.getElementById("openaiModel").value);
    const claudeModel = normalizeAIModel("claude", document.getElementById("claudeModel").value);
    const jiraBaseUrl = normalizeJiraBaseUrl(document.getElementById("jiraBaseUrl").value);
    const jiraProjectKey = normalizeJiraProjectKey(document.getElementById("jiraProjectKey").value);
    const jiraEmail = cleanText(document.getElementById("jiraEmail").value, 254).toLowerCase();
    const jiraApiToken = cleanText(document.getElementById("jiraApiToken").value, 512);

    if (openaiApiKey && !openaiApiKey.startsWith("sk-")) throw new Error("OpenAI API key không đúng định dạng mong đợi.");
    if (claudeApiKey && !claudeApiKey.startsWith("sk-ant-")) throw new Error("Claude API key không đúng định dạng mong đợi.");
    if (aiProvider === "openai" && !openaiApiKey) throw new Error("Nhập OpenAI API key cho provider đang chọn.");
    if (aiProvider === "claude" && !claudeApiKey) throw new Error("Nhập Claude API key cho provider đang chọn.");
    if (jiraEmail && !/^\S+@\S+\.\S+$/.test(jiraEmail)) throw new Error("Email Jira không hợp lệ.");

    if (jiraBaseUrl) {
      const granted = await chrome.permissions.request({ origins: [`${jiraBaseUrl}/*`] });
      if (!granted) throw new Error("Bạn cần cấp quyền truy cập đúng Jira tenant để extension gọi Jira API.");
    }

    await chrome.storage.local.set({
      aiProvider, openaiApiKey, openaiModel, claudeApiKey, claudeModel,
      jiraBaseUrl, jiraEmail, jiraApiToken, jiraProjectKey,
    });
    document.getElementById("jiraBaseUrl").value = jiraBaseUrl;
    document.getElementById("jiraProjectKey").value = jiraProjectKey;
    document.querySelectorAll(".secret-toggle").forEach((toggle) => {
      document.getElementById(toggle.dataset.target).type = "password";
      toggle.textContent = "Hiện";
    });
    const providerLabel = aiProvider === "claude" ? "Claude" : "OpenAI";
    showMessage(`Đã lưu ${providerLabel} và Jira trong storage.local. Lưu ý: đây vẫn không phải secret vault.`);
  } catch (error) {
    showMessage(safeErrorMessage(error), true);
  } finally {
    setBusy(button, false);
    button.textContent = originalLabel;
  }
});
