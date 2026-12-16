"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const MAX_USERS = null; // Unlimited users
const SESSION_COOKIE_NAME = "tukdak_sid";
const OAUTH_STATE_COOKIE_NAME = "tukdak_oauth_state";
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_USER_STORAGE_BYTES = 250 * 1024 * 1024;
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 15;

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const USER_DATA_ROOT = path.join(DATA_DIR, "users");

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  try {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore malformed .env
  }
}

loadDotEnv();

const STATIC_FILES = new Map([
  ["/", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/index.html", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/styles.css", { file: "styles.css", type: "text/css; charset=utf-8" }],
  ["/app.js", { file: "app.js", type: "application/javascript; charset=utf-8" }],
]);

const ALLOWED_EXTENSIONS = {
  image: new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "heic", "heif", "avif", "tif", "tiff", "jfif"]),
  video: new Set(["mp4", "webm", "mov", "m4v", "avi", "mkv", "ogv", "3gp", "3g2", "wmv", "asf", "flv", "mpeg", "mpg", "ts", "m2ts"]),
  audio: new Set(["mp3", "wav", "m4a", "ogg", "flac", "aac", "wma", "opus", "amr", "mid", "midi"]),
  pdf: new Set(["pdf"]),
  text: new Set(["txt", "md", "json", "xml", "log", "yml", "yaml"]),
  archive: new Set(["zip", "rar", "7z", "tar", "gz"]),
  word: new Set(["doc", "docx", "docm", "dotx", "dotm", "dot", "docb", "rtf"]),
  excel: new Set(["xls", "xlsx", "xlsm", "xlsb", "xltx", "xltm", "xlt", "xla", "xlam", "xlk", "csv"]),
  ppt: new Set(["ppt", "pptx", "pptm", "ppsx", "ppsm", "pps", "potx", "potm", "pot", "ppa", "ppam"]),
  onenote: new Set(["one", "onetoc2"]),
  publisher: new Set(["pub"]),
  visio: new Set(["vsd", "vsdx", "vsdm", "vssx", "vss", "vssm", "vst", "vstx", "vstm"]),
  access: new Set(["accdb", "mdb", "accde", "accdr", "accdt"]),
  project: new Set(["mpp"]),
  outlook: new Set(["msg", "oft"]),
  ms: new Set(["xps", "oxps", "thmx", "odt", "ods", "odp"]),
};

const EXTENSION_MIME_MAP = {
  // Images
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
  tif: "image/tiff",
  tiff: "image/tiff",
  // Videos
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  ogv: "video/ogg",
  "3gp": "video/3gpp",
  "3g2": "video/3gpp2",
  wmv: "video/x-ms-wmv",
  asf: "video/x-ms-asf",
  flv: "video/x-flv",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
  ts: "video/mp2t",
  m2ts: "video/mp2t",
  // Audio
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  wma: "audio/x-ms-wma",
  opus: "audio/opus",
  // Microsoft Word
  doc: "application/msword",
  dot: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  docm: "application/vnd.ms-word.document.macroEnabled.12",
  dotx: "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
  dotm: "application/vnd.ms-word.template.macroEnabled.12",
  docb: "application/vnd.ms-word.document.binary.12",
  rtf: "application/rtf",
  // Microsoft Excel
  xls: "application/vnd.ms-excel",
  xlt: "application/vnd.ms-excel",
  xla: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  xlsb: "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
  xltx: "application/vnd.openxmlformats-officedocument.spreadsheetml.template",
  xltm: "application/vnd.ms-excel.template.macroEnabled.12",
  xlam: "application/vnd.ms-excel.addin.macroEnabled.12",
  csv: "text/csv",
  // Microsoft PowerPoint
  ppt: "application/vnd.ms-powerpoint",
  pps: "application/vnd.ms-powerpoint",
  pot: "application/vnd.ms-powerpoint",
  ppa: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pptm: "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
  ppsx: "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  ppsm: "application/vnd.ms-powerpoint.slideshow.macroEnabled.12",
  potx: "application/vnd.openxmlformats-officedocument.presentationml.template",
  potm: "application/vnd.ms-powerpoint.template.macroEnabled.12",
  ppam: "application/vnd.ms-powerpoint.addin.macroEnabled.12",
  // Other Microsoft & Office
  one: "application/onenote",
  onetoc2: "application/onenote",
  pub: "application/x-mspublisher",
  vsd: "application/vnd.visio",
  vsdx: "application/vnd.ms-visio.drawing",
  vsdm: "application/vnd.ms-visio.drawing.macroEnabled",
  accdb: "application/msaccess",
  mdb: "application/x-msaccess",
  mpp: "application/vnd.ms-project",
  msg: "application/vnd.ms-outlook",
  xps: "application/vnd.ms-xpsdocument",
  oxps: "application/oxps",
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  json: "application/json; charset=utf-8",
  zip: "application/zip",
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUsername(name) {
  return typeof name === "string" && name.trim().length >= 1 && name.trim().length <= 32;
}

// In-memory async mutexes & rate limit tracker
let userStoreLock = Promise.resolve();
const rateLimitMap = new Map();

function withUserStoreLock(fn) {
  const next = userStoreLock.then(fn, fn);
  userStoreLock = next.catch(() => {});
  return next;
}

function ensureStorageDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(USER_DATA_ROOT, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) {
    atomicWriteJson(USERS_FILE, []);
  }
  if (!fs.existsSync(SESSIONS_FILE)) {
    atomicWriteJson(SESSIONS_FILE, {});
  }
}

