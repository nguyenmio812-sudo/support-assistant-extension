// sidepanel.js — logic cho UI. Toàn bộ gọi API thật đều đi qua background.js
// để không lộ token trong context của trang web.

const {
  cleanText,
  normalizeCrispUrl,
  normalizeJiraIssueUrl,
  safeErrorMessage,
} = SupportAssistantCommon;

const CRISP_HOST_PERMISSION = "https://*.crisp.chat/*";
const issueSnapshots = new WeakMap();
const followTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
let editingFollowUpId = null;
let issuesRenderGeneration = 0;
document.querySelectorAll(".follow-timezone").forEach((el) => { el.textContent = `Giờ địa phương: ${followTimeZone}. Khi browser đóng, sẽ nhắc bù lúc mở lại.`; });
async function refreshReminderPermission() {
  const permission = await chrome.permissions.contains({ permissions: ["notifications"] });
  const { desktopReminders } = await chrome.storage.local.get("desktopReminders");
  const enabled = permission && desktopReminders === true;
  document.getElementById("desktopReminderStatus").textContent = enabled ? "Nhắc desktop đang bật" : "Nhắc desktop đang tắt. Lịch vẫn hiển thị trong danh sách.";
  document.getElementById("enableRemindersBtn").textContent = enabled ? "Tắt nhắc desktop" : "Bật nhắc desktop";
  document.getElementById("enableRemindersBtn").dataset.enabled = String(enabled);
  return enabled;
}
document.getElementById("enableRemindersBtn").addEventListener("click", async (event) => {
  const enabled = event.currentTarget.dataset.enabled === "true";
  const granted = enabled || await chrome.permissions.request({ permissions: ["notifications"] });
  if (!granted) { await refreshReminderPermission(); return; }
  await chrome.storage.local.set({ desktopReminders: !enabled });
  await issueCommand("REMINDERS_CHANGED");
  await refreshReminderPermission();
});
async function scheduleFollowUp(id, value, note) {
  return issueCommand("SET_FOLLOW_UP", { id, action: "schedule", dueAt: SupportFollowUp.parseLocalInput(value), timeZone: followTimeZone, note });
}
async function openFollowUpEditor(issue) {
  editingFollowUpId = issue.id;
  document.getElementById("followUpEditorTitle").textContent = issue.title;
  document.getElementById("followUpNote").value = issue.note || "";
  document.getElementById("followUpDue").value = issue.followUp && ["scheduled", "due"].includes(issue.followUp.state) ? SupportFollowUp.localInput(issue.followUp.dueAt) : "";
  const editor = document.getElementById("followUpEditor");
  editor.style.display = "block";
  editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
  document.getElementById("followUpNote").focus();
}
document.getElementById("followUpHourBtn").addEventListener("click", () => { document.getElementById("followUpDue").value = SupportFollowUp.localInput(Date.now() + 3_600_000); });
document.getElementById("followUpTomorrowBtn").addEventListener("click", () => {
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(9, 0, 0, 0);
  document.getElementById("followUpDue").value = SupportFollowUp.localInput(tomorrow.getTime());
});
document.getElementById("followUpCloseBtn").addEventListener("click", () => { document.getElementById("followUpEditor").style.display = "none"; editingFollowUpId = null; });
document.getElementById("followUpSaveBtn").addEventListener("click", async (event) => {
  const btn = event.currentTarget;
  setBusy(btn, true);
  try {
    const id = editingFollowUpId;
    const note = document.getElementById("followUpNote").value;
    const due = document.getElementById("followUpDue").value;
    if (due) await scheduleFollowUp(id, due, note);
    else {
      const issues = await getIssues(); const issue = issues.find((i) => i.id === id);
      if (!issue) throw new Error("Hội thoại đã bị xóa.");
      issue.note = note; await saveIssues(issues);
    }
    document.getElementById("followUpCloseBtn").click();
    await renderIssuesList();
    showNotice("customers", due ? "Đã lưu note và giờ nhắc." : "Đã lưu note. Lịch hiện có được giữ nguyên.", "success");
  } catch (error) { showNotice("customers", safeErrorMessage(error)); }
  finally { setBusy(btn, false); }
});
document.getElementById("followUpNoteOnlyBtn").addEventListener("click", async (event) => {
  const btn = event.currentTarget;
  setBusy(btn, true);
  try {
    const issues = await getIssues();
    const issue = issues.find((i) => i.id === editingFollowUpId);
    if (!issue) throw new Error("Hội thoại đã bị xóa.");
    issue.note = document.getElementById("followUpNote").value;
    await saveIssues(issues);
    showNotice("customers", "Đã lưu note, giữ nguyên lịch nhắc.", "success");
  } catch (error) { showNotice("customers", safeErrorMessage(error)); }
  finally { setBusy(btn, false); }
});
async function issueCommand(type, payload) {
  const response = await chrome.runtime.sendMessage({ type, payload });
  if (!response || response.error) throw new Error(response?.error || "Không kết nối được extension. Hãy mở lại side panel sau khi Reload.");
  return response.data;
}
window.addEventListener("unhandledrejection", (event) => {
  const tab = [...document.querySelectorAll(".tab-btn")].find((button) => button.classList.contains("active"));
  showNotice(tab?.dataset.tab || "issues", safeErrorMessage(event.reason));
});

async function ensureCrispHostPermission() {
  const permission = { origins: [CRISP_HOST_PERMISSION] };
  // Gọi request trực tiếp trong click handler để Chrome vẫn ghi nhận user gesture.
  // Nếu quyền đã được cấp trước đó, API trả về true mà không hiện lại prompt.
  return chrome.permissions.request(permission);
}

function clearElement(element) {
  while (element.firstChild) element.removeChild(element.firstChild);
}

function createExternalLink(label, href) {
  const link = document.createElement("a");
  link.textContent = label;
  try {
    const url = new URL(href);
    const allowedHost = /(^|\.)crisp\.chat$/i.test(url.hostname) || url.hostname.endsWith(".atlassian.net");
    if (url.protocol !== "https:" || !allowedHost) throw new Error("blocked");
    link.href = url.toString();
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  } catch {
    link.removeAttribute("href");
    link.title = "Link cũ không an toàn hoặc không thuộc domain được phép.";
  }
  return link;
}

function createSmallButton(label, className, id) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `ghost compact-action ${className}`;
  button.dataset.id = id;
  button.textContent = label;
  return button;
}

