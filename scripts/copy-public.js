const fs = require("fs");

fs.rmSync("public", { recursive: true, force: true });
fs.cpSync("dashboard", "public", { recursive: true });
