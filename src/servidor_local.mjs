// Servidor local do projeto, só para testar neste computador: http://localhost:5179/3d/
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), T = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
http.createServer((q, r) => {
  let p = path.normalize(path.join(RAIZ, decodeURIComponent(new URL(q.url, "http://x").pathname)));
  if (p !== RAIZ && !p.startsWith(RAIZ + path.sep)) { r.writeHead(403); return r.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
  if (!fs.existsSync(p) || !T[path.extname(p)]) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": T[path.extname(p)], "cache-control": "no-store" }); fs.createReadStream(p).pipe(r);
}).listen(5179, "127.0.0.1");