function showNotice(scope, message = "", type = "error") {
  const element = document.getElementById(`${scope}Notice`);
  if (!element) return;
  element.textContent = cleanText(message, 600);
  element.className = `notice${message ? ` is-${type}` : ""}`;
}

function setBusy(button, busy) {
  button.disabled = busy;
  button.setAttribute("aria-busy", String(busy));
}

async function normalizeConfiguredJiraLink(value) {
  const { jiraBaseUrl } = await chrome.storage.local.get("jiraBaseUrl");
  return normalizeJiraIssueUrl(value, jiraBaseUrl);
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.remove("active");
      b.setAttribute("aria-selected", "false");
    });
    document.querySelectorAll(".panel").forEach((p) => {
      p.classList.remove("active");
      p.setAttribute("aria-hidden", "true");
    });
    btn.classList.add("active");
    btn.setAttribute("aria-selected", "true");
    const panel = document.getElementById(`panel-${btn.dataset.tab}`);
    panel.classList.add("active");
    panel.setAttribute("aria-hidden", "false");
    if (btn.dataset.tab === "issues") syncJiraStatuses();
  });

  btn.addEventListener("keydown", (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll(".tab-btn")];
    const current = tabs.indexOf(btn);
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const next = tabs[(current + direction + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });
});

document.getElementById("openOptions").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

// ---------- TAB 1: Tóm tắt ----------

document.getElementById("summarizeBtn").addEventListener("click", async () => {
  const btn = document.getElementById("summarizeBtn");
  const originalLabel = btn.textContent;
  setBusy(btn, true);
  showNotice("summary");

  try {
    btn.textContent = "Đang kiểm tra quyền truy cập Crisp...";
    const crispAccessGranted = await ensureCrispHostPermission();
    if (!crispAccessGranted) {
      showNotice(
        "summary",
        "Cần cấp quyền truy cập crisp.chat để đọc hội thoại. Extension chỉ đọc nội dung khi bạn chủ động bấm Tóm tắt."
      );
      return;
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.id) {
      showNotice("summary", "Không tìm thấy tab đang mở.");
      return;
    }

    // Không thể inject vào các trang nội bộ của trình duyệt / Chrome Web Store
    let activeUrl;
    try { activeUrl = new URL(tab.url); } catch { activeUrl = null; }
    if (!activeUrl || activeUrl.protocol !== "https:" || !/(^|\.)crisp\.chat$/i.test(activeUrl.hostname)) {
      showNotice("summary", "Vì lý do bảo mật, extension chỉ đọc hội thoại trên domain HTTPS thuộc crisp.chat.");
      return;
    }

    btn.textContent = "Đang tải lịch sử & đọc nội dung tab...";

    // BƯỚC 1: inject content.js vào TẤT CẢ frame của tab hiện tại (kể cả
    // iframe — vì khung chat của nhiều tool support nằm trong iframe riêng).
    // CHỈ xảy ra ngay tại đây, do người dùng chủ động bấm nút.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["content.js"],
    });

    // BƯỚC 2: gọi hàm trích xuất trong MỌI frame, rồi chọn ra frame có nội
    // dung tốt nhất (nhiều khả năng đó chính là khung chat thật).
    const frameResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => window.__extractSupportConversation ? window.__extractSupportConversation() : null,
    });

    const validResults = frameResults
      .map((r) => r.result)
      .filter((r) => r && !r.error);

    if (validResults.length === 0) {
      showNotice("summary", "Không đọc được nội dung hội thoại. Hãy chắc chắn trang Crisp đã tải xong rồi thử lại.");
      return;
    }

    // Chọn frame có textLength lớn nhất — đại diện cho nội dung hội thoại đầy đủ nhất
    const conversation = validResults.sort((a, b) => (b.textLength || 0) - (a.textLength || 0))[0];

    const { aiProvider = "openai" } = await chrome.storage.local.get("aiProvider");
    const providerLabel = aiProvider === "claude" ? "Claude" : "OpenAI";
    if (!confirm(`Chuẩn bị gửi tối đa ${conversation.textLength || 0} ký tự từ hội thoại này tới ${providerLabel} API sau khi che email/số điện thoại/token. Tiếp tục?`)) return;

    btn.textContent = `Đang tóm tắt (${providerLabel})...`;

    const lang = document.getElementById("langSelect").value;
    const replyLang = document.getElementById("replyLangSelect").value;

    const response = await chrome.runtime.sendMessage({
      type: "SUMMARIZE_CONVERSATION",
      payload: { conversation, lang, replyLang },
    });

    if (response.error) {
      showNotice("summary", response.error);
      return;
    }

    renderSummary(response.data, tab.url, conversation);
  } catch (err) {
    showNotice("summary", safeErrorMessage(err));
  } finally {
    setBusy(btn, false);
    btn.textContent = originalLabel;
  }
});

