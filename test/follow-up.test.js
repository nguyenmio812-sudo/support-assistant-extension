const test = require("node:test");
const assert = require("node:assert/strict");
const common = require("../common.js");
const createStore = require("../issue-store.js");
const createReminders = require("../reminders.js");
const dates = require("../follow-up.js");
const fs = require("node:fs");
const vm = require("node:vm");

function setup(initial = {}, legacy = {}) {
  const data = structuredClone(initial);
  const sync = structuredClone(legacy);
  const alarms = new Map();
  const notifications = {};
  const deliveries = [];
  const tabs = [];
  let clock = Date.parse("2026-10-02T02:00:00Z");
  let permission = true;
  let failNotification = false;
  let counter = 0;
  const storage = (object) => ({
    async get(keys) { return Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((key) => Object.hasOwn(object, key)).map((key) => [key, structuredClone(object[key])])); },
    async set(patch) { Object.assign(object, structuredClone(patch)); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) delete object[key]; },
  });
  const chrome = {
    storage: { local: storage(data), sync: storage(sync) },
    permissions: { async contains() { return permission; } },
    alarms: {
      async get(name) { return alarms.get(name); },
      async create(name, info) { alarms.set(name, { scheduledTime: info.when, ...info }); },
      async clear(name) { alarms.delete(name); },
    },
    notifications: {
      async getAll() { return { ...notifications }; },
      async clear(id) { delete notifications[id]; },
      async create(id, info) { if (failNotification) throw new Error("OS unavailable"); notifications[id] = info; deliveries.push({ id, info }); },
    },
    action: { async setBadgeText({ text }) { chrome.badge = text; }, async setBadgeBackgroundColor() {} },
    tabs: { async create(tab) { tabs.push(tab); } },
  };
  const store = createStore(chrome, common, () => `uuid-${++counter}`, () => clock);
  const reminders = createReminders(chrome, store, common, () => clock);
  return { data, sync, chrome, store, reminders, alarms, deliveries, tabs, notifications,
    now: () => clock, advance: (ms) => { clock += ms; }, permission: (value) => { permission = value; }, fail: (value) => { failNotification = value; } };
}
const crisp = "https://app.crisp.chat/website/test/inbox/session_test#conversation";
const jira = "https://team.atlassian.net/browse/ABC-1";
async function add(s, payload = {}) { return (await s.store.command({ type: "ADD_ISSUE", payload: { title: "Follow test", sourceLink: crisp, kind: payload.jiraLink ? "issue" : "customer", ...payload } })).issue; }
async function schedule(s, id, delay = 60_000) { return s.store.command({ type: "SET_FOLLOW_UP", payload: { id, action: "schedule", dueAt: s.now() + delay, timeZone: "Asia/Bangkok", note: "Chờ khách xác nhận\nKiểm tra ngày mai" } }); }
async function patch(s, id, values, oldLink = "") { return s.store.command({ type: "PATCH_ISSUES", payload: { changes: [{ id, patch: values, jiraLink: oldLink }], removed: [] } }); }

test("reload migration preserves fields/notes and an empty local list never resurrects legacy issues", async () => {
  const old = [{ id: "old", title: "Existing", sourceLink: crisp, reportedToCustomer: true, note: "old note" }];
  const s = setup({}, { issues: old });
  assert.deepEqual(await s.store.command({ type: "GET_ISSUES" }), old.map((i) => ({ ...i, kind: "issue" })));
  assert.equal(s.data.issuesSchemaVersion, 2);
  assert.equal(s.sync.issues, undefined);
  await s.store.command({ type: "PATCH_ISSUES", payload: { changes: [], removed: ["old"] } });
  s.sync.issues = old;
  assert.deepEqual(await s.store.command({ type: "GET_ISSUES" }), []);
  const empty = setup({ issues: [] }, { issues: old });
  assert.deepEqual(await empty.store.command({ type: "GET_ISSUES" }), []);
});

