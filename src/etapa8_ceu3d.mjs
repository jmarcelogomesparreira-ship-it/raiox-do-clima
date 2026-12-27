// Raio-X do Clima, etapa 8: nuvens, chuva, calor e vento do dia para o mapa 3D.
// Roda todo dia no GitHub Actions: node src/etapa8_ceu3d.mjs   ·   Saída: dados/ceu3d.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const O = -75, S = -34.5, LADO = 41, N = 54, HORAS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
const dormir = ms => new Promise(r => setTimeout(r, ms));

async function pegar(url, tipo = "json") {
  for (let t = 1; t <= 6; t++) {
    let caiu = false;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (r.ok) return tipo === "json" ? await r.json() : Buffer.from(await r.arrayBuffer());
      console.log(`  ${r.status} ${url.slice(0, 80)} (tentativa ${t})`);
      if (r.status === 400 || r.status === 404) throw Object.assign(new Error(await r.text()), { fatal: true });
    } catch (e) { if (e.fatal) throw e; caiu = true; console.log("  erro:", e.message); }
    await dormir(caiu && t === 1 ? 1500 : 20000 * t);              // conexão que expirou na pausa: tenta logo de novo
  }
  throw new Error("Sem resposta: " + url.slice(0, 120));
}

const br = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "mapas", "brasil-estados.json"), "utf8"));
const polis = br.features.flatMap(f => f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates);
const dentroAnel = (x, y, a) => { let d = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) { const [xi, yi] = a[i], [xj, yj] = a[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) d = !d; } return d; };
const noBrasil = (x, y) => polis.some(p => dentroAnel(x, y, p[0]));
const passo = LADO / N, pontos = [];
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = O + (i + .5) * passo, y = S + (j + .5) * passo;
  if ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => noBrasil(x + a, y + b))) pontos.push([j * N + i, +y.toFixed(3), +x.toFixed(3)]);
}
// vento a uns 1.500 m, na altura das nuvens baixas
const VARS = { cloud_cover_low: 0, cloud_cover_mid: 0, cloud_cover_high: 0, precipitation: 1, temperature_2m: 1, weather_code: 0, wind_speed_850hPa: 0, wind_direction_850hPa: 0 };
const quadros = HORAS.map(() => Object.fromEntries(Object.keys(VARS).map(v => [v, []]))); let quando;
for (let k = 0; k < pontos.length; k += 90) {
  const lote = pontos.slice(k, k + 90);
  const d = await pegar(`https://api.open-meteo.com/v1/forecast?latitude=${lote.map(p => p[1])}&longitude=${lote.map(p => p[2])}&timezone=America%2FSao_Paulo&forecast_days=2&hourly=${Object.keys(VARS)}`);
  if (d.length !== lote.length) throw new Error("a previsão veio incompleta");
  quando ??= d[0].hourly.time[0].slice(0, 10);
  for (const p of d) HORAS.forEach((h, n) => { for (const v in VARS) { const x = p.hourly[v][h]; quadros[n][v].push(x == null ? 0 : +x.toFixed(VARS[v])); } });
  console.log(`  céu ${k + lote.length}/${pontos.length}`);
  if (k + 90 < pontos.length) await dormir(11000);                 // respeita o limite por minuto da Open-Meteo
}
const alvo = path.join(RAIZ, "dados", "ceu3d.json");
fs.writeFileSync(alvo, JSON.stringify({ quando, fonte: "Open-Meteo", quadro: { O, S, LADO }, N, horas: HORAS, pontos: pontos.map(p => p[0]), quadros }));
console.log("Pronto:", quando, Math.round(fs.statSync(alvo).size / 1024), "KB");