function renderSummary(data, sourceUrl, debugInfo) {
  document.getElementById("summaryResult").style.display = "block";
  document.getElementById("summaryText").textContent = data.summary;

  // Hiển thị nguồn đã đọc để agent xác minh đúng conversation (VD: đúng
  // "Sabine Schmid" chứ không phải hội thoại khác) trước khi tin tưởng tóm tắt.
  const debugEl = document.getElementById("debugInfo");
  if (debugEl) {
    const frameNote = debugInfo.isTopFrame ? "" : " (đọc từ iframe)";
    const reasonMap = {
      "reached-max-resolved-cycles": "đủ 2 mốc resolved",
      "no-more-history": "hết lịch sử",
      "max-iterations": "chạm giới hạn cuộn",
      "no-container": "không có khung cuộn",
    };
    const scrollNote = debugInfo.scrollInfo?.scrolled
      ? ` · đã cuộn ${debugInfo.scrollInfo.iterations} lần (${reasonMap[debugInfo.scrollInfo.stoppedReason] || debugInfo.scrollInfo.stoppedReason})`
      : "";
    debugEl.textContent = `Nguồn đã đọc: "${debugInfo.title || sourceUrl}"${frameNote} · ${debugInfo.messageCount} dòng${scrollNote} · ${debugInfo.method}`;
    debugEl.title = debugInfo.url;
  }

  const p = document.getElementById("priorityLabel");
  clearElement(p);
  p.append("Priority: ");
  const priority = document.createElement("span");
  priority.className = `priority-${["P1", "P2", "P3", "P4"].includes(data.priority) ? data.priority : "P4"}`;
  priority.textContent = data.priority;
  p.appendChild(priority);

  const tagsEl = document.getElementById("tagsContainer");
  clearElement(tagsEl);
  (data.tags || []).forEach((t) => {
    const span = document.createElement("span");
    span.className = "chip";
    span.textContent = t;
    tagsEl.appendChild(span);
  });

  const actionsEl = document.getElementById("suggestedActions");
  clearElement(actionsEl);

  const actions = [
    { label: "Theo dõi và đặt nhắc hội thoại", action: async () => {
      try {
        const result = await addIssue({ kind: "customer", sourceLink: sourceUrl, title: data.summary.slice(0, 80) });
        [...document.querySelectorAll(".tab-btn")].find((button) => button.dataset.tab === "customers").click();
        await openFollowUpEditor(result.issue);
      } catch (error) { showNotice("summary", safeErrorMessage(error)); }
    } },
    { label: "Thêm vào Crisp Issue", action: async () => {
      try {
        await addIssue({ sourceLink: sourceUrl, title: data.summary.slice(0, 80) });
        [...document.querySelectorAll(".tab-btn")].find((button) => button.dataset.tab === "issues").click();
      } catch (error) { showNotice("summary", safeErrorMessage(error)); }
    } },
    { label: `Soạn trả lời khách (${data.replyLang || "vi"})`, action: (evt) => draftReply(data, evt.currentTarget) },
  ];

  actions.forEach((a) => {
    const b = document.createElement("button");
    b.textContent = a.label;
    const arrow = document.createElement("span");
    arrow.textContent = "›";
    b.appendChild(arrow);
    b.addEventListener("click", a.action);
    actionsEl.appendChild(b);
  });

  // Fire-and-forget — không chờ Jira search xong mới hiện phần còn lại của tóm tắt.
  renderRelatedIssues(data.tags, data.summary, sourceUrl);

  // Ẩn khung gợi ý trả lời cũ (nếu có từ lần tóm tắt trước) khi tóm tắt mới
  document.getElementById("replyDraftSection").style.display = "none";
  // Ẩn gợi ý issue liên quan cũ — tránh hiện nhầm kết quả của lần tóm tắt trước
  // trong lúc chờ kết quả mới trả về.
  document.getElementById("relatedIssuesSection").style.display = "none";
}

async function renderRelatedIssues(tags, summaryText, sourceUrl) {
  const section = document.getElementById("relatedIssuesSection");
  const container = document.getElementById("relatedIssuesContainer");

  if (!tags || tags.length === 0) return;

  const response = await chrome.runtime.sendMessage({ type: "SEARCH_RELATED_ISSUES", payload: { tags, summaryText } });
  const results = response?.data?.results || [];
  if (results.length === 0) return; // không hiện "không tìm thấy gì" — tránh gây rối UI

  const trackedIssues = await getIssues();
  clearElement(container);

  results.forEach((result) => {
    const alreadyTracked = trackedIssues.some((issue) => issue.jiraLink === result.url);
    const shortTitle = result.title.length > 50 ? result.title.slice(0, 50) + "…" : result.title;

    const row = document.createElement("div");
    row.className = "jira-result-row";
    const description = document.createElement("span");
    description.className = "jira-result-description";
    description.append(`[${cleanText(result.statusName || "?", 100)}] `);
    description.appendChild(createExternalLink(cleanText(result.key, 64), result.url));
    description.append(`: ${cleanText(shortTitle, 80)}`);
    row.appendChild(description);

    if (alreadyTracked) {
      const span = document.createElement("span");
      span.className = "provider-badge";
      span.textContent = "Đã theo dõi";
      row.appendChild(span);
    } else {
      const btn = document.createElement("button");
      btn.className = "secondary compact-action";
      btn.textContent = "Thêm";
      btn.addEventListener("click", async () => {
        setBusy(btn, true);
        await addIssue({ title: result.title, jiraLink: result.url, sourceLink: sourceUrl });
        btn.textContent = "Đã thêm";
      });
      row.appendChild(btn);
    }

    container.appendChild(row);
  });

  section.style.display = "block";
}

// Giữ lại data gốc của lần tóm tắt gần nhất để nút "Tạo lại câu trả lời" có
// thể gửi lại đúng context, kèm agentHint bổ sung, mà không cần tóm tắt lại.
let lastSummaryData = null;

async function draftReply(data, btn) {
  lastSummaryData = data;
  const originalText = btn?.textContent;
  if (btn) { setBusy(btn, true); btn.textContent = "Đang soạn gợi ý..."; }

  try {
    const response = await chrome.runtime.sendMessage({ type: "DRAFT_REPLY", payload: data });
    if (response.error) {
      showNotice("summary", response.error);
      return;
    }

    // Hiển thị vào khung để agent REVIEW/CHỈNH SỬA trước, không tự copy ngay.
    const section = document.getElementById("replyDraftSection");
    const textarea = document.getElementById("replyDraftText");
    textarea.value = response.data.reply;
    section.style.display = "block";
    section.scrollIntoView({ behavior: "smooth", block: "nearest" });
    textarea.focus();
  } finally {
    if (btn) { setBusy(btn, false); btn.textContent = originalText; }
  }
}

document.getElementById("copyReplyBtn").addEventListener("click", async () => {
  const textarea = document.getElementById("replyDraftText");
  try { await navigator.clipboard.writeText(textarea.value); }
  catch (error) { showNotice("summary", safeErrorMessage(error)); return; }
  const btn = document.getElementById("copyReplyBtn");
  const original = btn.textContent;
  btn.textContent = "Đã copy";
  showNotice("summary", "Đã copy bản nháp vào clipboard.", "success");
  setTimeout(() => { btn.textContent = original; }, 1500);
});

document.getElementById("regenerateReplyBtn").addEventListener("click", async (e) => {
  if (!lastSummaryData) return;
  const btn = e.currentTarget;
  const hintValue = document.getElementById("replyHintInput").value.trim();

  const original = btn.textContent;
  setBusy(btn, true);
  btn.textContent = "Đang tạo lại...";

  try {
    const response = await chrome.runtime.sendMessage({
      type: "DRAFT_REPLY",
      payload: { ...lastSummaryData, agentHint: hintValue },
    });
    if (response.error) {
      showNotice("summary", response.error);
      return;
    }
    // Không xoá #replyHintInput — agent có thể bấm lại nhiều lần với ý bổ sung khác.
    document.getElementById("replyDraftText").value = response.data.reply;
  } finally {
    setBusy(btn, false);
    btn.textContent = original;
  }
});

