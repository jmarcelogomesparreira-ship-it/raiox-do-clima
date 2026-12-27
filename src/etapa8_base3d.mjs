// Raio-X do Clima, etapa 8: o que não muda no mapa 3D (relevo, satélite, rios e cidades).
// Rode só quando quiser refazer: node src/etapa8_base3d.mjs   ·   Saída: 3d/base/
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), SAIDA = path.join(RAIZ, "3d", "base");
const O = -75, S = -34.5, LADO = 41;             // quadro do Brasil, em graus
fs.mkdirSync(SAIDA, { recursive: true });
const dormir = ms => new Promise(r => setTimeout(r, ms));

async function pegar(url, tipo = "json") {
  for (let t = 1; t <= 6; t++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (r.ok) return tipo === "json" ? await r.json() : Buffer.from(await r.arrayBuffer());
      console.log(`  ${r.status} ${url.slice(0, 80)} (tentativa ${t})`);
      if (r.status === 400 || r.status === 404) throw Object.assign(new Error(await r.text()), { fatal: true });
    } catch (e) { if (e.fatal) throw e; console.log("  erro:", e.message); }
    await dormir(20000 * t);
  }
  throw new Error("Sem resposta: " + url.slice(0, 120));
}

/* ---------- PNG de 8 bits -> pixels ---------- */
function lerPNG(b) {
  let p = 8, w, h, tipo; const idat = [];
  while (p < b.length) {
    const n = b.readUInt32BE(p), t = b.toString("latin1", p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (t === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); tipo = d[9]; }
    if (t === "IDAT") idat.push(d);
    p += 12 + n;
  }
  const c = { 2: 3, 6: 4 }[tipo]; if (!c) throw new Error("PNG tipo " + tipo);
  const r = zlib.inflateSync(Buffer.concat(idat)), L = w * c, o = new Uint8Array(L * h);
  for (let y = 0; y < h; y++) {
    const f = r[y * (L + 1)];
    for (let x = 0; x < L; x++) {
      const a = x >= c ? o[y * L + x - c] : 0, u = y ? o[(y - 1) * L + x] : 0, q = x >= c && y ? o[(y - 1) * L + x - c] : 0;
      let s = 0;
      if (f === 1) s = a; else if (f === 2) s = u; else if (f === 3) s = (a + u) >> 1;
      else if (f === 4) { const e = a + u - q, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - q); s = pa <= pb && pa <= pc ? a : pb <= pc ? u : q; }
      o[y * L + x] = r[y * (L + 1) + 1 + x] + s;
    }
  }
  return { w, h, c, o };
}