test("simultaneous add commands dedupe Crisp and preserve conversation fragment", async () => {
  const s = setup();
  const results = await Promise.all([add(s), add(s)]);
  assert.equal(results[0].id, results[1].id);
  assert.equal(s.data.issues.length, 1);
  assert.equal(s.data.issues[0].sourceLink, crisp);
  await assert.rejects(add(s, { sourceLink: "https://example.com" }), /crisp/);
  await assert.rejects(add(s, { followUp: { state: "scheduled" } }), /Trường/);
});

test("same Crisp link has independent customer and issue records and dedupe stays within its kind", async () => {
  const s = setup();
  const issue = await add(s, { kind: "issue", note: "Issue note" });
  const customer = await add(s, { kind: "customer", note: "Customer note" });
  assert.notEqual(issue.id, customer.id);
  assert.equal((await add(s, { kind: "issue" })).id, issue.id);
  assert.equal((await add(s, { kind: "customer" })).id, customer.id);
  assert.equal(s.data.issues.length, 2);
  await assert.rejects(schedule(s, issue.id), /Follow up khách/);
  await patch(s, customer.id, { note: "Updated customer note" });
  await s.store.command({ type: "SET_FOLLOW_UP", payload: { id: customer.id, action: "complete" } });
  assert.equal(s.data.issues.find((i) => i.id === issue.id).note, "Issue note");
  assert.equal(s.data.issues.find((i) => i.id === issue.id).reportedToCustomer, false);
  await s.store.command({ type: "PATCH_ISSUES", payload: { changes: [], removed: [customer.id] } });
  assert.equal(s.data.issues[0].id, issue.id);
});

test("migration splits an old Jira reminder without losing issue fields or schedule and runs once", async () => {
  const followUp = { state: "scheduled", dueAt: Date.now() + 3_600_000, timeZone: "Asia/Bangkok", scheduleId: "old-schedule", sourceLink: crisp, notifiedScheduleId: null };
  const s = setup({ issuesSchemaVersion: 1, issues: [{ id: "old-issue", sourceLink: crisp, jiraLink: jira, status: "done", reportedToCustomer: true, note: "Keep note", followUp }] });
  const migrated = await s.store.command({ type: "GET_ISSUES" });
  assert.equal(migrated.length, 2);
  const issue = migrated.find((i) => i.kind === "issue");
  const customer = migrated.find((i) => i.kind === "customer");
  assert.equal(issue.id, "old-issue"); assert.equal(issue.jiraLink, jira); assert.equal(issue.status, "done"); assert.equal(issue.reportedToCustomer, true); assert.equal(issue.followUp, null);
  assert.equal(customer.note, "Keep note"); assert.equal(customer.jiraLink, ""); assert.deepEqual(customer.followUp, followUp);
  assert.equal((await s.store.command({ type: "GET_ISSUES" })).length, 2);
  const standalone = setup({ issuesSchemaVersion: 1, issues: [{ id: "old-customer", sourceLink: crisp, followUp }] });
  assert.equal((await standalone.store.command({ type: "GET_ISSUES" }))[0].kind, "customer");
});

test("late Jira patch preserves new checkbox, note, schedule and added items", async () => {
  const s = setup({ jiraBaseUrl: "https://team.atlassian.net" });
  const i = await add(s, { jiraLink: jira });
  await patch(s, i.id, { reportedToCustomer: true, note: "Latest" }, jira);
  const second = await add(s);
  const scheduled = await schedule(s, second.id);
  await patch(s, i.id, { status: "done", statusName: "Passed" }, jira);
  const result = s.data.issues.find((item) => item.id === i.id);
  assert.equal(result.reportedToCustomer, true);
  assert.equal(result.note, "Latest");
  assert.equal(s.data.issues.find((item) => item.id === second.id).followUp.scheduleId, scheduled.followUp.scheduleId);
  assert.equal(s.data.issues.some((item) => item.id === second.id), true);
  await s.store.command({ type: "PATCH_ISSUES", payload: { changes: [], removed: [i.id] } });
  await patch(s, i.id, { status: "done" }, jira);
  assert.equal(s.data.issues.some((item) => item.id === i.id), false);
});

