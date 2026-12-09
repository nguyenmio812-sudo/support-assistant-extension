// Execute production UI handlers against a small DOM and synthetic Chrome APIs.
// This checks wiring/data flows; it does not replace browser layout/OS tests.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");

class Element {
  constructor(tag = "div") { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = {}; this.dataset = {}; this.value = ""; this.className = ""; this.events = {}; this.text = ""; }
  get classList() { return { contains: (v) => this.className.split(" ").includes(v), add: (v) => { if (!this.classList.contains(v)) this.className += " " + v; }, remove: (v) => { this.className = this.className.split(" ").filter((c) => c !== v).join(" "); } }; }
  get textContent() { return this.text + this.children.map((c) => typeof c === "string" ? c : c.textContent).join(""); }
  set textContent(v) { this.text = String(v); this.children = []; }
  get firstChild() { return this.children[0]; }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.children.push(child); return child; }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  removeAttribute(key) { delete this.attrs[key]; }
  addEventListener(type, fn) { (this.events[type] ||= []).push(fn); }
  async click() { for (const fn of this.events.click || []) await fn({ currentTarget: this, target: this }); }
  focus() {}
  scrollIntoView() {}
  contains(child) { return this === child || this.children.some((c) => typeof c !== "string" && c.contains(child)); }
  querySelectorAll(selector) {
    const classes = selector.split(",").map((s) => s.trim().slice(1));
    const found = [];
    for (const child of this.children) {
      if (typeof child === "string") continue;
      if (classes.some((c) => child.classList.contains(c))) found.push(child);
      found.push(...child.querySelectorAll(selector));
    }
    return found;
  }
}
function page(memory = new Map()) {
  const root = new Element(); const ids = {};
  const html = fs.readFileSync("sidepanel.html", "utf8");
  for (const match of html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
    const el = new Element(match[1]);
    for (const attr of match[2].matchAll(/([\w-]+)="([^"]*)"/g)) {
      el.attrs[attr[1]] = attr[2];
      if (attr[1] === "id") ids[attr[2]] = el;
      if (attr[1] === "class") el.className = attr[2];
      if (attr[1] === "style") el.style.display = "none";
      if (attr[1].startsWith("data-")) el.dataset[attr[1].slice(5)] = attr[2];
    }
    root.appendChild(el);
  }
  const context = vm.createContext({
    document: { getElementById: (id) => ids[id], createElement: (tag) => new Element(tag), querySelectorAll: (selector) => root.querySelectorAll(selector), addEventListener() {} },
    localStorage: { getItem: (key) => memory.get(key), setItem: (key, value) => memory.set(key, value) },
    URL, Intl, Date, crypto, structuredClone, queueMicrotask, console,
    setInterval() {}, setTimeout, navigator: { clipboard: { async writeText() {} } },
    addEventListener() {}, confirm: () => false, prompt: () => null,
  });
  context.window = context;
  for (const file of ["common.js", "issue-store.js", "reminders.js", "scripts/fixtures/mock-chrome.js", "follow-up.js", "sidepanel.js"]) vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  const flush = async () => { await context.chrome.runtime.sendMessage({ type: "GET_ISSUES" }); await vm.runInContext("renderIssuesList()", context); };
  return { ids, context, flush, memory };
}

test("UI saves manual note, schedules, snoozes, completes and preserves records across reload", async () => {
  const p = page(); await p.flush();
  p.ids.customerLink.value = "https://app.crisp.chat/website/demo/inbox/session_ui";
  p.ids.customerNote.value = "Kiểm tra tiến độ\nChờ xác nhận";
  await p.ids.customerSaveBtn.click(); await p.flush();
  assert.match(p.ids.customersList.textContent, /Kiểm tra tiến độ/);
  await p.ids.customersList.querySelectorAll(".edit-follow-up")[0].click();
  assert.equal(p.ids.followUpNote.value, "Kiểm tra tiến độ\nChờ xác nhận");
  await p.ids.followUpHourBtn.click(); await p.ids.followUpSaveBtn.click(); await p.flush();
  let records = (await p.context.chrome.runtime.sendMessage({ type: "GET_ISSUES" })).data;
  const scheduleId = records[0].followUp.scheduleId;
  assert.equal(records[0].followUp.state, "scheduled");
  assert.match(p.ids.customersList.textContent, /Nhắc vào/);
  await p.ids.customersList.querySelectorAll(".snooze-follow-up")[0].click(); await p.flush();
  records = (await p.context.chrome.runtime.sendMessage({ type: "GET_ISSUES" })).data;
  assert.notEqual(records[0].followUp.scheduleId, scheduleId);
  await p.ids.customersList.querySelectorAll(".complete-follow-up")[0].click(); await p.flush();
  assert.match(p.ids.customersList.textContent, /Đã hoàn tất follow up/);
  const reloaded = page(p.memory); await reloaded.flush();
  assert.match(reloaded.ids.customersList.textContent, /Kiểm tra tiến độ/);
  assert.match(reloaded.ids.customersList.textContent, /Đã hoàn tất follow up/);
});

