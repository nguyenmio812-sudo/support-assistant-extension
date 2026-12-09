// Browser smoke test only. Not referenced by manifest or production HTML.
(function () {
  const event = () => ({ listeners: [], addListener(fn) { this.listeners.push(fn); }, fire(...args) { this.listeners.forEach((fn) => fn(...args)); } });
  const data = JSON.parse(localStorage.getItem("follow-up-preview") || '{"issues":[],"issuesSchemaVersion":1}');
  const changed = event();
  const notifications = {};
  const alarms = new Map();
  let permission = false;
  const storage = {
    async get(keys) { return Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((key) => Object.hasOwn(data, key)).map((key) => [key, structuredClone(data[key])])); },
    async set(patch) {
      const changes = {};
      for (const [key, value] of Object.entries(patch)) changes[key] = { oldValue: structuredClone(data[key]), newValue: structuredClone(value) };
      Object.assign(data, structuredClone(patch)); localStorage.setItem("follow-up-preview", JSON.stringify(data));
      queueMicrotask(() => changed.fire(changes, "local"));
    },
    async remove() {},
  };
  window.chrome = {
    storage: { local: storage, sync: { async get() { return {}; }, async remove() {} }, onChanged: changed },
    permissions: { async contains() { return permission; }, async request() { permission = true; return true; }, onAdded: event(), onRemoved: event() },
    alarms: { async get(name) { return alarms.get(name); }, async create(name, info) { alarms.set(name, { scheduledTime: info.when, ...info }); }, async clear(name) { alarms.delete(name); } },
    notifications: { async getAll() { return notifications; }, async create(id, info) { notifications[id] = info; }, async clear(id) { delete notifications[id]; } },
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {} },
    tabs: { async query() { return [{ id: 1, url: "https://app.crisp.chat/website/demo/inbox/session_demo", title: "Hội thoại mẫu" }]; }, async create() {} },
    runtime: { async openOptionsPage() {} },
  };
  const store = createIssueStore(chrome, SupportAssistantCommon);
  const reminders = createReminders(chrome, store, SupportAssistantCommon);
  chrome.runtime.sendMessage = async (message) => {
    try {
      if (message.type === "REMINDERS_CHANGED") { await reminders.reconcile(); return { data: true }; }
      if (["GET_ISSUES", "ADD_ISSUE", "PATCH_ISSUES", "SET_FOLLOW_UP"].includes(message.type)) {
        const result = await store.command(message);
        if (message.type !== "GET_ISSUES") await reminders.reconcile();
        return { data: result };
      }
      return { data: { results: [] } };
    } catch (error) { return { error: error.message }; }
  };
})();