// ---------- TAB 2: Issue Tracking ----------

document.getElementById("addCurrentBtn").addEventListener("click", async () => {
  if (!await ensureCrispHostPermission()) {
    showNotice("issues", "Bạn có thể dán link Crisp trong form Thêm thủ công nếu không cấp quyền đọc tab.");
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) throw new Error("Không đọc được link tab hiện tại. Hãy dán link Crisp vào form.");
  const sourceLink = normalizeCrispUrl(tab.url);
  await addIssue({ sourceLink, title: tab.title || "(chưa có tiêu đề — sửa thủ công)" });
});

document.getElementById("customerManualBtn").addEventListener("click", () => {
  document.getElementById("customerForm").style.display = "block";
  document.getElementById("customerLink").focus();
});
document.getElementById("customerCancelBtn").addEventListener("click", () => {
  document.getElementById("customerForm").style.display = "none";
  for (const id of ["customerLink", "customerTitle", "customerNote", "customerDue"]) document.getElementById(id).value = "";
});
document.getElementById("customerCurrentBtn").addEventListener("click", async () => {
  if (!await ensureCrispHostPermission()) { showNotice("customers", "Hãy dán link Crisp bằng nút Thêm link khách."); return; }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) throw new Error("Không đọc được link tab hiện tại.");
  const result = await addIssue({ kind: "customer", sourceLink: normalizeCrispUrl(tab.url), title: tab.title || "Khách cần hỏi thăm" });
  await openFollowUpEditor(result.issue);
});
document.getElementById("customerSaveBtn").addEventListener("click", async (event) => {
  const btn = event.currentTarget;
  setBusy(btn, true);
  try {
    const sourceLink = normalizeCrispUrl(document.getElementById("customerLink").value);
    if (!sourceLink) throw new Error("Nhập link hội thoại Crisp của khách.");
    const note = document.getElementById("customerNote").value;
    const due = document.getElementById("customerDue").value;
    if (due) SupportFollowUp.parseLocalInput(due);
    const result = await addIssue({ kind: "customer", sourceLink, note, title: document.getElementById("customerTitle").value || "Khách cần hỏi thăm" });
    if (due) await scheduleFollowUp(result.issue.id, due, note);
    document.getElementById("customerCancelBtn").click();
    if (result.duplicate && !due) await openFollowUpEditor(result.issue);
    await renderIssuesList();
  } catch (error) { showNotice("customers", safeErrorMessage(error)); }
  finally { setBusy(btn, false); }
});

document.getElementById("syncAllBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const original = btn.textContent;
  setBusy(btn, true);
  btn.textContent = "Đang đồng bộ...";
  try {
    await syncJiraStatuses();
  } finally {
    setBusy(btn, false);
    btn.textContent = original;
  }
});

document.getElementById("myUntrackedIssuesBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const original = btn.textContent;
  setBusy(btn, true);
  btn.textContent = "Đang tải...";

  try {
    const trackedJiraLinks = (await getIssues()).map((i) => i.jiraLink).filter(Boolean);
    const response = await chrome.runtime.sendMessage({ type: "GET_MY_UNTRACKED_ISSUES", payload: { trackedJiraLinks } });
    if (response?.data?.error) showNotice("issues", response.data.error);
    renderJiraSearchResults(response?.data?.results || []);
  } finally {
    setBusy(btn, false);
    btn.textContent = original;
  }
});

async function runKeywordSearch() {
  const input = document.getElementById("keywordSearchInput");
  const keyword = input.value.trim();
  if (!keyword) return;

  const btn = document.getElementById("keywordSearchBtn");
  const original = btn.textContent;
  setBusy(btn, true);
  btn.textContent = "Đang tìm...";

  try {
    const trackedJiraLinks = (await getIssues()).map((i) => i.jiraLink).filter(Boolean);
    const response = await chrome.runtime.sendMessage({ type: "SEARCH_JIRA_BY_KEYWORD", payload: { keyword, trackedJiraLinks } });
    if (response?.data?.error) showNotice("issues", response.data.error);
    renderJiraSearchResults(response?.data?.results || []);
  } finally {
    setBusy(btn, false);
    btn.textContent = original;
  }
}

document.getElementById("keywordSearchBtn").addEventListener("click", runKeywordSearch);
document.getElementById("keywordSearchInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") runKeywordSearch();
});

// Dùng chung cho cả "Issue tôi đang follow" và tìm theo từ khoá — cùng 1 khu
// vực hiển thị, cùng logic render/thêm issue, để không lặp code giữa 2 tính năng.
function renderJiraSearchResults(results) {
  const section = document.getElementById("jiraSearchSection");
  const container = document.getElementById("jiraSearchContainer");
  clearElement(container);

  if (results.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Không tìm thấy issue nào.";
    container.appendChild(empty);
  } else {
    results.forEach((result) => {
      const row = document.createElement("div");
      row.className = "jira-result-row";
      const description = document.createElement("span");
      description.className = "jira-result-description";
      description.append(`[${cleanText(result.statusName || "?", 100)}] `);
      description.appendChild(createExternalLink(cleanText(result.key, 64), result.url));
      description.append(`: ${cleanText(result.title, 500)}`);
      row.appendChild(description);

      const addBtn = document.createElement("button");
      addBtn.className = "secondary compact-action";
      addBtn.textContent = "Thêm";
      addBtn.addEventListener("click", async () => {
        setBusy(addBtn, true);
        await addIssue({ title: result.title, jiraLink: result.url, sourceLink: "" });
        addBtn.textContent = "Đã thêm";
      });
      row.appendChild(addBtn);
      container.appendChild(row);
    });
  }

  section.style.display = "block";
}

document.getElementById("jiraSearchCloseBtn").addEventListener("click", () => {
  document.getElementById("jiraSearchSection").style.display = "none";
  renderIssuesList();
});

// Đóng danh sách khi click ra ngoài — vẫn cập nhật danh sách chính để phản
// ánh những issue vừa được thêm liên tiếp trong lúc mở. Không đóng khi click
// vào chính các nút/ô mở ra khu vực này.
document.addEventListener("click", (e) => {
  const section = document.getElementById("jiraSearchSection");
  if (section.style.display === "none") return;
  const triggers = ["myUntrackedIssuesBtn", "keywordSearchBtn", "keywordSearchInput"].map((id) => document.getElementById(id));
  if (section.contains(e.target) || triggers.includes(e.target)) return;
  section.style.display = "none";
  renderIssuesList();
});