test("late status for replaced Jira link is ignored and clearing Jira clears stale fields", async () => {
  const s = setup({ jiraBaseUrl: "https://team.atlassian.net" });
  const i = await add(s, { jiraLink: jira });
  await patch(s, i.id, { jiraLink: "https://team.atlassian.net/browse/ABC-2" }, jira);
  await patch(s, i.id, { status: "done", statusName: "Passed" }, jira);
  assert.equal(s.data.issues[0].status, "todo");
  await patch(s, i.id, { jiraLink: "" }, "https://team.atlassian.net/browse/ABC-2");
  assert.equal(s.data.issues[0].statusName, null);
});

test("due reminder sends once, hides customer notes and click only opens conversation", async () => {
  const s = setup({ desktopReminders: true });
  const i = await add(s);
  await schedule(s, i.id);
  await s.reminders.reconcile();
  assert.equal(s.alarms.get(s.reminders.NEXT).scheduledTime, s.now() + 60_000);
  s.advance(60_000);
  await Promise.all([s.reminders.reconcile(), s.reminders.reconcile()]);
  assert.equal(s.deliveries.length, 1);
  assert.equal(s.chrome.badge, "1");
  assert.equal(s.deliveries[0].info.message.includes("Chờ khách"), false);
  await s.reminders.openNotification(s.deliveries[0].id);
  assert.deepEqual(s.tabs, [{ url: crisp }]);
  assert.equal(s.data.issues[0].followUp.state, "due");
});

test("snooze creates a fresh schedule; complete stops reminders independently of reported checkbox", async () => {
  const s = setup({ desktopReminders: true });
  const i = await add(s);
  const first = await schedule(s, i.id);
  await patch(s, i.id, { reportedToCustomer: true });
  s.advance(60_000); await s.reminders.reconcile();
  assert.equal(s.deliveries.length, 1);
  const oldId = s.deliveries[0].id;
  const second = await schedule(s, i.id);
  assert.notEqual(first.followUp.scheduleId, second.followUp.scheduleId);
  await s.reminders.reconcile();
  assert.equal(s.notifications[oldId], undefined);
  await s.reminders.openNotification(oldId);
  assert.equal(s.tabs.length, 0);
  s.advance(60_000); await s.reminders.reconcile();
  assert.equal(s.deliveries.length, 2);
  await s.store.command({ type: "SET_FOLLOW_UP", payload: { id: i.id, action: "complete" } });
  await s.reminders.reconcile();
  assert.equal(s.chrome.badge, "");
  assert.equal(Object.keys(s.notifications).length, 0);
});

test("browser restart rebuilds alarms and notifies overdue items without an open panel", async () => {
  const s = setup({ desktopReminders: true });
  const i = await add(s); await schedule(s, i.id);
  await s.reminders.reconcile(); s.alarms.clear();
  await s.reminders.reconcile();
  assert.ok(s.alarms.has(s.reminders.NEXT));
  s.alarms.clear(); s.advance(120_000);
  const restartedStore = createStore(s.chrome, common);
  const restarted = createReminders(s.chrome, restartedStore, common, s.now);
  await restarted.reconcile();
  assert.equal(s.deliveries.length, 1);
  assert.ok(s.alarms.has(s.reminders.WATCHDOG));
});

test("denied desktop permission retains due state and badge; grant delivers pending reminder", async () => {
  const s = setup({ desktopReminders: true }); s.permission(false);
  const i = await add(s); await schedule(s, i.id); s.advance(60_000);
  await s.reminders.reconcile();
  assert.equal(s.deliveries.length, 0);
  assert.equal(s.chrome.badge, "1");
  assert.equal(s.data.issues[0].followUp.notifiedAt, null);
  s.permission(true); await s.reminders.reconcile();
  assert.equal(s.deliveries.length, 1);
});

test("notification failure retries with backoff and never records false success", async () => {
  const s = setup({ desktopReminders: true }); const i = await add(s);
  await schedule(s, i.id); s.advance(60_000); s.fail(true);
  await s.reminders.reconcile();
  assert.equal(s.data.issues[0].followUp.notifiedAt, null);
  assert.match(s.data.issues[0].followUp.lastError, /OS unavailable/);
  s.fail(false); await s.reminders.reconcile(); assert.equal(s.deliveries.length, 0);
  s.advance(300_000); await s.reminders.reconcile(); assert.equal(s.deliveries.length, 1);
});

