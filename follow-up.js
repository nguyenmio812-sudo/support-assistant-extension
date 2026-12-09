(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SupportFollowUp = api;
})(globalThis, function () {
  function localInput(timestamp) {
    const d = new Date(timestamp);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function parseLocalInput(value, now = Date.now()) {
    const dueAt = new Date(value).getTime();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(dueAt) || localInput(dueAt) !== value || dueAt <= now) throw new Error("Chọn ngày giờ hợp lệ trong tương lai.");
    return dueAt;
  }
  function group(issue, now = Date.now()) {
    const f = issue.followUp;
    if (!f || f.state === "cancelled") return "unscheduled";
    if (f.state === "completed") return "completed";
    if (f.dueAt <= now) return "overdue";
    const end = new Date(now); end.setHours(24, 0, 0, 0);
    return f.dueAt < end.getTime() ? "today" : "upcoming";
  }
  return { localInput, parseLocalInput, group };
});
