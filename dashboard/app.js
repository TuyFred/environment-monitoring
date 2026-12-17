const BROKER_URL = "wss://broker.emqx.io:8084/mqtt";
const TOPICS = ["rpcollege/esp32/#", "rp-kigali/esp32/#"];
const HISTORY_KEY = "dht-history-v3";
const ALERT_KEY = "dht-alerts-v3";
const HIDE_KEY = "dht-alerts-hidden";
const OFFLINE_MS = 20000;

const TITLES = { overview: "Overview", charts: "Charts", records: "Records", alerts: "Notifications" };

const els = {
  clock: document.getElementById("clock"),
  pageTitle: document.getElementById("pageTitle"),
  hideBtn: document.getElementById("hideBtn"),
  notifyList: document.getElementById("notifyList"),
  notifyBadge: document.getElementById("notifyBadge"),
  hideAllBtn: document.getElementById("hideAllBtn"),
  banner: document.getElementById("banner"),
  bannerText: document.getElementById("bannerText"),
  bannerHide: document.getElementById("bannerHide"),
  temp: document.getElementById("temp"),
  sideTemp: document.getElementById("sideTemp"),
  delta: document.getElementById("delta"),
  updated: document.getElementById("updated"),
  hum: document.getElementById("hum"),
  sideHum: document.getElementById("sideHum"),
  humDonut: document.getElementById("humDonut"),
  monthSelect: document.getElementById("monthSelect"),
  yearSelect: document.getElementById("yearSelect"),
  datePick: document.getElementById("datePick"),
  recordTitle: document.getElementById("recordTitle"),
  calendar: document.getElementById("calendar"),
  minTemp: document.getElementById("minTemp"),
  maxTemp: document.getElementById("maxTemp"),
  avgTemp: document.getElementById("avgTemp"),
  condition: document.getElementById("condition"),
  condDonut: document.getElementById("condDonut"),
  livePill: document.getElementById("livePill"),
  espState: document.getElementById("espState"),
  wifiState: document.getElementById("wifiState"),
  mqttState: document.getElementById("mqttState"),
  ledEsp: document.getElementById("ledEsp"),
  ledWifi: document.getElementById("ledWifi"),
  ledMqtt: document.getElementById("ledMqtt"),
  recordCount: document.getElementById("recordCount"),
  records: document.getElementById("recordList"),
  spark: document.getElementById("spark"),
  chart: document.getElementById("chart"),
  bars: document.getElementById("bars"),
};

const state = {
  history: loadJson(HISTORY_KEY, []),
  alerts: loadJson(ALERT_KEY, []),
  alertsHidden: localStorage.getItem(HIDE_KEY) === "1",
  selectedDay: "",
  cloud: "connecting",
  wifi: "unknown",
  mqttDevice: "unknown",
  lastSeen: 0,
  lastLevel: "",
  bannerDismissed: "",
};

let monthCursor = kigaliParts(new Date());

function loadJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "");
    return Array.isArray(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function save() {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history.slice(0, 240)));
  localStorage.setItem(ALERT_KEY, JSON.stringify(state.alerts.slice(0, 80)));
  localStorage.setItem(HIDE_KEY, state.alertsHidden ? "1" : "0");
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}