/* ---------- Relevo (mosaico Terrarium) reamostrado em lat/lon ---------- */
async function relevo(oeste, sul, lado, z, N) {
  const n = 2 ** z * 256, cache = new Map();
  const px = lon => (lon + 180) / 360 * n;
  const py = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
  const tiles = [];
  for (let ty = Math.floor(py(sul + lado) / 256); ty <= Math.floor((py(sul) + 1) / 256); ty++)
    for (let tx = Math.floor(px(oeste) / 256); tx <= Math.floor((px(oeste + lado) + 1) / 256); tx++) tiles.push([tx, ty]);
  for (let i = 0; i < tiles.length; i += 8)
    await Promise.all(tiles.slice(i, i + 8).map(async ([x, y]) =>
      cache.set(x + "/" + y, lerPNG(await pegar(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`, "bin")))));
  const val = (x, y) => {
    const t = cache.get((x >> 8) + "/" + (y >> 8)); if (!t) return 0;
    const k = ((y & 255) * 256 + (x & 255)) * t.c;
    return Math.max(0, t.o[k] * 256 + t.o[k + 1] + t.o[k + 2] / 256 - 32768);
  };
  const out = new Uint16Array(N * N); let max = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {       // linha 0 = sul
    const X = px(oeste + (i + .5) / N * lado) - .5, Y = py(sul + (j + .5) / N * lado) - .5;
    const x = Math.floor(X), y = Math.floor(Y), fx = X - x, fy = Y - y;
    const v = (val(x, y) * (1 - fx) + val(x + 1, y) * fx) * (1 - fy) + (val(x, y + 1) * (1 - fx) + val(x + 1, y + 1) * fx) * fy;
    out[j * N + i] = Math.round(v * 8); max = Math.max(max, v);
  }
  console.log(`relevo z${z}: ${tiles.length} blocos, ponto mais alto ${Math.round(max)} m`);
  return out;
}

// PNG RGB sem perda: vermelho*256 + verde = altitude em 1/8 de metro
function gravarPNG(nome, N, v) {
  const L = N * 3 + 1, cru = Buffer.alloc(L * N);
  for (let y = 0; y < N; y++) { cru[y * L] = 1; let a = 0, b = 0;
    for (let x = 0; x < N; x++) { const k = v[y * N + x], r = k >> 8, g = k & 255, q = y * L + 1 + x * 3; cru[q] = r - a; cru[q + 1] = g - b; a = r; b = g; } }
  const parte = (t, d) => { const c = Buffer.concat([Buffer.from(t, "latin1"), d]), o = Buffer.alloc(c.length + 8); o.writeUInt32BE(d.length); c.copy(o, 4); o.writeUInt32BE(zlib.crc32(c), c.length + 4); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(N, 0); h.writeUInt32BE(N, 4); h[8] = 8; h[9] = 2;
  fs.writeFileSync(path.join(SAIDA, nome), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte("IHDR", h), parte("IDAT", zlib.deflateSync(cru, { level: 9 })), parte("IEND", Buffer.alloc(0))]));
}
gravarPNG("relevo.png", 1024, await relevo(O, S, LADO, 6, 1024));

for (const px of [4096, 2048]) {
  const b = await pegar(`https://tiles.maps.eox.at/wms?service=WMS&request=GetMap&version=1.1.1&layers=s2cloudless&styles=&srs=EPSG:4326&bbox=${O},${S},${O + LADO},${S + LADO}&width=${px}&height=${px}&format=image/jpeg`, "bin");
  if (b[0] !== 0xff) throw new Error("satélite não devolveu JPG");
  fs.writeFileSync(path.join(SAIDA, `satelite-${px}.jpg`), b);
}

/* Rios: Natural Earth, domínio público */
const NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/";
const rios = (await pegar(NE + "ne_10m_rivers_lake_centerlines.geojson")).features.filter(f => f.geometry && f.properties.scalerank <= 8).flatMap(f =>
  (f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates)
    .filter(l => l.some(([x, y]) => x > O && x < O + LADO && y > S && y < S + LADO))
    .map(l => ({ nome: (f.properties.name || "").replace(/\s+/g, " "), ordem: f.properties.scalerank, p: l.map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]) })));
fs.writeFileSync(path.join(SAIDA, "rios.json"), JSON.stringify(rios));

/* Cidades: posição da sede (kelvins/municipios-brasileiros, MIT) e população (IBGE) */
const lista = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "municipios.json"), "utf8")).municipios;
const sedes = new Map((await pegar("https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv", "bin")).toString("utf8").split("\n").slice(1).filter(Boolean).map(l => { const c = l.split(","); return [+c[0], [+c[2], +c[3], +c[4]]]; }));
const pop = new Map((await pegar("https://servicodados.ibge.gov.br/api/v3/agregados/6579/periodos/-1/variaveis/9324?localidades=N6[all]"))[0].resultados[0].series.map(x => [+x.localidade.id, +Object.values(x.serie)[0]]));
let semSede = 0;
const cidades = lista.map(([id, nome, uf, lat, lon]) => {
  let s = sedes.get(id); if (!s || Math.hypot(s[0] - lat, s[1] - lon) > 4) { semSede++; s = [lat, lon, 0]; }
  return [id, nome, uf, +s[0].toFixed(3), +s[1].toFixed(3), pop.get(id) || 0, s[2]];
}).sort((a, b) => b[5] - a[5]);
fs.writeFileSync(path.join(SAIDA, "cidades.json"), JSON.stringify(cidades));
console.log(`rios: ${rios.length} trechos · cidades: ${cidades.length} (${semSede} sem sede, usam o centro) · capitais: ${cidades.filter(c => c[6]).length}`);
for (const f of fs.readdirSync(SAIDA)) console.log(f, Math.round(fs.statSync(path.join(SAIDA, f)).size / 1024), "KB");