document.getElementById("toggleManualFormBtn").addEventListener("click", () => {
  const form = document.getElementById("manualForm");
  const isHidden = form.style.display === "none";
  form.style.display = isHidden ? "block" : "none";
  if (isHidden) document.getElementById("manualCrispLink").focus();
});

document.getElementById("manualCancelBtn").addEventListener("click", () => {
  document.getElementById("manualForm").style.display = "none";
  document.getElementById("manualCrispLink").value = "";
  document.getElementById("manualJiraLink").value = "";
  document.getElementById("manualNote").value = "";
});

document.getElementById("manualSaveBtn").addEventListener("click", async () => {
  let sourceLink = document.getElementById("manualCrispLink").value.trim();
  let jiraLink = document.getElementById("manualJiraLink").value.trim();

  if (!sourceLink && !jiraLink) {
    showNotice("issues", "Vui lòng nhập ít nhất một link Crisp hoặc Jira.");
    return;
  }

  // Tự nhận diện nếu 2 ô bị nhập NGƯỢC (VD: dán link Jira vào ô Crisp và
  // ngược lại — rất dễ xảy ra vì 2 ô trống trông giống nhau) và tự hoán đổi
  // lại, thay vì bắt lỗi "link không hợp lệ" một cách khó hiểu.
  const looksLikeJira = (v) => /atlassian\.net\/browse\//i.test(v);
  const looksLikeCrisp = (v) => /crisp\.chat/i.test(v);

  if (looksLikeJira(sourceLink) && looksLikeCrisp(jiraLink)) {
    [sourceLink, jiraLink] = [jiraLink, sourceLink];
    showNotice("issues", "Đã phát hiện hai link bị nhập ngược và tự hoán đổi trước khi lưu.", "success");
  }

  try {
    if (sourceLink) sourceLink = normalizeCrispUrl(sourceLink);
    if (jiraLink) jiraLink = await normalizeConfiguredJiraLink(jiraLink);
  } catch (error) {
    showNotice("issues", safeErrorMessage(error));
    return;
  }

  const btn = document.getElementById("manualSaveBtn");
  const originalLabel = btn.textContent;
  setBusy(btn, true);
  btn.textContent = "Đang lấy tiêu đề...";

  try {
    const { title, error } = await resolveIssueTitle({ sourceLink, jiraLink });
    if (error) {
      showNotice("issues", `Không tự lấy được tiêu đề: ${error}. Issue vẫn được lưu và có thể đồng bộ lại sau.`);
    }
    const result = await addIssue({ title, sourceLink, jiraLink, note: document.getElementById("manualNote").value });
    document.getElementById("manualCancelBtn").click(); // reset form + ẩn
    renderIssuesList();
    if (!error) showNotice("issues", result.duplicate ? "Link đã có trong danh sách. Sửa note/lịch trên item hiện có." : "Đã lưu vào danh sách theo dõi.", "success");
  } catch (error) {
    showNotice("issues", safeErrorMessage(error));
  } finally {
    setBusy(btn, false);
    btn.textContent = originalLabel;
  }
});

// Tự động xác định tiêu đề issue: ưu tiên lấy summary từ Jira (nếu có link
// Jira, dùng luôn Jira REST API đã tích hợp sẵn ở background.js — không cần
// thêm backend gì mới). Nếu không có link Jira, thử lấy title của tab Crisp
// đang mở khớp đúng link đó (nếu tab vẫn đang mở trong trình duyệt).
// Trả về { title, error } — error khác null nghĩa là có lỗi thật sự (VD:
// chưa cấu hình Jira, sai link, 401 Unauthorized...) cần báo cho agent biết,
// KHÔNG âm thầm nuốt lỗi như bản trước.
async function resolveIssueTitle({ sourceLink, jiraLink }) {
  if (jiraLink) {
    const res = await chrome.runtime.sendMessage({ type: "GET_JIRA_TITLE", payload: { jiraLink } });
    if (res?.data?.title) return { title: res.data.title, error: null };
    if (res?.error) return { title: "(chưa có tiêu đề — sửa thủ công)", error: res.error };
  }

  if (sourceLink) {
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab?.url === sourceLink && activeTab.title) return { title: cleanText(activeTab.title, 500), error: null };
    } catch (e) {
      /* ignore, dùng fallback bên dưới */
    }
  }

  return { title: "(chưa có tiêu đề — sửa thủ công)", error: null };
}

async function getIssues() {
  const issues = await issueCommand("GET_ISSUES");
  issueSnapshots.set(issues, structuredClone(issues));
  return issues;
}

async function saveIssues(issues) {
  const original = issueSnapshots.get(issues);
  if (!original) throw new Error("Thiếu snapshot để lưu an toàn.");
  const changes = [];
  for (const issue of issues) {
    const before = original.find((i) => i.id === issue.id);
    if (!before) continue;
    const patch = {};
    for (const key of Object.keys(issue)) if (JSON.stringify(issue[key]) !== JSON.stringify(before[key])) patch[key] = issue[key];
    if (Object.keys(patch).length) changes.push({ id: issue.id, patch, jiraLink: before.jiraLink });
  }
  const removed = original.filter((i) => !issues.some((current) => current.id === i.id)).map((i) => i.id);
  await issueCommand("PATCH_ISSUES", { changes, removed });
}

async function addIssue(partial) {
  const result = await issueCommand("ADD_ISSUE", partial);
  await renderIssuesList();
  showNotice(partial.kind === "customer" ? "customers" : "issues", result.duplicate ? "Link đã được theo dõi trong mục này." : "Đã lưu vào danh sách theo dõi.", "success");
  return result;
}

// Tính số ngày đã mở kể từ khi issue được tạo trên Jira (jiraCreatedAt).
// Trả về null nếu issue chưa từng sync với Jira nên chưa có mốc thời gian này.
function issueAgeDays(issue) {
  if (!issue.jiraCreatedAt) return null;
  return Math.floor((Date.now() - new Date(issue.jiraCreatedAt).getTime()) / (24 * 60 * 60 * 1000));
}