function atomicWriteJson(filePath, data) {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getUsers() {
  const data = readJsonSafe(USERS_FILE, []);
  return Array.isArray(data) ? data : [];
}

function saveUsers(users) {
  atomicWriteJson(USERS_FILE, users);
}

function getSessions() {
  const data = readJsonSafe(SESSIONS_FILE, {});
  return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

function saveSessions(sessions) {
  atomicWriteJson(SESSIONS_FILE, sessions);
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `${salt}:${derived.toString("hex")}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expected = Buffer.from(hexHash, "hex");
  const actual = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function getUserDir(userId) {
  if (!UUID_REGEX.test(userId)) {
    throw new Error("Invalid user ID");
  }
  const dir = path.join(USER_DATA_ROOT, userId);
  const filesDir = path.join(dir, "files");
  fs.mkdirSync(filesDir, { recursive: true });
  return {
    dir,
    filesDir,
    notesPath: path.join(dir, "notes.json"),
    metaPath: path.join(dir, "files-meta.json"),
    statePath: path.join(dir, "state.json"),
  };
}

function getUserStorageStats(userId) {
  const dirs = getUserDir(userId);
  let usedBytes = 0;
  let fileCount = 0;

  try {
    if (fs.existsSync(dirs.notesPath)) {
      usedBytes += fs.statSync(dirs.notesPath).size;
    }
    if (fs.existsSync(dirs.filesDir)) {
      for (const entry of fs.readdirSync(dirs.filesDir)) {
        if (!entry.endsWith(".bin")) continue;
        const full = path.join(dirs.filesDir, entry);
        const st = fs.statSync(full);
        if (st.isFile()) {
          usedBytes += st.size;
          fileCount += 1;
        }
      }
    }
  } catch {
    // Ignore transient stat issues
  }

  const notes = readJsonSafe(dirs.notesPath, []);
  const arr = Array.isArray(notes) ? notes : [];
  const activeNotes = arr.filter((n) => !n.deletedAt);
  const deletedNotes = arr.filter((n) => Boolean(n.deletedAt));
  const noteCount = activeNotes.length;
  const deletedCount = deletedNotes.length;

  let trashBytes = 0;
  for (const n of deletedNotes) {
    if (Array.isArray(n.attachments)) {
      for (const att of n.attachments) {
        trashBytes += Number(att && att.size) || 0;
      }
    }
  }

  return {
    usedBytes,
    quotaBytes: MAX_USER_STORAGE_BYTES,
    noteCount,
    deletedCount,
    fileCount,
    trashBytes,
  };
}

function purgeExpiredDeletedNotes(userId) {
  const dirs = getUserDir(userId);
  const notes = readJsonSafe(dirs.notesPath, []);
  if (!Array.isArray(notes) || notes.length === 0) return [];

  const cutoff = Date.now() - TRASH_RETENTION_MS;
  const kept = [];
  const expiredFileIds = [];

  for (const n of notes) {
    if (n && typeof n.deletedAt === "number" && n.deletedAt < cutoff) {
      if (Array.isArray(n.attachments)) {
        for (const att of n.attachments) {
          if (att && UUID_REGEX.test(String(att.id || ""))) {
            expiredFileIds.push(att.id);
          }
        }
      }
    } else {
      kept.push(n);
    }
  }

  if (expiredFileIds.length > 0 || kept.length !== notes.length) {
    atomicWriteJson(dirs.notesPath, kept);
    const meta = readJsonSafe(dirs.metaPath, {});
    let metaChanged = false;
    for (const fileId of expiredFileIds) {
      const binPath = path.join(dirs.filesDir, `${fileId}.bin`);
      if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
      if (meta[fileId]) {
        delete meta[fileId];
        metaChanged = true;
      }
    }
    if (metaChanged) atomicWriteJson(dirs.metaPath, meta);
  }

  return kept;
}

function createSeedNotesForUser(username) {
  const now = Date.now();
  return [
    {
      id: crypto.randomUUID(),
      title: `Welcome, ${username}`,
      body: "Your Tuk Dak workspace is private to your slot.\n\n• Switch between Only Me (Private) or Shared (All Users)\n• Upload & download files, images, and videos\n• Copy note text & detected links in one tap\n• Deleted notes stay in Recently Deleted for 30 days",
      pinned: true,
      attachments: [],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "unknown";
}

function checkRateLimit(key, limit = AUTH_MAX_ATTEMPTS) {
  const now = Date.now();
  const entry = rateLimitMap.get(key);
  if (!entry || now - entry.windowStart > AUTH_WINDOW_MS) {
    rateLimitMap.set(key, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

function resetRateLimit(key) {
  rateLimitMap.delete(key);
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function buildSessionCookie(req, token, maxAgeSeconds) {
  const isHttps =
    req.socket.encrypted ||
    String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

function buildCookie(req, name, value, maxAgeSeconds) {
  const isHttps =
    req.socket.encrypted ||
    String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

function getAuthenticatedUser(req, res = null) {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken || rawToken.length < 32) return null;

  const tokenHash = hashToken(rawToken);
  const sessions = getSessions();
  const session = sessions[tokenHash];
  if (!session) return null;

  const now = Date.now();
  if (now > session.expiresAt) {
    delete sessions[tokenHash];
    saveSessions(sessions);
    return null;
  }

  const users = getUsers();
  const user = users.find((u) => u.id === session.userId);
  if (!user) return null;

  // Rolling renewal when session is more than 1 day old so returning visitors stay signed in
  if (session.expiresAt - now < SESSION_TTL_MS - 24 * 60 * 60 * 1000) {
    session.expiresAt = now + SESSION_TTL_MS;
    saveSessions(sessions);
    if (res && !res.headersSent) {
      res.setHeader("Set-Cookie", buildSessionCookie(req, rawToken, Math.floor(SESSION_TTL_MS / 1000)));
    }
  }

  return { user, tokenHash };
}

function setSecurityHeaders(res, isApi = false) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' blob: data: https://lh3.googleusercontent.com https://*.googleusercontent.com",
      "media-src 'self' blob:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join("; ")
  );
  if (isApi) {
    res.setHeader("Cache-Control", "no-store");
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  setSecurityHeaders(res, true);
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  const body = JSON.stringify(payload);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

function verifyCsrf(req) {
  if (req.method === "GET" || req.method === "HEAD") return true;
  if (req.headers["x-requested-with"] !== "TukDak") return false;
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", () => reject(Object.assign(new Error("Request failed"), { status: 400 })));
  });
}

function readBinaryBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers["content-length"]);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      reject(Object.assign(new Error("File exceeds 100 MB limit"), { status: 413 }));
      req.resume();
      return;
    }

    let size = 0;
    let rejected = false;
    const chunks = [];
    req.on("data", (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > maxBytes) {
        rejected = true;
        reject(Object.assign(new Error("File exceeds 100 MB limit"), { status: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!rejected) resolve(Buffer.concat(chunks));
    });
    req.on("error", () => {
      if (!rejected) reject(Object.assign(new Error("Upload failed"), { status: 400 }));
    });
  });
}

function resolveMimeType(fileName, headerMime) {
  const ext = getExtension(fileName);
  const raw = String(headerMime || "").trim();
  const lower = raw.toLowerCase();
  if (raw && lower !== "application/octet-stream" && !lower.includes("svg") && !lower.includes("html")) {
    return raw.slice(0, 150);
  }
  return EXTENSION_MIME_MAP[ext] || "application/octet-stream";
}

function sanitizeFileName(rawName) {
  const base = path.basename(String(rawName || "attachment"))
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, "_")
    .trim();
  return (base || "attachment").slice(0, 180);
}

function getExtension(name) {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

function classifyServerFile(fileName, mimeType) {
  const ext = getExtension(fileName);
  const type = String(mimeType || "").toLowerCase();

  if (ALLOWED_EXTENSIONS.image.has(ext) || (type.startsWith("image/") && !type.includes("svg"))) {
    return { category: "image", kind: "image", badge: "IMG", label: "Image" };
  }
  if (ALLOWED_EXTENSIONS.video.has(ext) || type.startsWith("video/")) {
    return { category: "video", kind: "video", badge: "VID", label: "Video" };
  }
  if (ALLOWED_EXTENSIONS.word.has(ext) || type.includes("wordprocessingml") || type === "application/msword") {
    return { category: "file", kind: "word", badge: "W", label: "Microsoft Word" };
  }
  if (ALLOWED_EXTENSIONS.excel.has(ext) || type.includes("spreadsheetml") || type.includes("ms-excel")) {
    return { category: "file", kind: "excel", badge: "X", label: "Microsoft Excel" };
  }
  if (ALLOWED_EXTENSIONS.ppt.has(ext) || type.includes("presentationml") || type.includes("ms-powerpoint")) {
    return { category: "file", kind: "ppt", badge: "P", label: "Microsoft PowerPoint" };
  }
  if (ALLOWED_EXTENSIONS.pdf.has(ext) || type === "application/pdf") {
    return { category: "file", kind: "pdf", badge: "PDF", label: "PDF Document" };
  }
  if (ALLOWED_EXTENSIONS.audio.has(ext) || type.startsWith("audio/")) {
    return { category: "file", kind: "audio", badge: "AUD", label: "Audio File" };
  }
  if (ALLOWED_EXTENSIONS.text.has(ext) || (type.startsWith("text/") && !type.includes("html"))) {
    return { category: "file", kind: "text", badge: ext ? ext.toUpperCase().slice(0, 3) : "TXT", label: "Text File" };
  }
  if (ALLOWED_EXTENSIONS.archive.has(ext) || type.includes("zip") || type.includes("compressed")) {
    return { category: "file", kind: "archive", badge: ext ? ext.toUpperCase().slice(0, 3) : "ZIP", label: "Archive" };
  }
  if (ALLOWED_EXTENSIONS.onenote.has(ext) || type.includes("onenote")) {
    return { category: "file", kind: "onenote", badge: "N", label: "Microsoft OneNote" };
  }
  if (ALLOWED_EXTENSIONS.publisher.has(ext) || type.includes("mspublisher")) {
    return { category: "file", kind: "publisher", badge: "PUB", label: "Microsoft Publisher" };
  }
  if (ALLOWED_EXTENSIONS.visio.has(ext) || type.includes("visio")) {
    return { category: "file", kind: "visio", badge: "VSD", label: "Microsoft Visio" };
  }
  if (ALLOWED_EXTENSIONS.access.has(ext) || type.includes("msaccess")) {
    return { category: "file", kind: "access", badge: "ACC", label: "Microsoft Access" };
  }
  if (ALLOWED_EXTENSIONS.project.has(ext) || type.includes("ms-project")) {
    return { category: "file", kind: "project", badge: "MPP", label: "Microsoft Project" };
  }
  if (ALLOWED_EXTENSIONS.outlook.has(ext) || type.includes("ms-outlook")) {
    return { category: "file", kind: "outlook", badge: "MSG", label: "Microsoft Outlook" };
  }
  if (ALLOWED_EXTENSIONS.ms.has(ext)) {
    const msLabel = ["odt", "ods", "odp"].includes(ext) ? "OpenDocument" : "Microsoft File";
    return { category: "file", kind: "ms", badge: ext.toUpperCase().slice(0, 3), label: msLabel };
  }
  return null;
}

function sanitizeNotesArray(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((n) => n && typeof n === "object" && typeof n.id === "string")
    .slice(0, 2000)
    .map((n) => ({
      id: String(n.id).slice(0, 80),
      title: typeof n.title === "string" ? n.title.slice(0, 500) : "",
      body: typeof n.body === "string" ? n.body.slice(0, 500000) : "",
      pinned: Boolean(n.pinned),
      attachments: Array.isArray(n.attachments)
        ? n.attachments
            .filter((a) => a && typeof a === "object" && UUID_REGEX.test(String(a.id || "")))
            .slice(0, 100)
            .map((a) => ({
              id: String(a.id),
              name: sanitizeFileName(a.name),
              mimeType: typeof a.mimeType === "string" ? a.mimeType.slice(0, 150) : "application/octet-stream",
              size: Number(a.size) || 0,
              category: ["image", "video", "file"].includes(a.category) ? a.category : "file",
              kind: typeof a.kind === "string" ? a.kind.slice(0, 20) : "ms",
              badge: typeof a.badge === "string" ? a.badge.slice(0, 6) : "FILE",
              label: typeof a.label === "string" ? a.label.slice(0, 40) : "File",
              createdAt: Number(a.createdAt) || Date.now(),
            }))
        : [],
      createdAt: Number(n.createdAt) || Date.now(),
      updatedAt: Number(n.updatedAt) || Date.now(),
      deletedAt: typeof n.deletedAt === "number" && n.deletedAt > 0 ? n.deletedAt : null,
    }));
}

function normalizeEmail(raw) {
  return String(raw || "").trim().toLowerCase();
}

function isValidEmail(email) {
  return (
    typeof email === "string" &&
    email.length >= 3 &&
    email.length <= 120 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

function isValidPassword(password) {
  return typeof password === "string" && password.length >= 6 && password.length <= 128;
}

function deriveDisplayNameFromEmail(email, preferredName = "") {
  const cleanPreferred = String(preferredName || "").trim();
  if (isValidUsername(cleanPreferred)) return cleanPreferred;
  const local = normalizeEmail(email).split("@")[0] || "User";
  return local.slice(0, 32) || "User";
}

function getGoogleOAuthConfig(req) {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const explicitRedirect = String(process.env.GOOGLE_REDIRECT_URI || "").trim();
  let redirectUri = explicitRedirect;
  if (!redirectUri && req) {
    const isHttps =
      req.socket.encrypted ||
      String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
    const proto = isHttps ? "https" : "http";
    const host = req.headers.host || `localhost:${PORT}`;
    redirectUri = `${proto}://${host}/api/auth/google/callback`;
  }
  return {
    enabled: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

function sanitizeWorkspaceState(input) {
  if (!input || typeof input !== "object") {
    return { lastActiveNoteId: null, currentFolder: "active", updatedAt: Date.now() };
  }
  return {
    lastActiveNoteId: typeof input.lastActiveNoteId === "string" ? input.lastActiveNoteId.slice(0, 80) : null,
    currentFolder: input.currentFolder === "trash" ? "trash" : "active",
    updatedAt: Number(input.updatedAt) || Date.now(),
  };
}

function formatPublicUserSummary(u, includePrivate = true) {
  const provider = u.authProvider || (u.googleSub ? "google" : u.email ? "email" : "slot");
  return {
    id: u.id,
    username: u.username,
    email: includePrivate ? u.email || null : null,
    authProvider: provider,
    avatarUrl: u.avatarUrl || null,
    slotNumber: u.slotNumber,
    privacy: u.privacy === "listed" ? "listed" : "private",
    hasPasscode: Boolean(u.passcodeHash),
    hasPassword: Boolean(u.passwordHash),
    hasGoogle: Boolean(u.googleSub),
    storage: getUserStorageStats(u.id),
  };
}

function nextUniqueGuestName(users) {
  let n = users.length + 1;
  while (users.some((u) => u.username.toLowerCase() === `user ${n}`)) {
    n += 1;
  }
  return `User ${n}`;
}

function createUserSlot(users, username, privacy = "private", passcode = "", extra = {}) {
  const userId = crypto.randomUUID();
  const maxSlot = users.reduce((m, u) => Math.max(m, Number(u.slotNumber) || 0), 0);
  const slotNumber = maxSlot + 1;
  const email = extra.email ? normalizeEmail(extra.email) : null;
  const newUser = {
    id: userId,
    username,
    email,
    authProvider: extra.authProvider || (extra.googleSub ? "google" : email ? "email" : "slot"),
    googleSub: extra.googleSub || null,
    avatarUrl: extra.avatarUrl || null,
    slotNumber,
    privacy: privacy === "listed" ? "listed" : "private",
    passcodeHash: passcode ? hashPassword(passcode) : null,
    passwordHash: extra.password ? hashPassword(extra.password) : null,
    createdAt: Date.now(),
  };
  users.push(newUser);
  saveUsers(users);

  const userDirs = getUserDir(userId);
  atomicWriteJson(userDirs.notesPath, createSeedNotesForUser(username));
  atomicWriteJson(userDirs.metaPath, {});
  atomicWriteJson(userDirs.statePath, sanitizeWorkspaceState(null));
  return newUser;
}

function createSessionForUser(userId) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const sessions = getSessions();
  sessions[hashToken(rawToken)] = {
    userId,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  saveSessions(sessions);
  return rawToken;
}

async function handleApi(req, res, pathname, url) {
  if (!verifyCsrf(req)) {
    return sendJson(res, 403, { error: "Cross-site request blocked" });
  }

  // 1. Auth Status
  if (pathname === "/api/auth/status" && req.method === "GET") {
    const users = getUsers();
    const auth = getAuthenticatedUser(req, res);
    const google = getGoogleOAuthConfig(req);
    const visibleUsers = users
      .filter((u) => u.privacy === "listed" || (auth && auth.user.id === u.id))
      .map((u) => formatPublicUserSummary(u, Boolean(auth && auth.user.id === u.id)));

    return sendJson(res, 200, {
      authenticated: Boolean(auth),
      user: auth ? formatPublicUserSummary(auth.user, true) : null,
      users: visibleUsers,
      registeredCount: users.length,
      maxUsers: MAX_USERS,
      unlimitedUsers: true,
      remainingSlots: null,
      registrationOpen: true,
      googleEnabled: google.enabled,
      googleCallbackUrl: google.redirectUri,
    });
  }

  // 1b. Email Account Registration
  if (pathname === "/api/auth/email/register" && req.method === "POST") {
    const ip = getClientIp(req);
    if (!checkRateLimit(`email-reg:${ip}`, 40)) {
      return sendJson(res, 429, { error: "Too many sign-up attempts. Please try again later." });
    }

    const body = await readJsonBody(req);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const privacy = body.privacy === "listed" ? "listed" : "private";

    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: "Please enter a valid email address." });
    }
    if (!isValidPassword(password)) {
      return sendJson(res, 400, { error: "Password must be at least 6 characters." });
    }

    const username = deriveDisplayNameFromEmail(email, body.username);

    const result = await withUserStoreLock(() => {
      const users = getUsers();
      if (users.some((u) => u.email && normalizeEmail(u.email) === email)) {
        return {
          status: 409,
          payload: { error: "An account with this email already exists. Please sign in instead." },
        };
      }

      const newUser = createUserSlot(users, username, privacy, "", {
        email,
        password,
        authProvider: "email",
      });
      const rawToken = createSessionForUser(newUser.id);
      return {
        status: 201,
        token: rawToken,
        payload: {
          user: formatPublicUserSummary(newUser, true),
        },
      };
    });

    if (result.token) {
      res.setHeader("Set-Cookie", buildSessionCookie(req, result.token, Math.floor(SESSION_TTL_MS / 1000)));
    }
    return sendJson(res, result.status, result.payload);
  }

  // 1c. Email Account Login
  if (pathname === "/api/auth/email/login" && req.method === "POST") {
    const ip = getClientIp(req);
    if (!checkRateLimit(`email-login:${ip}`, 40)) {
      return sendJson(res, 429, { error: "Too many sign-in attempts. Please try again later." });
    }

    const body = await readJsonBody(req);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";

    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: "Please enter a valid email address." });
    }
    if (!password) {
      return sendJson(res, 400, { error: "Please enter your password." });
    }

    const users = getUsers();
    const user = users.find((u) => u.email && normalizeEmail(u.email) === email);
    if (!user) {
      return sendJson(res, 401, { error: "No account found with that email address." });
    }

    if (!user.passwordHash) {
      if (user.googleSub) {
        return sendJson(res, 401, {
          error: "This email uses Google Sign-In. Click 'Continue with Google' or link a password in Account settings.",
        });
      }
      return sendJson(res, 401, { error: "Invalid email or password." });
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return sendJson(res, 401, { error: "Incorrect password." });
    }

    const rawToken = await withUserStoreLock(() => createSessionForUser(user.id));
    res.setHeader("Set-Cookie", buildSessionCookie(req, rawToken, Math.floor(SESSION_TTL_MS / 1000)));
    return sendJson(res, 200, {
      user: formatPublicUserSummary(user, true),
    });
  }

  // 1d. Link Email & Password to Current Account (preserves all notes & files)
  if (pathname === "/api/auth/link-email" && req.method === "POST") {
    const auth = getAuthenticatedUser(req, res);
    if (!auth) {
      return sendJson(res, 401, { error: "Authentication required" });
    }

    const body = await readJsonBody(req);
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const preferredName = String(body.username || "").trim();

    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: "Please enter a valid email address." });
    }
    if (!isValidPassword(password)) {
      return sendJson(res, 400, { error: "Password must be at least 6 characters." });
    }

    const result = await withUserStoreLock(() => {
      const users = getUsers();
      if (users.some((u) => u.id !== auth.user.id && u.email && normalizeEmail(u.email) === email)) {
        return {
          status: 409,
          payload: { error: "That email is already linked to another account." },
        };
      }
      const target = users.find((u) => u.id === auth.user.id);
      if (!target) {
        return { status: 404, payload: { error: "Account not found." } };
      }
      target.email = email;
      target.passwordHash = hashPassword(password);
      if (!target.googleSub) {
        target.authProvider = "email";
      }
      if (isValidUsername(preferredName)) {
        target.username = preferredName;
      } else if (/^User \d+$/i.test(target.username)) {
        target.username = deriveDisplayNameFromEmail(email);
      }
      saveUsers(users);
      return {
        status: 200,
        payload: { user: formatPublicUserSummary(target, true) },
      };
    });

    return sendJson(res, result.status, result.payload);
  }

  // 1e. Start Google OAuth 2.0 Sign-In / Link Flow
  if (pathname === "/api/auth/google" && req.method === "GET") {
    const google = getGoogleOAuthConfig(req);
    if (!google.enabled) {
      res.writeHead(302, { Location: "/?authError=google_not_configured" });
      res.end();
      return;
    }

    const mode = url && url.searchParams.get("mode") === "link" ? "link" : "login";
    const state = `${crypto.randomBytes(24).toString("hex")}.${mode}`;
    res.setHeader("Set-Cookie", buildCookie(req, OAUTH_STATE_COOKIE_NAME, state, 600));

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", google.clientId);
    authUrl.searchParams.set("redirect_uri", google.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("prompt", "select_account");

    res.writeHead(302, { Location: authUrl.toString() });
    res.end();
    return;
  }

  // 1f. Google OAuth 2.0 Callback
  if (pathname === "/api/auth/google/callback" && req.method === "GET") {
    const google = getGoogleOAuthConfig(req);
    const cookies = parseCookies(req);
    const expectedState = cookies[OAUTH_STATE_COOKIE_NAME];
    const clearStateCookie = buildCookie(req, OAUTH_STATE_COOKIE_NAME, "", 0);

    const errParam = url && url.searchParams.get("error");
    const code = url && url.searchParams.get("code");
    const state = url && url.searchParams.get("state");

    if (!google.enabled || errParam || !code || !state || !expectedState || state !== expectedState) {
      res.setHeader("Set-Cookie", clearStateCookie);
      const reason = errParam === "access_denied" ? "google_cancelled" : "google_oauth_failed";
      res.writeHead(302, { Location: `/?authError=${encodeURIComponent(reason)}` });
      res.end();
      return;
    }

    const mode = state.endsWith(".link") ? "link" : "login";

    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: google.clientId,
          client_secret: google.clientSecret,
          redirect_uri: google.redirectUri,
          grant_type: "authorization_code",
        }).toString(),
      });
      if (!tokenRes.ok) {
        throw new Error("Token exchange failed");
      }
      const tokenData = await tokenRes.json();
      const accessToken = tokenData && tokenData.access_token;
      if (!accessToken) {
        throw new Error("Missing Google access token");
      }

      const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!infoRes.ok) {
        throw new Error("Failed to fetch Google profile");
      }
      const profile = await infoRes.json();
      const googleSub = String(profile && profile.sub ? profile.sub : "").trim();
      const email = normalizeEmail(profile && profile.email);
      const emailVerified = Boolean(profile && profile.email_verified);
      const displayName = String((profile && profile.name) || "").trim();
      const picture = typeof (profile && profile.picture) === "string" ? profile.picture.slice(0, 500) : null;

      if (!googleSub || !isValidEmail(email) || !emailVerified) {
        throw new Error("Unverified Google account");
      }

      const currentAuth = mode === "link" ? getAuthenticatedUser(req) : null;
      const result = await withUserStoreLock(() => {
        const users = getUsers();

        if (currentAuth) {
          const conflict = users.find(
            (u) =>
              u.id !== currentAuth.user.id &&
              ((u.googleSub && u.googleSub === googleSub) || (u.email && normalizeEmail(u.email) === email))
          );
          if (conflict) {
            return { error: "google_already_linked" };
          }
          const target = users.find((u) => u.id === currentAuth.user.id);
          if (target) {
            target.googleSub = googleSub;
            target.email = email;
            target.authProvider = "google";
            if (picture) target.avatarUrl = picture;
            if (/^User \d+$/i.test(target.username) && isValidUsername(displayName)) {
              target.username = displayName.slice(0, 32);
            }
            saveUsers(users);
            return { token: createSessionForUser(target.id) };
          }
        }

        let user =
          users.find((u) => u.googleSub && u.googleSub === googleSub) ||
          users.find((u) => u.email && normalizeEmail(u.email) === email) ||
          null;

        if (!user) {
          const username = deriveDisplayNameFromEmail(email, displayName);
          user = createUserSlot(users, username, "private", "", {
            email,
            authProvider: "google",
            googleSub,
            avatarUrl: picture,
          });
        } else {
          user.googleSub = googleSub;
          user.email = email;
          user.authProvider = "google";
          if (picture) user.avatarUrl = picture;
          saveUsers(users);
        }

        return { token: createSessionForUser(user.id) };
      });

      if (result.error) {
        res.setHeader("Set-Cookie", clearStateCookie);
        res.writeHead(302, { Location: `/?authError=${encodeURIComponent(result.error)}` });
        res.end();
        return;
      }

      res.setHeader("Set-Cookie", [
        clearStateCookie,
        buildSessionCookie(req, result.token, Math.floor(SESSION_TTL_MS / 1000)),
      ]);
      res.writeHead(302, { Location: "/" });
      res.end();
      return;
    } catch {
      res.setHeader("Set-Cookie", clearStateCookie);
      res.writeHead(302, { Location: "/?authError=google_oauth_failed" });
      res.end();
      return;
    }
  }

  // 2. Enter or Create Slot (Unlimited users, private Only Me or listed Shared)
  if (pathname === "/api/auth/enter" && req.method === "POST") {
    const body = await readJsonBody(req);
    const requestedId = typeof body.userId === "string" ? body.userId.trim() : "";
    const autoClaim = Boolean(body.autoClaim);
    const createNew = Boolean(body.createNew);
    const passcode = typeof body.passcode === "string" ? body.passcode : "";
    const requestedPrivacy = body.privacy === "listed" ? "listed" : "private";
    const currentAuth = getAuthenticatedUser(req);
    let username = String(body.username || "").trim();

    if (!requestedId && !autoClaim && !createNew && !isValidUsername(username)) {
      return sendJson(res, 400, {
        error: "Please enter a name (1–32 characters) or select an existing user slot.",
      });
    }

    const result = await withUserStoreLock(() => {
      const users = getUsers();
      let targetUser = null;
      let created = false;

      if (requestedId) {
        if (!UUID_REGEX.test(requestedId)) {
          return { status: 400, payload: { error: "Invalid user slot ID." } };
        }
        targetUser = users.find((u) => u.id === requestedId) || null;
        if (!targetUser) {
          return { status: 404, payload: { error: "Selected user slot was not found." } };
        }
        const isPrivate = targetUser.privacy !== "listed";
        if (isPrivate && (!currentAuth || currentAuth.user.id !== targetUser.id)) {
          return { status: 403, payload: { error: "This slot is Private (Only Me)." } };
        }
        if (targetUser.passcodeHash && (!currentAuth || currentAuth.user.id !== targetUser.id)) {
          if (!passcode) {
            return { status: 401, payload: { error: "Passcode required for this slot.", requiresPasscode: true } };
          }
          if (!verifyPassword(passcode, targetUser.passcodeHash)) {
            return { status: 401, payload: { error: "Incorrect passcode.", requiresPasscode: true } };
          }
        }
      } else if (autoClaim) {
        username = nextUniqueGuestName(users);
        targetUser = createUserSlot(users, username, "private");
        created = true;
      } else if (createNew) {
        if (username) {
          if (!isValidUsername(username)) {
            return { status: 400, payload: { error: "Name must be 1–32 characters." } };
          }
          const lower = username.toLowerCase();
          if (users.some((u) => u.username.toLowerCase() === lower)) {
            return { status: 409, payload: { error: "That slot name is already in use." } };
          }
        } else {
          username = nextUniqueGuestName(users);
        }
        targetUser = createUserSlot(users, username, requestedPrivacy, passcode);
        created = true;
      } else {
        const lower = username.toLowerCase();
        targetUser = users.find((u) => u.username.toLowerCase() === lower) || null;

        if (!targetUser) {
          targetUser = createUserSlot(users, username, requestedPrivacy, passcode);
          created = true;
        } else if (targetUser.passcodeHash && (!currentAuth || currentAuth.user.id !== targetUser.id)) {
          if (!passcode) {
            return {
              status: 401,
              payload: { error: "This Only Me slot is locked with a passcode.", requiresPasscode: true },
            };
          }
          if (!verifyPassword(passcode, targetUser.passcodeHash)) {
            return {
              status: 401,
              payload: { error: "Incorrect passcode for this slot.", requiresPasscode: true },
            };
          }
        }
      }

      const rawToken = crypto.randomBytes(32).toString("hex");
      const sessions = getSessions();
      sessions[hashToken(rawToken)] = {
        userId: targetUser.id,
        createdAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL_MS,
      };
      saveSessions(sessions);

      return {
        status: created ? 201 : 200,
        token: rawToken,
        payload: {
          user: formatPublicUserSummary(targetUser),
          created,
          registeredCount: users.length,
          maxUsers: MAX_USERS,
          unlimitedUsers: true,
        },
      };
    });

    if (result.token) {
      res.setHeader("Set-Cookie", buildSessionCookie(req, result.token, Math.floor(SESSION_TTL_MS / 1000)));
    }
    return sendJson(res, result.status, result.payload);
  }

  // 3. Register (Unlimited users)
  if (pathname === "/api/auth/register" && req.method === "POST") {
    const ip = getClientIp(req);
    if (!checkRateLimit(`reg:${ip}`, 60)) {
      return sendJson(res, 429, { error: "Too many registration attempts. Try again later." });
    }

    const body = await readJsonBody(req);
    const username = String(body.username || "").trim();
    const passcode = typeof body.passcode === "string" ? body.passcode : "";
    const privacy = body.privacy === "listed" ? "listed" : "private";

    if (!isValidUsername(username)) {
      return sendJson(res, 400, {
        error: "Username must be 1–32 characters.",
      });
    }

    const result = await withUserStoreLock(() => {
      const users = getUsers();
      const lower = username.toLowerCase();
      if (users.some((u) => u.username.toLowerCase() === lower)) {
        return { status: 409, payload: { error: "That username is already taken." } };
      }

      const newUser = createUserSlot(users, username, privacy, passcode);
      const rawToken = crypto.randomBytes(32).toString("hex");
      const sessions = getSessions();
      sessions[hashToken(rawToken)] = {
        userId: newUser.id,
        createdAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL_MS,
      };
      saveSessions(sessions);

      return {
        status: 201,
        token: rawToken,
        payload: {
          user: formatPublicUserSummary(newUser),
          registeredCount: users.length,
          maxUsers: MAX_USERS,
          unlimitedUsers: true,
        },
      };
    });

    if (result.token) {
      res.setHeader("Set-Cookie", buildSessionCookie(req, result.token, Math.floor(SESSION_TTL_MS / 1000)));
    }
    return sendJson(res, result.status, result.payload);
  }

  // 4. Login (By username, checking passcode if set)
  if (pathname === "/api/auth/login" && req.method === "POST") {
    const body = await readJsonBody(req);
    const username = String(body.username || "").trim();
    const passcode = typeof body.passcode === "string" ? body.passcode : "";

    const users = getUsers();
    const user = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    if (!user) {
      return sendJson(res, 401, { error: "User slot not found." });
    }
    if (user.passcodeHash && (!passcode || !verifyPassword(passcode, user.passcodeHash))) {
      return sendJson(res, 401, { error: "Invalid passcode.", requiresPasscode: true });
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    await withUserStoreLock(() => {
      const sessions = getSessions();
      sessions[hashToken(rawToken)] = {
        userId: user.id,
        createdAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL_MS,
      };
      saveSessions(sessions);
    });

    res.setHeader("Set-Cookie", buildSessionCookie(req, rawToken, Math.floor(SESSION_TTL_MS / 1000)));
    return sendJson(res, 200, {
      user: formatPublicUserSummary(user),
    });
  }

  // 4. Logout
  if (pathname === "/api/auth/logout" && req.method === "POST") {
    const auth = getAuthenticatedUser(req);
    if (auth) {
      await withUserStoreLock(() => {
        const sessions = getSessions();
        delete sessions[auth.tokenHash];
        saveSessions(sessions);
      });
    }
    res.setHeader("Set-Cookie", buildSessionCookie(req, "", 0));
    return sendJson(res, 200, { ok: true });
  }

  // 5. Rename Current User Slot
  if (pathname === "/api/auth/rename" && req.method === "POST") {
    const auth = getAuthenticatedUser(req);
    if (!auth) {
      return sendJson(res, 401, { error: "Authentication required" });
    }
    const body = await readJsonBody(req);
    const username = String(body.username || "").trim();
    if (!isValidUsername(username)) {
      return sendJson(res, 400, { error: "Name must be 1–32 characters." });
    }

    const result = await withUserStoreLock(() => {
      const users = getUsers();
      const lower = username.toLowerCase();
      if (users.some((u) => u.id !== auth.user.id && u.username.toLowerCase() === lower)) {
        return { status: 409, payload: { error: "That name is already used by another slot." } };
      }
      const target = users.find((u) => u.id === auth.user.id);
      if (!target) {
        return { status: 404, payload: { error: "User slot not found." } };
      }
      target.username = username;
      saveUsers(users);
      return {
        status: 200,
        payload: { user: formatPublicUserSummary(target) },
      };
    });
    return sendJson(res, result.status, result.payload);
  }

  // 6. Toggle Slot Privacy ("private" = Only Me, "listed" = Shared Slot List)
  if (pathname === "/api/auth/privacy" && req.method === "POST") {
    const auth = getAuthenticatedUser(req);
    if (!auth) {
      return sendJson(res, 401, { error: "Authentication required" });
    }
    const body = await readJsonBody(req);
    const nextPrivacy = body.privacy === "listed" ? "listed" : "private";

    const result = await withUserStoreLock(() => {
      const users = getUsers();
      const target = users.find((u) => u.id === auth.user.id);
      if (!target) {
        return { status: 404, payload: { error: "User slot not found." } };
      }
      target.privacy = nextPrivacy;
      saveUsers(users);
      return {
        status: 200,
        payload: { user: formatPublicUserSummary(target) },
      };
    });
    return sendJson(res, result.status, result.payload);
  }

  // 6b. Set or Clear Optional Passcode for Only Me Lock
  if (pathname === "/api/auth/passcode" && req.method === "POST") {
    const auth = getAuthenticatedUser(req);
    if (!auth) {
      return sendJson(res, 401, { error: "Authentication required" });
    }
    const body = await readJsonBody(req);
    const passcode = typeof body.passcode === "string" ? body.passcode.trim() : "";
    if (passcode && passcode.length > 64) {
      return sendJson(res, 400, { error: "Passcode must be 64 characters or fewer." });
    }

    const result = await withUserStoreLock(() => {
      const users = getUsers();
      const target = users.find((u) => u.id === auth.user.id);
      if (!target) {
        return { status: 404, payload: { error: "User slot not found." } };
      }
      target.passcodeHash = passcode ? hashPassword(passcode) : null;
      saveUsers(users);
      return {
        status: 200,
        payload: { user: formatPublicUserSummary(target) },
      };
    });
    return sendJson(res, result.status, result.payload);
  }

  // --- Protected User Routes ---
  const auth = getAuthenticatedUser(req, res);
  if (!auth) {
    return sendJson(res, 401, { error: "Authentication required" });
  }

  const userDirs = getUserDir(auth.user.id);

  // 7. Get Notes & Workspace State (auto-purging expired >30d Recently Deleted notes)
  if (pathname === "/api/notes" && req.method === "GET") {
    const notes = purgeExpiredDeletedNotes(auth.user.id);
    const state = sanitizeWorkspaceState(readJsonSafe(userDirs.statePath, null));
    return sendJson(res, 200, {
      notes: Array.isArray(notes) ? notes : [],
      state,
      storage: getUserStorageStats(auth.user.id),
    });
  }

  // 8. Save Notes (& optional workspace state)
  if (pathname === "/api/notes" && req.method === "PUT") {
    const body = await readJsonBody(req);
    const cleaned = sanitizeNotesArray(body.notes);
    atomicWriteJson(userDirs.notesPath, cleaned);
    if (body.state && typeof body.state === "object") {
      atomicWriteJson(userDirs.statePath, sanitizeWorkspaceState(body.state));
    }
    return sendJson(res, 200, {
      ok: true,
      storage: getUserStorageStats(auth.user.id),
    });
  }

  // 8b. Save Workspace State (last opened note & folder)
  if (pathname === "/api/state" && req.method === "PUT") {
    const body = await readJsonBody(req);
    const state = sanitizeWorkspaceState(body);
    atomicWriteJson(userDirs.statePath, state);
    return sendJson(res, 200, { ok: true, state });
  }

  // 9. Upload Attachment File (Microsoft file / image / video)
  if (pathname === "/api/files" && req.method === "POST") {
    let rawName = "attachment";
    try {
      rawName = decodeURIComponent(String(req.headers["x-file-name"] || "attachment"));
    } catch {
      rawName = String(req.headers["x-file-name"] || "attachment");
    }
    const fileName = sanitizeFileName(rawName);
    const mimeType = resolveMimeType(fileName, req.headers["x-file-mime"]);
    const meta = classifyServerFile(fileName, mimeType);

    if (!meta) {
      return sendJson(res, 415, {
        error: "Unsupported file type. Upload images, videos, Microsoft Office files, PDFs, audio, text, or archives.",
      });
    }

    const buffer = await readBinaryBody(req, MAX_FILE_BYTES);
    const stats = getUserStorageStats(auth.user.id);
    if (stats.usedBytes + buffer.length > MAX_USER_STORAGE_BYTES) {
      return sendJson(res, 413, {
        error: "Slot storage quota (250 MB) exceeded. Permanently delete old files first.",
      });
    }

    const fileId = crypto.randomUUID();
    const binPath = path.join(userDirs.filesDir, `${fileId}.bin`);
    fs.writeFileSync(binPath, buffer, { mode: 0o600 });

    const allMeta = readJsonSafe(userDirs.metaPath, {});
    const record = {
      id: fileId,
      name: fileName,
      mimeType,
      size: buffer.length,
      category: meta.category,
      kind: meta.kind,
      badge: meta.badge,
      label: meta.label,
      createdAt: Date.now(),
    };
    allMeta[fileId] = record;
    atomicWriteJson(userDirs.metaPath, allMeta);

    return sendJson(res, 201, {
      attachment: record,
      storage: getUserStorageStats(auth.user.id),
    });
  }

  // 8. Download / Stream or Delete Specific File (Strict User Isolation)
  if (pathname.startsWith("/api/files/")) {
    const fileId = pathname.slice("/api/files/".length);
    if (!UUID_REGEX.test(fileId)) {
      return sendJson(res, 400, { error: "Invalid file ID" });
    }

    const binPath = path.join(userDirs.filesDir, `${fileId}.bin`);
    const allMeta = readJsonSafe(userDirs.metaPath, {});
    const record = allMeta[fileId];

    if (req.method === "GET") {
      if (!record || !fs.existsSync(binPath)) {
        return sendJson(res, 404, { error: "File not found" });
      }
      const stat = fs.statSync(binPath);
      const totalSize = stat.size;
      const resolvedMime = resolveMimeType(record.name, record.mimeType);
      const wantsInline = url && url.searchParams.get("inline") === "1";
      const safeInline =
        wantsInline && (record.category === "image" || record.category === "video" || record.kind === "audio");
      const dispositionType = safeInline ? "inline" : "attachment";

      setSecurityHeaders(res, true);
      res.setHeader("Content-Security-Policy", "default-src 'none'");
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Content-Type", resolvedMime);
      res.setHeader(
        "Content-Disposition",
        `${dispositionType}; filename*=UTF-8''${encodeURIComponent(record.name)}`
      );

      const rangeHeader = req.headers.range;
      if (rangeHeader && totalSize > 0) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader).trim());
        if (!match || (match[1] === "" && match[2] === "")) {
          res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
          res.end();
          return;
        }
        let start = match[1] ? Number.parseInt(match[1], 10) : 0;
        let end = match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
        if (!match[1] && match[2]) {
          // Suffix-byte-range-spec: bytes=-N
          const suffixLen = Number.parseInt(match[2], 10);
          start = Math.max(0, totalSize - suffixLen);
          end = totalSize - 1;
        }
        if (start >= totalSize || end >= totalSize || start > end || Number.isNaN(start) || Number.isNaN(end)) {
          res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
          res.end();
          return;
        }
        const chunkSize = end - start + 1;
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Content-Length": String(chunkSize),
        });
        fs.createReadStream(binPath, { start, end }).pipe(res);
        return;
      }

      res.setHeader("Content-Length", String(totalSize));
      fs.createReadStream(binPath).pipe(res);
      return;
    }

    if (req.method === "DELETE") {
      if (fs.existsSync(binPath)) {
        fs.unlinkSync(binPath);
      }
      if (allMeta[fileId]) {
        delete allMeta[fileId];
        atomicWriteJson(userDirs.metaPath, allMeta);
      }
      return sendJson(res, 200, { ok: true, storage: getUserStorageStats(auth.user.id) });
    }
  }

  // 10. Empty Recently Deleted (Delete all trashed notes & their attachment blobs)
  if (pathname === "/api/trash" && req.method === "DELETE") {
    const notes = readJsonSafe(userDirs.notesPath, []);
    const arr = Array.isArray(notes) ? notes : [];
    const kept = [];
    const trashFileIds = [];

    for (const n of arr) {
      if (n && n.deletedAt) {
        if (Array.isArray(n.attachments)) {
          for (const att of n.attachments) {
            if (att && UUID_REGEX.test(String(att.id || ""))) {
              trashFileIds.push(att.id);
            }
          }
        }
      } else {
        kept.push(n);
      }
    }

    atomicWriteJson(userDirs.notesPath, kept);
    const allMeta = readJsonSafe(userDirs.metaPath, {});
    let metaChanged = false;
    for (const fileId of trashFileIds) {
      const binPath = path.join(userDirs.filesDir, `${fileId}.bin`);
      if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
      if (allMeta[fileId]) {
        delete allMeta[fileId];
        metaChanged = true;
      }
    }
    if (metaChanged) atomicWriteJson(userDirs.metaPath, allMeta);

    return sendJson(res, 200, {
      notes: kept,
      storage: getUserStorageStats(auth.user.id),
    });
  }

  return sendJson(res, 404, { error: "API endpoint not found" });
}

function serveStatic(res, pathname) {
  const entry = STATIC_FILES.get(pathname);
  if (!entry) {
    setSecurityHeaders(res, false);
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const fullPath = path.join(ROOT_DIR, entry.file);
  const content = fs.readFileSync(fullPath);
  setSecurityHeaders(res, false);
  res.writeHead(200, {
    "Content-Type": entry.type,
    "Cache-Control": "no-cache",
  });
  res.end(content);
}

ensureStorageDirs();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    if (pathname.startsWith("/api/")) {
      await handleApi(req, res, pathname, url);
    } else if (req.method === "GET" || req.method === "HEAD") {
      serveStatic(res, pathname);
    } else {
      sendJson(res, 405, { error: "Method not allowed" });
    }
  } catch (err) {
    const status = err && err.status ? err.status : 500;
    const message = status >= 500 ? "Internal server error" : err.message;
    if (!res.headersSent) {
      sendJson(res, status, { error: message });
    }
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Tuk Dak secure server running at http://localhost:${PORT} (unlimited users)`);
  });
}

module.exports = { server, MAX_USERS };