test("changing source link cancels existing schedule and never opens old notification", async () => {
  const s = setup({ desktopReminders: true }); const i = await add(s);
  await schedule(s, i.id); s.advance(60_000); await s.reminders.reconcile();
  const oldId = s.deliveries[0].id;
  await patch(s, i.id, { sourceLink: crisp + "-changed" });
  await s.reminders.reconcile(); await s.reminders.openNotification(oldId);
  assert.equal(s.tabs.length, 0);
  assert.equal(s.data.issues[0].followUp.state, "cancelled");
});

test("schedule validation rejects past, invalid timezone and Jira-only follow up", async () => {
  const s = setup({ jiraBaseUrl: "https://team.atlassian.net" }); const i = await add(s);
  await assert.rejects(schedule(s, i.id, -100), /tương lai/);
  await assert.rejects(schedule(s, i.id, 1e20), /hợp lệ/);
  await assert.rejects(s.store.command({ type: "SET_FOLLOW_UP", payload: { id: i.id, action: "schedule", dueAt: s.now() + 60_000, timeZone: "invalid" } }), /Múi giờ/);
  const j = await add(s, { sourceLink: "", jiraLink: jira });
  await assert.rejects(schedule(s, j.id), /Follow up khách/);
});

test("cancel or delete before a deadline prevents notification delivery", async () => {
  for (const action of ["cancel", "delete"]) {
    const s = setup({ desktopReminders: true }); const i = await add(s);
    await schedule(s, i.id);
    if (action === "cancel") await s.store.command({ type: "SET_FOLLOW_UP", payload: { id: i.id, action } });
    else await s.store.command({ type: "PATCH_ISSUES", payload: { changes: [], removed: [i.id] } });
    s.advance(60_000); await s.reminders.reconcile();
    assert.equal(s.deliveries.length, 0);
    assert.equal(s.chrome.badge, "");
  }
});

test("local date input validates calendar dates and grouping is independent of Jira reported flag", () => {
  const future = new Date(2026, 9, 3, 9, 0).getTime();
  assert.equal(dates.parseLocalInput(dates.localInput(future), future - 60_000), future);
  assert.throws(() => dates.parseLocalInput("2026-02-30T09:00", 0), /hợp lệ/);
  assert.throws(() => dates.parseLocalInput("", 0), /hợp lệ/);
  assert.equal(dates.group({ reportedToCustomer: true, followUp: { state: "due", dueAt: 1 } }, future), "overdue");
  assert.equal(dates.group({ followUp: { state: "completed", dueAt: 1 } }, future), "completed");
});

test("MV3 worker boots without optional notifications API and routes commands from its own extension", async () => {
  const s = setup(); s.permission(false);
  const event = () => ({ listeners: [], addListener(fn) { this.listeners.push(fn); } });
  s.chrome.sidePanel = { async setPanelBehavior() {} };
  s.chrome.runtime = { id: "internal-test", onMessage: event(), onStartup: event(), onInstalled: event() };
  s.chrome.permissions.onAdded = event(); s.chrome.permissions.onRemoved = event();
  s.chrome.alarms.onAlarm = event();
  delete s.chrome.notifications;
  const context = vm.createContext({ chrome: s.chrome, console, URL, Intl, Date, crypto: require("node:crypto"), structuredClone });
  context.importScripts = (...files) => files.forEach((file) => vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file }));
  vm.runInContext(fs.readFileSync("background.js", "utf8"), context, { filename: "background.js" });
  const handler = s.chrome.runtime.onMessage.listeners[0];
  const response = await new Promise((resolve) => handler({ type: "ADD_ISSUE", payload: { title: "From worker", sourceLink: crisp, note: "Worker note" } }, { id: "internal-test" }, resolve));
  assert.equal(response.data.issue.note, "Worker note");
  assert.ok(s.alarms.has("follow-up-watchdog"));
  const blocked = await new Promise((resolve) => handler({ type: "GET_ISSUES" }, { id: "outside" }, resolve));
  assert.match(blocked.error, /Nguồn message/);
});