// Gọi GET_JIRA_STATUS cho 1 issue và cập nhật status/statusName/jiraSyncError/
// jiraCreatedAt ngay trên object issue truyền vào (không saveIssues — gọi nơi
// dùng tự lưu). Tách riêng để dùng chung giữa nút resync-issue và edit-jira.
async function syncIssueJiraStatus(target) {
  const statusRes = await chrome.runtime.sendMessage({ type: "GET_JIRA_STATUS", payload: { jiraLink: target.jiraLink } });
  if (statusRes?.data?.status) {
    target.status = statusRes.data.status;
    target.statusName = statusRes.data.statusName || null;
    target.jiraSyncError = null;
  } else if (statusRes?.error) {
    target.jiraSyncError = statusRes.error;
  }
  if (statusRes?.data?.created) target.jiraCreatedAt = statusRes.data.created;
}

function buildIssueCard(issue) {
  const card = document.createElement("div");
  card.className = "issue-card" + (issue.priority ? " issue-card-priority" : "");

  const statusClass = { todo: "status-todo", inprogress: "status-inprogress", done: "status-done" }[issue.status] || "status-todo";
  const statusLabel = cleanText(issue.statusName || { todo: "To Do", inprogress: "In Progress", done: "Done" }[issue.status] || issue.status, 100);
  const ageDays = issueAgeDays(issue);

  const header = document.createElement("div");
  header.className = "issue-header";
  const title = document.createElement("strong");
  title.className = "issue-title";
  title.textContent = issue.title === "(chưa có tiêu đề — sửa thủ công)" ? "Chưa có tiêu đề" : cleanText(issue.title, 500);
  const controls = document.createElement("span");
  controls.className = "issue-controls";
  const badge = document.createElement("span");
  badge.className = `status-badge ${statusClass}`;
  badge.textContent = statusLabel;
  if (issue.jiraLink) controls.appendChild(badge);

  const priorityLabel = document.createElement("label");
  priorityLabel.className = "check-control";
  priorityLabel.title = "Đánh dấu ưu tiên";
  const priorityCheckbox = document.createElement("input");
  priorityCheckbox.type = "checkbox";
  priorityCheckbox.className = "priority-checkbox";
  priorityCheckbox.dataset.id = issue.id;
  priorityCheckbox.checked = Boolean(issue.priority);
  priorityLabel.append(priorityCheckbox, " Ưu tiên");
  if (issue.jiraLink) {
    const resync = createSmallButton("Sync", "resync-issue", issue.id);
    resync.title = "Đồng bộ lại tiêu đề/status từ Jira";
    controls.appendChild(resync);
  }
  header.append(title, controls);
  card.appendChild(header);

  const meta = document.createElement("div");
  meta.className = "meta";
  if (issue.sourceLink) {
    meta.append(createExternalLink("Nguồn", issue.sourceLink), createSmallButton("Sửa", "edit-source", issue.id));
  } else {
    meta.appendChild(createSmallButton("Thêm link Crisp", "edit-source", issue.id));
  }
  meta.append(" · ");
  if (issue.jiraLink) {
    meta.append(createExternalLink("Jira", issue.jiraLink), createSmallButton("Sửa", "edit-jira", issue.id));
  } else {
    meta.appendChild(createSmallButton("Thêm link Jira", "edit-jira", issue.id));
  }
  meta.append(" · ", createSmallButton("Sửa tiêu đề", "edit-title", issue.id));
  card.appendChild(meta);
  if (issue.note) {
    const note = document.createElement("div");
    note.className = "follow-note";
    note.textContent = cleanText(issue.note, 2000);
    card.appendChild(note);
  }

  if (ageDays !== null && Number.isFinite(ageDays)) {
    const age = document.createElement("div");
    age.className = "issue-age";
    age.textContent = `Đã mở ${Math.max(0, ageDays)} ngày`;
    card.appendChild(age);
  }
  if (issue.jiraSyncError) {
    const error = document.createElement("div");
    error.className = "issue-error";
    error.textContent = `Lỗi đồng bộ Jira: ${cleanText(issue.jiraSyncError, 500)}`;
    card.appendChild(error);
  }
  if (issue.status === "done" && !issue.reportedToCustomer) {
    const reminder = document.createElement("div");
    reminder.className = "reminder-banner";
    reminder.textContent = `Jira đã ${statusLabel || "Done"}. Đã báo khách chưa?`;
    card.appendChild(reminder);
  }

  const footer = document.createElement("div");
  footer.className = "issue-footer";
  const reportedLabel = document.createElement("label");
  reportedLabel.className = "check-control";
  const reportedCheckbox = document.createElement("input");
  reportedCheckbox.type = "checkbox";
  reportedCheckbox.className = "mark-reported-checkbox";
  reportedCheckbox.dataset.id = issue.id;
  reportedCheckbox.checked = Boolean(issue.reportedToCustomer);
  reportedLabel.append(reportedCheckbox, " Đã báo khách");
  const flags = document.createElement("span");
  flags.className = "issue-flags";
  flags.append(priorityLabel, reportedLabel);
  const removeButton = createSmallButton("Xóa", "remove-issue danger-action", issue.id);
  footer.append(flags, removeButton);
  card.appendChild(footer);
  return card;
}

