const http = require("http");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { URL } = require("url");

const ROOT = __dirname;
const STORAGE_DIR = path.join(ROOT, "storage");
const STORAGE_FILE = path.join(STORAGE_DIR, "game-state.json");
const LOCK_FILE = path.join(STORAGE_DIR, "game-state.lock");
const PORT = Number(process.env.PORT || 4184);
const LOCK_RETRY_MS = 25;
const LOCK_TIMEOUT_MS = 5000;
const STALE_LOCK_MS = 30000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wav": "audio/wav",
  ".md": "text/markdown; charset=utf-8",
};

function defaultState() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    state: {
      users: [],
      activeUserId: null,
      boardSize: 4,
      lang: "cn",
      appearance: "system",
      soundOn: true,
    },
  };
}

function sanitizeState(payload) {
  const input = payload && typeof payload === "object" ? payload : {};
  const state = input.state && typeof input.state === "object" ? input.state : input;
  const users = Array.isArray(state.users)
    ? state.users
        .map((user) => {
          const bestScores = {};
          const rawBest = user && typeof user.bestScores === "object" ? user.bestScores : {};
          for (const [key, value] of Object.entries(rawBest)) {
            const parsed = Number.parseInt(String(value), 10);
            if (Number.isFinite(parsed) && parsed >= 0) bestScores[String(key)] = parsed;
          }
          return {
            id: typeof user?.id === "string" ? user.id : `u-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            name: String(user?.name || "玩家").trim().slice(0, 16) || "玩家",
            bestScores,
          };
        })
        .slice(0, 500)
    : [];

  const activeUserId =
    typeof state.activeUserId === "string" && users.some((user) => user.id === state.activeUserId)
      ? state.activeUserId
      : users[0]?.id ?? null;

  const boardSizeRaw = Number.parseInt(String(state.boardSize ?? 4), 10);
  const boardSize = Number.isFinite(boardSizeRaw) ? Math.max(3, Math.min(7, boardSizeRaw)) : 4;
  const lang = state.lang === "en" ? "en" : "cn";
  const appearance = ["light", "dark", "system"].includes(state.appearance) ? state.appearance : "system";
  const soundOn = state.soundOn === false ? false : true;

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    state: { users, activeUserId, boardSize, lang, appearance, soundOn },
  };
}

async function ensureStorageFile() {
  await fsp.mkdir(STORAGE_DIR, { recursive: true });
  await withFileLock(async () => {
    try {
      await fsp.access(STORAGE_FILE, fs.constants.F_OK);
    } catch {
      await writeStateFileUnlocked(defaultState());
    }
  });
}

async function acquireFileLock() {
  await fsp.mkdir(STORAGE_DIR, { recursive: true });
  const startedAt = Date.now();

  while (true) {
    try {
      return await fsp.open(LOCK_FILE, "wx");
    } catch (error) {
      if (error.code !== "EEXIST") throw error;

      try {
        const stat = await fsp.stat(LOCK_FILE);
        if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
          await fsp.unlink(LOCK_FILE).catch(() => {});
          continue;
        }
      } catch {}

      if (Date.now() - startedAt >= LOCK_TIMEOUT_MS) {
        throw new Error("Timed out waiting for storage lock");
      }
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
  }
}

async function releaseFileLock(handle) {
  try {
    await handle.close();
  } finally {
    await fsp.unlink(LOCK_FILE).catch(() => {});
  }
}

async function withFileLock(task) {
  const handle = await acquireFileLock();
  try {
    return await task();
  } finally {
    await releaseFileLock(handle);
  }
}

async function readStateFileUnlocked() {
  try {
    const raw = await fsp.readFile(STORAGE_FILE, "utf8");
    return sanitizeState(JSON.parse(raw));
  } catch {
    const fallback = defaultState();
    await writeStateFileUnlocked(fallback);
    return fallback;
  }
}

async function readStateFile() {
  await ensureStorageFile();
  return withFileLock(readStateFileUnlocked);
}

async function writeStateFileUnlocked(payload) {
  const normalized = sanitizeState(payload);
  const tempFile = `${STORAGE_FILE}.tmp`;
  await fsp.writeFile(tempFile, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  await fsp.rename(tempFile, STORAGE_FILE);
  return normalized;
}

async function writeStateFile(payload) {
  await ensureStorageFile();
  return withFileLock(() => writeStateFileUnlocked(payload));
}

function sendJson(res, statusCode, payload) {
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function sendText(res, statusCode, message) {
  res.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(message);
}

async function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function safeJoin(root, requestPath) {
  const resolved = path.normalize(path.join(root, requestPath));
  return resolved.startsWith(root) ? resolved : null;
}

async function serveStatic(req, res, pathname) {
  const requestPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = safeJoin(ROOT, requestPath);
  if (!filePath) {
    sendText(res, 403, "Forbidden");
    return;
  }

  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      sendText(res, 404, "Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=300",
    });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    sendText(res, 404, "Not Found");
  }
}

async function handleApi(req, res, pathname) {
  if (pathname !== "/api/state") {
    sendText(res, 404, "Not Found");
    return;
  }

  if (req.method === "GET") {
    const payload = await readStateFile();
    sendJson(res, 200, payload);
    return;
  }

  if (req.method === "PUT") {
    try {
      const rawBody = await readRequestBody(req);
      const parsed = rawBody ? JSON.parse(rawBody) : {};
      const saved = await writeStateFile(parsed);
      sendJson(res, 200, saved);
    } catch (error) {
      sendJson(res, 400, { error: error.message || "Invalid request body" });
    }
    return;
  }

  sendText(res, 405, "Method Not Allowed");
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url.pathname);
      return;
    }
    await serveStatic(req, res, url.pathname);
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Internal Server Error" });
  }
});

ensureStorageFile()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`Color Grid Game running at http://127.0.0.1:${PORT}`);
      console.log(`Storage file: ${STORAGE_FILE}`);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize storage:", error);
    process.exit(1);
  });
