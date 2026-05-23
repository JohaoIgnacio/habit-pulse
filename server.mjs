import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const root = fileURLToPath(new URL(".", import.meta.url));
const distDir = resolve(root, "dist");
const dataDir = resolve(root, "data");
const dbPath = resolve(dataDir, "habit-pulse.sqlite");
const port = Number(process.env.PORT || 4321);
const host = process.env.HOST || "127.0.0.1";

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

const readState = db.prepare("SELECT value FROM app_state WHERE key = ?");
const writeState = db.prepare(`
  INSERT INTO app_state (key, value, updated_at)
  VALUES (?, ?, CURRENT_TIMESTAMP)
  ON CONFLICT(key) DO UPDATE SET
    value = excluded.value,
    updated_at = CURRENT_TIMESTAMP
`);

const defaultState = {
  activities: null,
  marks: {},
  economy: null
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host}`);

    if (url.pathname === "/api/health") {
      sendJson(response, 200, { ok: true, database: dbPath });
      return;
    }

    if (url.pathname === "/api/state") {
      if (request.method === "GET") {
        const row = readState.get("main");
        sendJson(response, 200, row ? JSON.parse(row.value) : defaultState);
        return;
      }

      if (request.method === "PUT" || request.method === "POST") {
        const body = await readRequestBody(request);
        const state = JSON.parse(body || "{}");
        validateState(state);
        writeState.run("main", JSON.stringify(state));
        sendJson(response, 200, { ok: true });
        return;
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Metodo no permitido" });
      return;
    }

    await serveStatic(url.pathname, request.method || "GET", response);
  } catch (error) {
    sendJson(response, 500, { error: error instanceof Error ? error.message : "Error interno" });
  }
});

server.listen(port, host, () => {
  console.log("");
  console.log("Habit Pulse esta listo.");
  console.log(`App: http://${host}:${port}/`);
  console.log(`Base de datos local: ${dbPath}`);
  console.log("");
});

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(JSON.stringify(payload));
}

function readRequestBody(request) {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        request.destroy(new Error("La solicitud es demasiado grande"));
      }
    });
    request.on("end", () => resolveBody(body));
    request.on("error", rejectBody);
  });
}

function validateState(state) {
  if (!state || typeof state !== "object") {
    throw new Error("Estado invalido");
  }

  if (!Array.isArray(state.activities)) {
    throw new Error("Actividades invalidas");
  }

  if (!state.marks || typeof state.marks !== "object") {
    throw new Error("Marcas invalidas");
  }

  if (!state.economy || typeof state.economy !== "object") {
    throw new Error("Economia invalida");
  }
}

async function serveStatic(pathname, method, response) {
  const cleanPath = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const requestedPath = resolve(distDir, cleanPath === "/" ? "index.html" : cleanPath.slice(1));
  const safePath = requestedPath.startsWith(distDir) ? requestedPath : join(distDir, "index.html");
  const filePath = existsSync(safePath) && statSync(safePath).isFile()
    ? safePath
    : join(distDir, "index.html");

  if (!existsSync(filePath)) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Ejecuta npm.cmd run build antes de iniciar el servidor local.");
    return;
  }

  const type = mimeTypes[extname(filePath)] || "application/octet-stream";
  response.writeHead(200, {
    "content-type": type,
    "cache-control": filePath.endsWith("index.html") ? "no-store" : "public, max-age=31536000"
  });

  if (method === "HEAD") {
    response.end();
    return;
  }

  createReadStream(filePath).pipe(response);
}
