// Local UI smoke-test harness. Uses synthetic storage, never live extension credentials.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const allowed = new Set(["sidepanel.html", "common.js", "issue-store.js", "reminders.js", "follow-up.js", "sidepanel.js", "scripts/fixtures/mock-chrome.js", "styles/tokens.css", "styles/sidepanel.css", "icons/icon128.png"]);
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
http.createServer((req, res) => {
  const name = new URL(req.url, "http://localhost").pathname.slice(1) || "sidepanel.html";
  if (!allowed.has(name)) { res.writeHead(404); res.end(); return; }
  let body = fs.readFileSync(path.join(root, name));
  if (name === "sidepanel.html") body = body.toString().replace('<script src="common.js"></script>', '<script src="common.js"></script><script src="issue-store.js"></script><script src="reminders.js"></script><script src="scripts/fixtures/mock-chrome.js"></script>');
  res.writeHead(200, { "Content-Type": mime[path.extname(name)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(body);
}).listen(4173, "127.0.0.1", () => console.log("Synthetic follow-up preview: http://127.0.0.1:4173"));
