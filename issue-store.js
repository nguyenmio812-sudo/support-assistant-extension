(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory;
  root.createIssueStore = factory;
})(globalThis, function (chrome, common, uuid = () => crypto.randomUUID(), now = () => Date.now()) {
  let queue = Promise.resolve();
  const fields = new Set(["title", "sourceLink", "jiraLink", "slackLink", "status", "statusName", "jiraSyncError", "jiraCreatedAt", "reportedToCustomer", "priority", "note"]);
  const jiraFields = new Set(["status", "statusName", "jiraSyncError", "jiraCreatedAt"]);
  function serialize(task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }
  async function read() {
    const local = await chrome.storage.local.get(["issues", "issuesSchemaVersion"]);
    if (local.issuesSchemaVersion === 2) return Array.isArray(local.issues) ? local.issues : [];
    let issues = local.issues;
    if (!Object.prototype.hasOwnProperty.call(local, "issues")) {
      const legacy = await chrome.storage.sync.get("issues");
      issues = legacy.issues;
    }
    issues = Array.isArray(issues) ? issues : [];
    const customerReminders = [];
    for (const issue of issues) {
      if (issue.kind) continue;
      issue.kind = issue.followUp && !issue.jiraLink ? "customer" : "issue";
      if (issue.kind === "issue" && issue.followUp && issue.sourceLink) {
        customerReminders.push({ ...issue, id: uuid(), kind: "customer", jiraLink: "", slackLink: "", status: "todo", statusName: null, jiraSyncError: null, jiraCreatedAt: null, reportedToCustomer: false });
        issue.followUp = null;
      }
    }
    issues.push(...customerReminders);
    await chrome.storage.local.set({ issues, issuesSchemaVersion: 2 });
    await chrome.storage.sync.remove("issues");
    return issues;
  }
  function normalizePatch(patch, config) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("Dữ liệu theo dõi không hợp lệ.");
    const result = {};
    for (const [key, value] of Object.entries(patch)) {
      if (!fields.has(key)) throw new Error("Trường theo dõi không được phép: " + key);
      if (key === "sourceLink") result[key] = common.normalizeCrispUrl(value);
      else if (key === "jiraLink") result[key] = value ? common.normalizeJiraIssueUrl(value, config.jiraBaseUrl) : "";
      else if (["priority", "reportedToCustomer"].includes(key)) result[key] = Boolean(value);
      else if (key === "status") {
        if (!["todo", "inprogress", "done"].includes(value)) throw new Error("Status không hợp lệ.");
        result[key] = value;
      } else result[key] = value == null ? null : common.cleanText(value, key === "note" ? 2000 : key.endsWith("Link") ? 2048 : 500);
    }
    return result;
  }
  async function command(message) {
    return serialize(async () => {
      const issues = await read();
      const cfg = await chrome.storage.local.get("jiraBaseUrl");
      const payload = message.payload || {};
      let result;
      if (message.type === "GET_ISSUES") return issues;
      if (message.type === "ADD_ISSUE") {
        const { kind = "issue", ...values } = payload;
        if (!["issue", "customer"].includes(kind)) throw new Error("Loại theo dõi không hợp lệ.");
        const partial = normalizePatch(values, cfg);
        if (kind === "customer" && (!partial.sourceLink || partial.jiraLink)) throw new Error("Follow up khách chỉ cần link Crisp, không dùng Jira.");
        if (!partial.sourceLink && !partial.jiraLink) throw new Error("Cần link Crisp hoặc Jira.");
        const existing = issues.find((i) => i.kind === kind && (partial.sourceLink ? i.sourceLink === partial.sourceLink : !i.sourceLink && i.jiraLink === partial.jiraLink));
        if (existing) return { issue: existing, duplicate: true };
        const issue = {
          id: uuid(), kind, title: "(chưa có tiêu đề)", sourceLink: "", jiraLink: "", slackLink: "",
          status: "todo", reminderSent: false, reportedToCustomer: false, priority: false,
          createdAt: now(), note: "", followUp: null, ...partial,
        };
        issues.unshift(issue);
        result = { issue, duplicate: false };
      } else if (message.type === "PATCH_ISSUES") {
        if (!Array.isArray(payload.changes) || !Array.isArray(payload.removed)) throw new Error("Patch không hợp lệ.");
        for (const change of payload.changes) {
          const issue = issues.find((i) => i.id === change.id);
          if (!issue) continue;
          const patch = normalizePatch(change.patch, cfg);
          if (issue.kind === "customer" && (patch.jiraLink || patch.slackLink)) throw new Error("Follow up khách không dùng link Jira/Slack.");
          if (change.jiraLink !== issue.jiraLink) for (const key of jiraFields) delete patch[key];
          if (patch.sourceLink && issues.some((i) => i.id !== issue.id && i.kind === issue.kind && i.sourceLink === patch.sourceLink)) throw new Error("Link Crisp đã được theo dõi trong mục này.");
          if (Object.prototype.hasOwnProperty.call(patch, "sourceLink") && patch.sourceLink !== issue.sourceLink && issue.followUp) {
            issue.followUp.state = "cancelled";
          }
          if (Object.prototype.hasOwnProperty.call(patch, "jiraLink") && patch.jiraLink !== issue.jiraLink) {
            issue.status = "todo"; issue.statusName = null; issue.jiraSyncError = null; issue.jiraCreatedAt = null;
          }
          Object.assign(issue, patch);
        }
        for (let i = issues.length - 1; i >= 0; i--) if (payload.removed.includes(issues[i].id)) issues.splice(i, 1);
      } else if (message.type === "SET_FOLLOW_UP") {
        const issue = issues.find((i) => i.id === payload.id);
        if (!issue) throw new Error("Hội thoại đã bị xóa.");
        if (issue.kind !== "customer") throw new Error("Đặt lịch hỏi thăm trong tab Follow up khách.");
        if (!issue.sourceLink) throw new Error("Thêm link Crisp trước khi đặt lịch follow up.");
        common.normalizeCrispUrl(issue.sourceLink);
        if (payload.action === "schedule") {
          if (!Number.isFinite(payload.dueAt) || !Number.isFinite(new Date(payload.dueAt).getTime()) || payload.dueAt <= now()) throw new Error("Chọn thời gian nhắc hợp lệ trong tương lai.");
          const timeZone = common.cleanText(payload.timeZone, 100);
          try { new Intl.DateTimeFormat("vi", { timeZone }).format(); } catch { throw new Error("Múi giờ không hợp lệ."); }
          issue.note = common.cleanText(payload.note, 2000);
          issue.followUp = { state: "scheduled", dueAt: payload.dueAt, timeZone, scheduleId: uuid(), sourceLink: issue.sourceLink, notifiedScheduleId: null, notifiedAt: null, completedAt: null, lastError: null };
        } else if (payload.action === "complete" && !issue.followUp) {
          issue.followUp = { state: "completed", dueAt: now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, scheduleId: uuid(), sourceLink: issue.sourceLink, notifiedScheduleId: null, notifiedAt: null, completedAt: now(), lastError: null };
        } else if (["complete", "cancel"].includes(payload.action) && issue.followUp) {
          issue.followUp.state = payload.action === "complete" ? "completed" : "cancelled";
          issue.followUp.completedAt = payload.action === "complete" ? now() : null;
        } else throw new Error("Thao tác lịch không hợp lệ.");
        result = issue;
      } else throw new Error("Command không hợp lệ.");
      await chrome.storage.local.set({ issues });
      return result;
    });
  }
  return { command, serialize, read };
});