test("UI note-only save retains schedule and removing a card does not resurrect it", async () => {
  const p = page(); await p.flush(); await p.ids.customerCurrentBtn.click();
  p.ids.followUpNote.value = "Initial";
  await p.ids.followUpHourBtn.click(); await p.ids.followUpSaveBtn.click(); await p.flush();
  const before = (await p.context.chrome.runtime.sendMessage({ type: "GET_ISSUES" })).data[0];
  await p.ids.customersList.querySelectorAll(".edit-follow-up")[0].click();
  p.ids.followUpNote.value = "Updated note";
  await p.ids.followUpNoteOnlyBtn.click(); await p.flush();
  const after = (await p.context.chrome.runtime.sendMessage({ type: "GET_ISSUES" })).data[0];
  assert.equal(after.followUp.scheduleId, before.followUp.scheduleId);
  assert.equal(after.note, "Updated note");
  await p.ids.customersList.querySelectorAll(".remove-customer")[0].click(); await p.flush();
  const reloaded = page(p.memory); await reloaded.flush();
  assert.equal((await reloaded.context.chrome.runtime.sendMessage({ type: "GET_ISSUES" })).data.length, 0);
});

test("enabling after permission revocation enables desktop instead of toggling it off", async () => {
  const memory = new Map([["follow-up-preview", JSON.stringify({ issues: [], issuesSchemaVersion: 1, desktopReminders: true })]]);
  const p = page(memory); await p.flush();
  assert.equal(p.ids.enableRemindersBtn.dataset.enabled, "false");
  await p.ids.enableRemindersBtn.click(); await p.flush();
  assert.equal(p.ids.enableRemindersBtn.dataset.enabled, "true");
  await p.ids.enableRemindersBtn.click(); await p.flush();
  assert.equal(p.ids.enableRemindersBtn.dataset.enabled, "false");
});

test("separate tabs show independent same-link records with no Jira controls in customer cards", async () => {
  const p = page(); await p.flush();
  await p.ids.addCurrentBtn.click(); await p.ids.customerCurrentBtn.click();
  p.ids.followUpNote.value = "Hỏi thăm khách riêng";
  await p.ids.followUpHourBtn.click(); await p.ids.followUpSaveBtn.click(); await p.flush();
  assert.equal(p.ids.issuesCount.textContent, "1"); assert.equal(p.ids.customersCount.textContent, "1");
  assert.match(p.ids.issuesList.textContent, /Đang xử lý/);
  assert.doesNotMatch(p.ids.issuesList.textContent, /Hỏi thăm khách riêng|Note \/ Lịch nhắc|Chưa đặt lịch/);
  assert.match(p.ids.customersList.textContent, /Hỏi thăm khách riêng/);
  assert.doesNotMatch(p.ids.customersList.textContent, /Jira|Đã báo khách|Sync/);
  assert.equal(p.ids.customersList.querySelectorAll(".mark-reported-checkbox, .edit-jira").length, 0);
  await p.ids.issuesList.querySelectorAll(".remove-issue")[0].click(); await p.flush();
  assert.equal(p.ids.issuesCount.textContent, "0"); assert.equal(p.ids.customersCount.textContent, "1");
  assert.match(p.ids.customersList.textContent, /Hỏi thăm khách riêng/);
  const reload = page(p.memory); await reload.flush();
  assert.equal(reload.ids.issuesCount.textContent, "0"); assert.equal(reload.ids.customersCount.textContent, "1");
});