function buildCustomerCard(customer) {
  const card = document.createElement("div"); card.className = "issue-card customer-card";
  const title = document.createElement("strong"); title.className = "issue-title"; title.textContent = cleanText(customer.title, 500);
  card.appendChild(title);
  const meta = document.createElement("div"); meta.className = "meta";
  meta.appendChild(createExternalLink("Mở hội thoại Crisp", customer.sourceLink)); card.appendChild(meta);
  if (customer.note) {
    const note = document.createElement("div"); note.className = "follow-note"; note.textContent = cleanText(customer.note, 2000); card.appendChild(note);
  }
  const f = customer.followUp;
  if (f) {
    const schedule = document.createElement("div"); schedule.className = "follow-schedule";
    const formatted = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: f.timeZone || followTimeZone }).format(new Date(f.dueAt));
    schedule.textContent = f.state === "completed" ? `Đã hoàn tất follow up · ${formatted}` : f.state === "cancelled" ? "Đã hủy lịch nhắc" : `${f.dueAt <= Date.now() ? "Quá hạn" : "Nhắc vào"}: ${formatted} (${f.timeZone || followTimeZone})`;
    card.appendChild(schedule);
    if (f.lastError) { const error = document.createElement("div"); error.className = "issue-error"; error.textContent = `Chưa gửi được thông báo: ${cleanText(f.lastError, 500)}`; card.appendChild(error); }
  }
  const actions = document.createElement("div"); actions.className = "follow-actions";
  const buttons = [["Note / Lịch nhắc", "edit-follow-up"], ["Sửa tên", "customer-title"], ["Sửa link", "customer-source"]];
  if (f && ["scheduled", "due"].includes(f.state)) buttons.push(["Hoãn 1 giờ", "snooze-follow-up"], ["Hủy lịch", "cancel-follow-up"]);
  if (f?.state !== "completed") buttons.push(["Hoàn tất follow up", "complete-follow-up"]);
  buttons.push(["Xóa", "remove-customer"]);
  for (const [label, action] of buttons) {
    const button = createSmallButton(label, action, customer.id);
    button.addEventListener("click", async () => {
      setBusy(button, true);
      try {
        const all = await getIssues(); const current = all.find((i) => i.id === customer.id && i.kind === "customer");
        if (!current) throw new Error("Khách follow up đã bị xóa.");
        if (action === "edit-follow-up") await openFollowUpEditor(current);
        else if (action === "snooze-follow-up") await scheduleFollowUp(current.id, SupportFollowUp.localInput(Date.now() + 3_600_000), current.note || "");
        else if (["complete-follow-up", "cancel-follow-up"].includes(action)) await issueCommand("SET_FOLLOW_UP", { id: current.id, action: action === "complete-follow-up" ? "complete" : "cancel" });
        else {
          if (action === "remove-customer") all.splice(all.indexOf(current), 1);
          else {
            const value = prompt(action === "customer-title" ? "Tên khách / Tiêu đề:" : "Link hội thoại Crisp:", action === "customer-title" ? current.title : current.sourceLink);
            if (value === null) return;
            if (action === "customer-title") current.title = cleanText(value, 500) || "Khách cần hỏi thăm";
            else { current.sourceLink = normalizeCrispUrl(value); if (!current.sourceLink) throw new Error("Cần link Crisp cho khách follow up."); }
          }
          await saveIssues(all);
        }
        await renderIssuesList();
      } catch (error) { showNotice("customers", safeErrorMessage(error)); }
      finally { setBusy(button, false); }
    });
    actions.appendChild(button);
  }
  card.appendChild(actions);
  return card;
}

function renderCustomersList(customers) {
  const list = document.getElementById("customersList"); clearElement(list);
  document.getElementById("customersCount").textContent = String(customers.filter((i) => i.followUp?.state !== "completed").length);
  if (!customers.length) { const empty = document.createElement("div"); empty.className = "empty"; empty.textContent = "Chưa có khách cần hỏi thăm. Thêm link Crisp và note để bắt đầu."; list.appendChild(empty); return; }
  const labels = { overdue: "Quá hạn", today: "Hôm nay", upcoming: "Sắp tới", unscheduled: "Chưa đặt lịch", completed: "Hoàn tất" };
  for (const [key, label] of Object.entries(labels)) {
    const group = customers.filter((i) => SupportFollowUp.group(i) === key).sort((a, b) => (a.followUp?.dueAt || 0) - (b.followUp?.dueAt || 0));
    if (!group.length) continue;
    const section = document.createElement(key === "completed" ? "details" : "section");
    const heading = document.createElement(key === "completed" ? "summary" : "h3"); heading.className = "issue-section-heading"; heading.textContent = `${label} (${group.length})`;
    section.appendChild(heading); group.forEach((i) => section.appendChild(buildCustomerCard(i))); list.appendChild(section);
  }
}