function kigaliParts(date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kigali",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value || "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

function kigaliClock(date) {
  const part = kigaliParts(date || new Date());
  return `${part.hour}:${part.minute}:${part.second}`;
}

function kigaliStamp(date) {
  const part = kigaliParts(date);
  const month = String(part.month).padStart(2, "0");
  const day = String(part.day).padStart(2, "0");
  return `${day}/${month}/${part.year}, ${part.hour}:${part.minute}:${part.second}`;
}

function dayKey(date) {
  const part = kigaliParts(date);
  return `${part.year}-${String(part.month).padStart(2, "0")}-${String(part.day).padStart(2, "0")}`;
}

function parseKigali(display) {
  const match = String(display || "").match(/(\d{2})\/(\d{2})\/(\d{4}),?\s*(\d{2}):(\d{2}):(\d{2})/);
  if (!match) return Date.now();
  return Date.parse(`${match[3]}-${match[2]}-${match[1]}T${match[4]}:${match[5]}:${match[6]}+02:00`);
}

function classify(temp) {
  if (temp > 35) return { level: "CRITICAL", label: "Critical", kind: "bad", pct: 92 };
  if (temp >= 30) return { level: "WARNING", label: "Warning", kind: "warn", pct: 68 };
  return { level: "NORMAL", label: "Normal", kind: "ok", pct: 36 };
}

function setLed(el, kind) {
  el.className = "led" + (kind ? " " + kind : "");
}

function visibleAlerts() {
  return state.alerts.filter((item) => !item.hidden);
}

function pushAlert(level, message) {
  const latest = state.alerts[0];
  if (latest && latest.level === level && latest.message === message) return;
  state.alerts.unshift({
    id: Date.now() + "-" + Math.random().toString(16).slice(2),
    level,
    message,
    time: kigaliStamp(new Date()),
    hidden: false,
  });
  state.alerts = state.alerts.slice(0, 80);
  save();
  renderAlerts();
}

function ingest(sample) {
  const temp = Number(sample.temperature);
  const hum = Number(sample.humidity);
  const hasReading = Number.isFinite(temp) && Number.isFinite(hum);
  if (sample.wifi) state.wifi = String(sample.wifi).toLowerCase();
  if (sample.mqtt) state.mqttDevice = String(sample.mqtt).toLowerCase();
  state.lastSeen = sample.ts || Date.now();

  if (!hasReading) {
    if (String(sample.status || "").toUpperCase().includes("ERROR")) {
      pushAlert("ERROR", "Sensor error");
      showBanner("Sensor error", "critical");
    }
    renderStatus();
    return;
  }

  const ts = sample.ts || Date.now();
  const previous = state.history[0];
  if (previous && previous.temperature === temp && previous.humidity === hum && Math.abs(previous.ts - ts) < 2000) {
    render();
    return;
  }

  const level = classify(temp);
  state.history.unshift({
    ts,
    temperature: Math.round(temp * 10) / 10,
    humidity: Math.round(hum * 10) / 10,
    wifi: state.wifi,
    mqtt: state.mqttDevice,
    level: level.level,
    label: kigaliStamp(new Date(ts)),
    day: dayKey(new Date(ts)),
  });
  state.history = state.history.slice(0, 240);

  if (state.lastLevel && state.lastLevel !== level.level) {
    pushAlert(level.level, `${level.label} ${temp.toFixed(1)}°C`);
  }
  if (!state.alertsHidden && !state.bannerDismissed && level.level !== "NORMAL") {
    showBanner(`${temp.toFixed(1)}°C`, level.kind === "warn" ? "" : "critical");
  } else if (level.level === "NORMAL") {
    els.banner.hidden = true;
  }
  state.lastLevel = level.level;
  save();
  render();
}

function showBanner(text, kind) {
  if (state.alertsHidden) {
    els.banner.hidden = true;
    return;
  }
  els.banner.hidden = false;
  els.banner.className = "banner" + (kind ? " " + kind : "");
  els.bannerText.textContent = text;
}

function renderStatus() {
  const online = state.lastSeen && Date.now() - state.lastSeen < OFFLINE_MS;
  const age = state.lastSeen ? Math.max(0, Math.round((Date.now() - state.lastSeen) / 1000)) : null;
  setLed(els.ledEsp, online ? "ok" : state.lastSeen ? "bad" : "warn");
  els.espState.textContent = online ? "on" : state.lastSeen ? "off" : "—";
  setLed(els.ledWifi, state.wifi === "connected" ? "ok" : state.wifi === "disconnected" ? "bad" : online ? "ok" : "warn");
  els.wifiState.textContent = state.wifi === "connected" ? "on" : state.wifi === "disconnected" ? "off" : online ? "on" : "—";
  setLed(els.ledMqtt, state.cloud === "connected" ? "ok" : state.cloud === "connecting" ? "warn" : "bad");
  els.mqttState.textContent = state.cloud === "connected" ? "on" : state.cloud === "connecting" ? "…" : "off";
  els.livePill.textContent = online ? "Live" : "—";
  if (age === 0) els.livePill.textContent = "Live";
  if (state.lastSeen && !online && state.lastLevel !== "OFFLINE") {
    state.lastLevel = "OFFLINE";
    pushAlert("OFFLINE", "Offline");
  }
}

function renderReadings() {
  const latest = state.history[0];
  const previous = state.history[1];
  if (!latest) return;
  const level = classify(latest.temperature);
  els.temp.textContent = latest.temperature.toFixed(1);
  els.sideTemp.textContent = latest.temperature.toFixed(1) + "°";
  els.hum.textContent = latest.humidity.toFixed(0);
  els.sideHum.textContent = latest.humidity.toFixed(0) + "%";
  els.humDonut.style.setProperty("--p", String(Math.max(0, Math.min(100, latest.humidity))));
  els.condition.textContent = level.label;
  els.condDonut.className = "donut condition " + level.kind;
  els.condDonut.style.setProperty("--p", String(level.pct));
  els.updated.textContent = latest.label;

  if (previous) {
    const change = latest.temperature - previous.temperature;
    els.delta.className = "delta " + (change > 0.05 ? "up" : change < -0.05 ? "down" : "");
    const arrow = change > 0.05 ? "↑" : change < -0.05 ? "↓" : "→";
    els.delta.textContent = `${arrow} ${Math.abs(change).toFixed(1)}°C`;
  } else {
    els.delta.className = "delta";
    els.delta.textContent = level.label;
  }

  const temps = state.history.map((item) => item.temperature);
  const avg = temps.reduce((sum, value) => sum + value, 0) / temps.length;
  els.minTemp.textContent = Math.min(...temps).toFixed(1) + "°C";
  els.maxTemp.textContent = Math.max(...temps).toFixed(1) + "°C";
  els.avgTemp.textContent = avg.toFixed(1) + "°C";
}

function monthPrefix() {
  return `${monthCursor.year}-${String(monthCursor.month).padStart(2, "0")}`;
}

function renderRecords() {
  const rows = state.history.filter((item) => {
    if (state.selectedDay) return item.day === state.selectedDay;
    return String(item.day || "").startsWith(monthPrefix());
  });
  const titleDate = state.selectedDay
    ? state.selectedDay.split("-").reverse().join("/")
    : new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(new Date(Date.UTC(monthCursor.year, monthCursor.month - 1, 1)));
  els.recordTitle.textContent = titleDate;
  els.recordCount.textContent = String(rows.length);
  if (!rows.length) {
    els.records.innerHTML = '<li class="empty">—</li>';
    return;
  }
  els.records.innerHTML = rows.map((item) => {
    const kind = item.level === "CRITICAL" ? "bad" : item.level === "WARNING" ? "warn" : "";
    return `<li>
      <div>
        <div class="when">${esc(item.label)}</div>
        <strong>${item.temperature.toFixed(1)}°C · ${item.humidity.toFixed(0)}%</strong>
      </div>
      <em class="tag ${kind}">${esc(item.level)}</em>
    </li>`;
  }).join("");
}

function setMonth(year, month, day) {
  let nextYear = year;
  let nextMonth = month;
  while (nextMonth < 1) {
    nextMonth += 12;
    nextYear -= 1;
  }
  while (nextMonth > 12) {
    nextMonth -= 12;
    nextYear += 1;
  }
  monthCursor = { ...monthCursor, year: nextYear, month: nextMonth };
  const prefix = `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
  if (day !== undefined) state.selectedDay = day;
  else if (state.selectedDay && !state.selectedDay.startsWith(prefix)) state.selectedDay = "";
  renderCalendar();
  renderRecords();
}

function renderCalendar() {
  const year = monthCursor.year;
  const month = monthCursor.month;
  if (![...els.yearSelect.options].some((option) => Number(option.value) === year)) {
    const option = document.createElement("option");
    option.value = String(year);
    option.textContent = String(year);
    els.yearSelect.append(option);
  }
  els.monthSelect.value = String(month);
  els.yearSelect.value = String(year);
  els.datePick.value = state.selectedDay || "";
  const first = new Date(Date.UTC(year, month - 1, 1));
  const start = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const marked = new Set(state.history.map((item) => item.day));
  const today = dayKey(new Date());
  let html = "";
  for (let i = 0; i < start; i += 1) html += '<button type="button" disabled></button>';
  for (let day = 1; day <= days; day += 1) {
    const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const classes = [
      key === today ? "today" : "",
      marked.has(key) ? "has" : "",
      key === state.selectedDay ? "picked" : "",
    ].filter(Boolean).join(" ");
    html += `<button type="button" class="${classes}" data-day="${key}">${day}</button>`;
  }
  els.calendar.innerHTML = html;
}

function renderAlerts() {
  const items = visibleAlerts();
  els.notifyBadge.hidden = state.alertsHidden || items.length === 0;
  els.notifyBadge.textContent = String(items.length);
  els.hideBtn.classList.toggle("active", state.alertsHidden);
  els.hideBtn.setAttribute("aria-label", state.alertsHidden ? "Show notifications" : "Hide notifications");
  if (state.alertsHidden || !items.length) {
    els.notifyList.innerHTML = '<li class="empty">—</li>';
    return;
  }
  els.notifyList.innerHTML = items.slice(0, 12).map((item) => `<li>
    <div>
      <div class="when">${esc(item.time)}</div>
      <strong>${esc(item.message)}</strong>
    </div>
    <button type="button" data-hide="${esc(item.id)}" aria-label="Hide notification">✕</button>
  </li>`).join("");
}

function seriesPoints(values, width, height, pad) {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = (max - min) || 1;
  return values.map((value, index) => ({
    x: values.length === 1 ? width / 2 : pad + (index * (width - pad * 2)) / (values.length - 1),
    y: pad + (1 - (value - min) / span) * (height - pad * 2),
  }));
}

function strokeCurve(ctx, points, color, width) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < points.length - 1; i += 1) {
    const current = points[i];
    const next = points[i + 1];
    const mid = (current.x + next.x) / 2;
    ctx.bezierCurveTo(mid, current.y, mid, next.y, next.x, next.y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
}

function drawSpark(canvas, values, color) {
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const points = seriesPoints(values, width, height, 4);
  if (points.length > 1) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 0; i < points.length - 1; i += 1) {
      const mid = (points[i].x + points[i + 1].x) / 2;
      ctx.bezierCurveTo(mid, points[i].y, mid, points[i + 1].y, points[i + 1].x, points[i + 1].y);
    }
    ctx.lineTo(points[points.length - 1].x, height);
    ctx.lineTo(points[0].x, height);
    ctx.closePath();
    ctx.fillStyle = color === "#7b6cff" ? "rgba(123,108,255,0.15)" : "rgba(240,160,75,0.18)";
    ctx.fill();
  }
  strokeCurve(ctx, points, color, 2.4);
}

function fitCanvas(canvas, fallbackHeight) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(rect.width, 260);
  const height = Math.max(rect.height, fallbackHeight);
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width, height };
}

function roundBar(ctx, x, y, width, height, radius) {
  if (ctx.roundRect) {
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  ctx.rect(x, y, width, height);
}

function drawChart() {
  const { ctx, width, height } = fitCanvas(els.chart, 220);
  ctx.clearRect(0, 0, width, height);
  const rows = state.history.slice(0, 28).reverse();
  ctx.strokeStyle = "#e6eef2";
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i += 1) {
    const y = (height / 4) * i;
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(width - 8, y);
    ctx.stroke();
  }
  if (rows.length < 2) return;
  strokeCurve(ctx, seriesPoints(rows.map((row) => row.humidity), width, height, 16), "#f0a04b", 3);
  strokeCurve(ctx, seriesPoints(rows.map((row) => row.temperature), width, height, 16), "#7b6cff", 3);
}

function drawBars() {
  const { ctx, width, height } = fitCanvas(els.bars, 150);
  ctx.clearRect(0, 0, width, height);
  const rows = state.history.slice(0, 8).reverse();
  if (!rows.length) return;
  const max = Math.max(...rows.map((row) => row.temperature), 1);
  const gap = 10;
  const barWidth = (width - gap * (rows.length + 1)) / rows.length;
  const colors = ["#7b6cff", "#2ec8c0", "#f6c445", "#3cbe86", "#f0a04b", "#7b6cff", "#2ec8c0", "#f6c445"];
  rows.forEach((row, index) => {
    const barHeight = Math.max(8, (row.temperature / max) * (height - 28));
    const x = gap + index * (barWidth + gap);
    const y = height - 18 - barHeight;
    ctx.fillStyle = colors[index % colors.length];
    ctx.beginPath();
    roundBar(ctx, x, y, barWidth, barHeight, 8);
    ctx.fill();
    ctx.fillStyle = "#8ea0ae";
    ctx.font = "700 11px Nunito, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(row.label.slice(-8, -3), x + barWidth / 2, height - 4);
  });
}

function drawAll() {
  const temps = state.history.slice(0, 18).reverse().map((item) => item.temperature);
  drawSpark(els.spark, temps, "#6d63f6");
  if (!document.getElementById("view-charts").hidden) {
    drawChart();
    drawBars();
  }
}

function showView(name) {
  document.querySelectorAll(".view").forEach((view) => {
    view.hidden = view.id !== "view-" + name;
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === name);
  });
  els.pageTitle.textContent = TITLES[name] || "Overview";
  requestAnimationFrame(drawAll);
}

function render() {
  renderStatus();
  renderReadings();
  renderRecords();
  renderCalendar();
  renderAlerts();
  drawAll();
}

function hideNotifications(hidden) {
  state.alertsHidden = hidden;
  if (hidden) {
    els.banner.hidden = true;
    state.bannerDismissed = state.lastLevel || "hidden";
  } else if (state.history[0]) {
    state.bannerDismissed = "";
    const level = classify(state.history[0].temperature);
    if (level.level !== "NORMAL") {
      showBanner(`${state.history[0].temperature.toFixed(1)}°C`, level.kind === "warn" ? "" : "critical");
    }
  }
  save();
  renderAlerts();
}

function handleMessage(topic, payload) {
  const text = payload.toString();
  let data = null;
  try { data = JSON.parse(text); } catch { data = null; }
  if (data && typeof data === "object") {
    ingest({
      temperature: data.temperature,
      humidity: data.humidity,
      wifi: data.wifi,
      mqtt: data.mqtt || "connected",
      status: data.status,
      ts: Date.now(),
    });
    return;
  }
  if (topic.endsWith("/temperature") || topic.endsWith("/humidity")) {
    handleMessage.partial = handleMessage.partial || {};
    if (topic.endsWith("/temperature")) handleMessage.partial.temperature = Number(text);
    if (topic.endsWith("/humidity")) handleMessage.partial.humidity = Number(text);
    if (Number.isFinite(handleMessage.partial.temperature) && Number.isFinite(handleMessage.partial.humidity)) {
      ingest({ ...handleMessage.partial, mqtt: "connected", ts: Date.now() });
      handleMessage.partial = {};
    }
  }
}

function connectMqtt() {
  if (typeof mqtt === "undefined") {
    state.cloud = "offline";
    renderStatus();
    return;
  }
  const client = mqtt.connect(BROKER_URL, {
    clientId: "climate-" + Math.random().toString(16).slice(2, 10),
    clean: true,
    reconnectPeriod: 2000,
    connectTimeout: 15000,
    protocolVersion: 4,
  });
  client.on("connect", () => {
    state.cloud = "connected";
    TOPICS.forEach((topic) => client.subscribe(topic));
    renderStatus();
  });
  client.on("reconnect", () => { state.cloud = "connecting"; renderStatus(); });
  client.on("offline", () => { state.cloud = "offline"; renderStatus(); });
  client.on("error", () => { state.cloud = "error"; renderStatus(); });
  client.on("message", handleMessage);
}

function seedFromNodeRed(data) {
  if (!data || !Array.isArray(data.history) || state.history.length) return;
  const seeded = data.history.slice(0, 40).map((row) => {
    const temperature = parseFloat(row.temperature);
    const humidity = parseFloat(row.humidity);
    if (!Number.isFinite(temperature) || !Number.isFinite(humidity)) return null;
    const ts = parseKigali(row.datetime);
    return {
      ts,
      temperature,
      humidity,
      wifi: String(row.wifi || "unknown").toLowerCase(),
      mqtt: String(row.mqtt || "unknown").toLowerCase(),
      level: String(row.condition || "NORMAL").toUpperCase(),
      label: row.datetime || kigaliStamp(new Date(ts)),
      day: dayKey(new Date(ts)),
    };
  }).filter(Boolean).reverse();
  if (!seeded.length) return;
  state.history = seeded.slice().reverse();
  state.lastSeen = state.history[0].ts;
  state.wifi = state.history[0].wifi;
  state.mqttDevice = state.history[0].mqtt;
  save();
  render();
}

async function pollNodeRed() {
  try {
    const response = await fetch("/api/reading", { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    seedFromNodeRed(data);
    if (data.latest && Number.isFinite(Number(data.latest.temperature))) {
      ingest({
        temperature: data.latest.temperature,
        humidity: data.latest.humidity,
        wifi: data.latest.wifi,
        mqtt: data.latest.mqtt,
        status: data.latest.status,
        ts: data.latest.lastSeen || Date.now(),
      });
    }
  } catch {
    /* Vercel has no local Node-RED. MQTT still feeds the page. */
  }
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.view));
});

els.hideBtn.addEventListener("click", () => hideNotifications(!state.alertsHidden));
els.hideAllBtn.addEventListener("click", () => {
  state.alerts.forEach((item) => { item.hidden = true; });
  hideNotifications(true);
});
els.bannerHide.addEventListener("click", () => {
  state.bannerDismissed = state.lastLevel || "hidden";
  els.banner.hidden = true;
});
els.notifyList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-hide]");
  if (!button) return;
  const item = state.alerts.find((alert) => alert.id === button.dataset.hide);
  if (item) item.hidden = true;
  save();
  renderAlerts();
});
els.calendar.addEventListener("click", (event) => {
  const button = event.target.closest("[data-day]");
  if (!button) return;
  state.selectedDay = state.selectedDay === button.dataset.day ? "" : button.dataset.day;
  renderCalendar();
  renderRecords();
});
document.getElementById("monthPrev").addEventListener("click", () => {
  setMonth(monthCursor.year, monthCursor.month - 1);
});
document.getElementById("monthNext").addEventListener("click", () => {
  setMonth(monthCursor.year, monthCursor.month + 1);
});
els.monthSelect.addEventListener("change", () => {
  setMonth(monthCursor.year, Number(els.monthSelect.value));
});
els.yearSelect.addEventListener("change", () => {
  setMonth(Number(els.yearSelect.value), monthCursor.month);
});
els.datePick.addEventListener("change", () => {
  const value = els.datePick.value;
  if (!value) {
    state.selectedDay = "";
    renderCalendar();
    renderRecords();
    return;
  }
  const [year, month] = value.split("-").map(Number);
  setMonth(year, month, value);
});

const monthNames = Array.from({ length: 12 }, (_, index) => (
  new Intl.DateTimeFormat("en-GB", { month: "long" }).format(new Date(Date.UTC(2024, index, 1)))
));
els.monthSelect.innerHTML = monthNames.map((name, index) => `<option value="${index + 1}">${name}</option>`).join("");
for (let year = monthCursor.year - 12; year <= monthCursor.year + 2; year += 1) {
  const option = document.createElement("option");
  option.value = String(year);
  option.textContent = String(year);
  els.yearSelect.append(option);
}

window.addEventListener("resize", drawAll);
els.clock.textContent = kigaliClock();
setInterval(() => {
  els.clock.textContent = kigaliClock();
  renderStatus();
}, 1000);

if (state.alertsHidden) els.banner.hidden = true;
showView("overview");
render();
connectMqtt();
pollNodeRed();
setInterval(pollNodeRed, 4000);
