(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory;
  root.createReminders = factory;
})(globalThis, function (chrome, store, common, now = () => Date.now()) {
  const NEXT = "follow-up-next";
  const WATCHDOG = "follow-up-watchdog";
  const active = (f) => f && ["scheduled", "due"].includes(f.state);
  const customerActive = (i) => i.kind === "customer" && active(i.followUp);
  const notificationId = (i) => `follow-up:${i.id}:${i.followUp.scheduleId}`;
  async function reconcile() {
    return store.serialize(async () => {
      const issues = await store.read();
      const permitted = await chrome.permissions.contains({ permissions: ["notifications"] });
      const settings = await chrome.storage.local.get("desktopReminders");
      const enabled = permitted && settings.desktopReminders === true;
      let changed = false;
      const currentIds = new Set(issues.filter(customerActive).map(notificationId));
      if (permitted) {
        const notifications = await chrome.notifications.getAll();
        for (const id of Object.keys(notifications)) if (id.startsWith("follow-up:") && !currentIds.has(id)) await chrome.notifications.clear(id);
      }
      for (const issue of issues) {
        const f = issue.followUp;
        if (!customerActive(issue) || f.dueAt > now()) continue;
        if (f.state !== "due") { f.state = "due"; changed = true; }
        if (!enabled || f.notifiedScheduleId === f.scheduleId || (f.retryAt && f.retryAt > now())) continue;
        try {
          await chrome.notifications.create(notificationId(issue), {
            type: "basic", iconUrl: "icons/icon128.png", title: "Nhắc follow up",
            message: "Bạn có hội thoại Crisp cần follow up. Bấm để mở hội thoại.",
          });
          f.notifiedScheduleId = f.scheduleId; f.notifiedAt = now(); f.lastError = null; f.retryAt = null;
        } catch (error) { f.lastError = common.safeErrorMessage(error); f.retryAt = now() + 5 * 60_000; }
        changed = true;
      }
      if (changed) await chrome.storage.local.set({ issues });
      const due = issues.filter((i) => customerActive(i) && i.followUp.dueAt <= now()).length;
      await chrome.action.setBadgeText({ text: due ? String(due) : "" });
      await chrome.action.setBadgeBackgroundColor({ color: "#b42318" });
      const future = issues.filter((i) => customerActive(i) && i.followUp.dueAt > now()).map((i) => i.followUp.dueAt);
      const next = future.length ? Math.min(...future) : null;
      const alarm = await chrome.alarms.get(NEXT);
      if (next && (!alarm || alarm.scheduledTime !== next)) await chrome.alarms.create(NEXT, { when: next });
      if (!next && alarm) await chrome.alarms.clear(NEXT);
      if (!await chrome.alarms.get(WATCHDOG)) await chrome.alarms.create(WATCHDOG, { periodInMinutes: 5 });
    });
  }
  async function openNotification(id) {
    return store.serialize(async () => {
      const issues = await store.read();
      const issue = issues.find((i) => customerActive(i) && notificationId(i) === id && i.sourceLink === i.followUp.sourceLink);
      if (issue) await chrome.tabs.create({ url: common.normalizeCrispUrl(issue.sourceLink) });
      await chrome.notifications.clear(id);
    });
  }
  return { reconcile, openNotification, NEXT, WATCHDOG };
});