// CHỈ đọc từ storage.local và render DOM — không gọi Jira API. Dùng cho mọi
// thao tác cục bộ (tick priority/đã báo khách, xoá, sửa tiêu đề, link jira
// thủ công) để không phải chờ đồng bộ lại toàn bộ issue mỗi lần bấm.
async function renderIssuesList() {
  const generation = ++issuesRenderGeneration;
  const all = await getIssues();
  if (generation !== issuesRenderGeneration) return;
  renderCustomersList(all.filter((i) => i.kind === "customer"));
  const issues = all.filter((i) => i.kind === "issue");
  const list = document.getElementById("issuesList");
  clearElement(list);
  const activeCount = issues.filter((issue) => !issue.reportedToCustomer).length;
  const count = document.getElementById("issuesCount");
  count.textContent = String(activeCount);
  count.setAttribute("aria-label", `${activeCount} issue đang xử lý`);

  if (issues.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Chưa có issue nào. Thêm tab hiện tại hoặc tìm issue Jira để bắt đầu theo dõi.";
    list.appendChild(empty);
    return;
  }

  const labels = { priority: "Ưu tiên", active: "Đang xử lý", completed: "Đã báo khách" };
  for (const [key, label] of Object.entries(labels)) {
    const group = issues.filter((i) => (i.reportedToCustomer ? "completed" : i.priority ? "priority" : "active") === key);
    if (!group.length) continue;
    group.sort((a, b) => Number(Boolean(b.priority)) - Number(Boolean(a.priority)) || (a.followUp?.dueAt || 0) - (b.followUp?.dueAt || 0));
    const container = key === "completed" ? document.createElement("details") : document.createElement("section");
    container.className = key === "completed" ? "reported-section" : "follow-group";
    const heading = document.createElement(key === "completed" ? "summary" : "h3");
    heading.className = "issue-section-heading";
    heading.textContent = `${label} (${group.length})`;
    container.appendChild(heading);
    group.forEach((issue) => container.appendChild(buildIssueCard(issue)));
    list.appendChild(container);
  }


  list.querySelectorAll(".resync-issue").forEach((b) =>
    b.addEventListener("click", async (e) => {
      const id = e.currentTarget.dataset.id;
      e.currentTarget.textContent = "…";
      const issues = await getIssues();
      const target = issues.find((i) => i.id === id);
      if (!target) return;

      // Tự sửa nếu issue này đã lỡ được lưu với 2 link bị NGƯỢC từ trước
      // (VD: jiraLink đang thực ra là link Crisp) — xảy ra với issue tạo
      // trước khi có auto-swap ở form thêm thủ công.
      const looksLikeJira = (v) => /atlassian\.net\/browse\//i.test(v || "");
      const looksLikeCrisp = (v) => /crisp\.chat/i.test(v || "");
      if (looksLikeCrisp(target.jiraLink) && looksLikeJira(target.sourceLink)) {
        [target.sourceLink, target.jiraLink] = [target.jiraLink, target.sourceLink];
      }

      // Đồng bộ status
      await syncIssueJiraStatus(target);

      // Nếu tiêu đề vẫn đang là placeholder, thử lấy lại luôn
      if (target.title === "(chưa có tiêu đề — sửa thủ công)") {
        const { title, error } = await resolveIssueTitle({ sourceLink: target.sourceLink, jiraLink: target.jiraLink });
        if (title && title !== "(chưa có tiêu đề — sửa thủ công)") target.title = title;
        if (error) target.jiraSyncError = error;
      }

      await saveIssues(issues);
      renderIssuesList();
    })
  );

  list.querySelectorAll(".edit-title").forEach((b) =>
    b.addEventListener("click", async (e) => {
      const id = e.currentTarget.dataset.id;
      const issues = await getIssues();
      const target = issues.find((i) => i.id === id);
      if (!target) return;
      const newTitle = prompt("Sửa tiêu đề issue:", target.title === "(chưa có tiêu đề — sửa thủ công)" ? "" : target.title);
      if (newTitle === null) return; // huỷ
      target.title = newTitle.trim() || "(chưa có tiêu đề — sửa thủ công)";
      await saveIssues(issues);
      renderIssuesList();
    })
  );

  list.querySelectorAll(".remove-issue").forEach((b) =>
    b.addEventListener("click", async (e) => {
      const issues = await getIssues();
      const index = issues.findIndex((i) => i.id === e.currentTarget.dataset.id);
      if (index !== -1) issues.splice(index, 1);
      await saveIssues(issues);
      renderIssuesList();
    })
  );

  // Checkbox đã báo khách — agent có thể tự tick/bỏ tick BẤT KỲ LÚC NÀO, không
  // chỉ khi banner nhắc xuất hiện (VD: agent đã báo trước cả khi Jira cập nhật status).
  list.querySelectorAll(".mark-reported-checkbox").forEach((cb) =>
    cb.addEventListener("change", async (e) => {
      const issues = await getIssues();
      const target = issues.find((i) => i.id === e.target.dataset.id);
      if (target) target.reportedToCustomer = e.target.checked;
      await saveIssues(issues);
      renderIssuesList();
    })
  );

  // Checkbox ưu tiên — tick/bỏ tick xong render lại ngay để card tự nhảy sang
  // đúng section (⭐ Ưu tiên / Khác) theo đúng trạng thái mới.
  list.querySelectorAll(".priority-checkbox").forEach((cb) =>
    cb.addEventListener("change", async (e) => {
      const issues = await getIssues();
      const target = issues.find((i) => i.id === e.target.dataset.id);
      if (target) target.priority = e.target.checked;
      await saveIssues(issues);
      renderIssuesList();
    })
  );

  // Sửa/thêm link Crisp — dùng chung 1 nút (chỉ khác label) cho cả 2 trường
  // hợp thêm lần đầu và sửa lại link đã có.
  list.querySelectorAll(".edit-source").forEach((b) =>
    b.addEventListener("click", async (e) => {
      const id = e.currentTarget.dataset.id;
      const issues = await getIssues();
      const target = issues.find((i) => i.id === id);
      if (!target) return;
      const newLink = prompt("Sửa link Crisp:", target.sourceLink || "");
      if (newLink === null) return; // huỷ
      try {
        target.sourceLink = newLink.trim() ? normalizeCrispUrl(newLink) : "";
      } catch (error) {
        showNotice("issues", safeErrorMessage(error));
        return;
      }
      await saveIssues(issues);
      renderIssuesList();
    })
  );

  // Sửa/thêm link Jira — dùng chung 1 nút, thay cho "link-jira" cũ (chỉ thêm
  // được lúc rỗng). Nếu đổi sang 1 link Jira mới khác link cũ, đồng bộ luôn
  // status/statusName thay vì đợi lần resync tiếp theo.
  list.querySelectorAll(".edit-jira").forEach((b) =>
    b.addEventListener("click", async (e) => {
      const id = e.currentTarget.dataset.id;
      const issues = await getIssues();
      const target = issues.find((i) => i.id === id);
      if (!target) return;
      const newLink = prompt("Sửa link Jira:", target.jiraLink || "");
      if (newLink === null) return; // huỷ
      let trimmed = "";
      try {
        trimmed = newLink.trim() ? await normalizeConfiguredJiraLink(newLink) : "";
      } catch (error) {
        showNotice("issues", safeErrorMessage(error));
        return;
      }
      const oldLink = target.jiraLink;
      target.jiraLink = trimmed;
      if (trimmed && trimmed !== oldLink) {
        await syncIssueJiraStatus(target);
      }
      await saveIssues(issues);
      renderIssuesList();
    })
  );
}

// Giới hạn số request Jira đồng thời để giảm nguy cơ rate limit.
async function syncJiraStatuses() {
  const issues = await getIssues();
  const pending = issues.filter((issue) => issue.kind === "issue" && issue.jiraLink);
  let cursor = 0;
  async function worker() {
    while (cursor < pending.length) {
      const issue = pending[cursor++];
      const res = await chrome.runtime.sendMessage({ type: "GET_JIRA_STATUS", payload: { jiraLink: issue.jiraLink } });
      if (res?.data?.status) {
        issue.status = res.data.status;
        if (res.data.statusName) issue.statusName = res.data.statusName; // tên thật trên Jira, VD: "Passed"
        issue.jiraSyncError = null;
      } else if (res?.error) {
        issue.jiraSyncError = res.error;
      } else if (res?.data?.status == null) {
        // Gọi API thành công nhưng không trích được status (VD: sai định dạng
        // link Jira nên không tách được issue key, hoặc issue không tồn tại)
        issue.jiraSyncError = "Không lấy được status. Kiểm tra lại link Jira có đúng dạng .../browse/PROJ-123 không.";
      }
      // Chỉ ghi đè khi có giá trị mới — không xoá mốc thời gian cũ nếu lần sync này lỗi.
      if (res?.data?.created) issue.jiraCreatedAt = res.data.created;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, () => worker()));

  await saveIssues(issues);
  await renderIssuesList();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.issues) renderIssuesList().catch((error) => showNotice("issues", safeErrorMessage(error)));
  if (changes.desktopReminders) refreshReminderPermission().catch(console.error);
});
chrome.permissions.onAdded.addListener(() => refreshReminderPermission().catch(console.error));
chrome.permissions.onRemoved.addListener(() => refreshReminderPermission().catch(console.error));
setInterval(() => renderIssuesList().catch(console.error), 60_000);
refreshReminderPermission().catch(console.error);
renderIssuesList().catch((error) => showNotice("issues", safeErrorMessage(error)));
