const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");

const PORT = 5500;
const ROOT = path.join(__dirname, "dashboard");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

function lanAddress() {
  const found = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) found.push(net.address);
    }
  }
  return (
    found.find((ip) => ip.startsWith("192.168.1.")) ||
    found.find((ip) => ip.startsWith("192.168.") && !ip.startsWith("192.168.56.") && !ip.startsWith("192.168.137.")) ||
    found[0] ||
    "127.0.0.1"
  );
}

function proxyReading(res) {
  const upstream = http.get("http://127.0.0.1:1880/api/reading", (incoming) => {
    res.writeHead(incoming.statusCode || 200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    incoming.pipe(res);
  });
  upstream.on("error", () => {
    res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Node-RED is not running" }));
  });
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);

  if (urlPath === "/api/reading") {
    proxyReading(res);
    return;
  }

  if (urlPath === "/api/host") {
    const ip = lanAddress();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ ip, url: `http://${ip}:${PORT}` }));
    return;
  }

  const filePath = path.join(ROOT, urlPath === "/" ? "index.html" : urlPath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": TYPES[ext] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  const phone = `http://${lanAddress()}:${PORT}`;
  console.log("Dashboard on this computer: http://127.0.0.1:" + PORT);
  console.log("Dashboard on your phone:    " + phone);
});
