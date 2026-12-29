// Sobe za „Preživi KST”: svaki kod sobe je jedan Durable Object koji prosleđuje poruke domaćinu i gostima.
import { DurableObject } from 'cloudflare:workers';
import { Rang, CORS } from './rang.js';

export { Rang };

const ABC = /^[A-Z]{4}$/, MAX_GOSTIJU = 10, CEKAJ = 45000, NAMERNO = [1000, 1001, 1005, 4000];
const att = (ws) => ws.deserializeAttachment() || { x: 1 };
const posalji = (ws, s) => { try { ws.send(s); } catch { /* zatvara se */ } };
const zatvori = (ws, kod, zasto) => { const a = att(ws); a.x = 1; ws.serializeAttachment(a); try { ws.close(kod, zasto); } catch { /* već zatvoren */ } };

export class Soba extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.ceka = new Map(); this.tempo = new Map(); this.provera = 0;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'o'));
  }
  zivi() { return this.ctx.getWebSockets().filter((w) => !att(w).x); }
  ko(i) { return this.zivi().find((w) => att(w).i === i); }

  async fetch(req) {
    const u = new URL(req.url), k = (u.searchParams.get('k') || '').slice(0, 40), i = +u.searchParams.get('i') || 0;
    const [klijent, ws] = Object.values(new WebSocketPair()); this.ctx.acceptWebSocket(ws); ws.serializeAttachment({ x: 1 });
    const odgovor = new Response(null, { status: 101, webSocket: klijent });
    if (u.searchParams.get('h')) this.domacin(ws, k); else this.gost(ws, k, i);
    return odgovor;
  }
  domacin(ws, k) {
    const stari = this.ko(1), c = this.ceka.get(1), pre = stari ? att(stari) : c && c.a;
    if (pre && (pre.k !== k || !k)) { zatvori(ws, 4009, 'zauzeto'); return; }
    if (pre) { if (stari) zatvori(stari, 4000, 'novi'); if (c) { clearTimeout(c.t); this.ceka.delete(1); } } else for (const g of this.zivi()) zatvori(g, 4001, 'nova soba');
    ws.serializeAttachment({ i: 1, k, n: pre ? pre.n : 2 });
    posalji(ws, JSON.stringify({ ok: 1, ids: [...this.zivi().map((w) => att(w).i), ...this.ceka.keys()].filter((q) => q !== 1) }));
  }
  gost(ws, k, i) {
    const h = this.ko(1); if (i) {   // vraća se posle prekida
      const stari = this.ko(i), c = this.ceka.get(i), pre = stari ? att(stari) : c && c.a; if (i === 1 || !pre || pre.k !== k) { zatvori(ws, 4001, 'isteklo'); return; }
      if (stari) zatvori(stari, 4000, 'novi'); if (c) { clearTimeout(c.t); this.ceka.delete(i); } ws.serializeAttachment({ i, k }); posalji(ws, JSON.stringify({ ok: i })); return;
    }
    if (!h) { zatvori(ws, 4004, 'nema sobe'); return; } if (this.zivi().length + this.ceka.size > MAX_GOSTIJU) { zatvori(ws, 4003, 'puna'); return; }
    const a = att(h), id = a.n++; h.serializeAttachment(a); ws.serializeAttachment({ i: id, k }); posalji(ws, JSON.stringify({ ok: id })); posalji(h, JSON.stringify([id, '+']));
  }

  webSocketMessage(ws, s) {
    const a = att(ws), t = Date.now(); if (a.x || typeof s !== 'string' || s.length > 4000) return;
    const r = this.tempo.get(a.i) || { t, n: 0 }; if (t - r.t > 5000) { r.t = t; r.n = 0; } this.tempo.set(a.i, r); if (++r.n > (a.i === 1 ? 500 : 200)) return;   // zaštita od zatrpavanja
    let m; try { m = JSON.parse(s); } catch { return; } if (!m || typeof m !== 'object') return;
    if (a.i === 1) {
      if (m.x) { const g = this.ko(+m.x); if (g && +m.x !== 1) { zatvori(g, 4002, 'izbačen'); this.ode(+m.x); } return; }
      if (!Array.isArray(m.t) || !m.m) return; const d = JSON.stringify(m.m); for (const g of this.zivi()) { const i = att(g).i; if (i !== 1 && m.t.includes(i)) posalji(g, d); }
    } else {
      m.f = a.i; const d = JSON.stringify(m), st = m.k === 'st'; for (const g of this.zivi()) { const i = att(g).i; if (i === 1) posalji(g, '[' + a.i + ',' + d + ']'); else if (st && i !== a.i) posalji(g, d); }
    }
    if (t - this.provera > 15000) { this.provera = t; for (const g of this.zivi()) { const z = this.ctx.getWebSocketAutoResponseTimestamp(g); if (z && t - z.getTime() > 75000) { const q = att(g); zatvori(g, 4001, 'ne javlja se'); this.ode(q.i); } } }
  }
  webSocketClose(ws, kod) { this.pukla(ws, NAMERNO.includes(kod)); }
  webSocketError(ws) { this.pukla(ws, false); }
  pukla(ws, namerno) {
    const a = att(ws); if (a.x) return; zatvori(ws, 1000, ''); if (namerno) { this.ode(a.i); return; }
    this.ceka.set(a.i, { a, t: setTimeout(() => { this.ceka.delete(a.i); this.ode(a.i); }, CEKAJ) });
  }
  ode(i) {
    this.tempo.delete(i); if (i !== 1) { const h = this.ko(1); if (h) posalji(h, JSON.stringify([i, '-'])); return; }
    for (const c of this.ceka.values()) clearTimeout(c.t); this.ceka.clear(); for (const g of this.zivi()) zatvori(g, 4001, 'domaćin otišao');
  }
}

// Server sam otvori probnu sobu, ubaci gosta i pošalje poruku tamo i nazad.
async function provera(env) {
  const t0 = Date.now(), soba = env.SOBE.get(env.SOBE.idFromName('provera')), udji = async (q) => { const r = await soba.fetch('https://soba/?k=' + crypto.randomUUID() + q, { headers: { Upgrade: 'websocket' } }); r.webSocket.accept(); return r.webSocket; };
  try {
    let h, g; const ok = await Promise.race([new Promise((r) => setTimeout(() => r(false), 5000)), (async () => {
      h = await udji('&h=1'); const stiglo = new Promise((r) => h.addEventListener('message', (e) => { const x = JSON.parse(e.data); if (Array.isArray(x) && x[1].k) h.send(JSON.stringify({ t: [x[0]], m: { k: 'nazad' } })); if (x.ok) r(); })); await stiglo;
      g = await udji(''); await new Promise((r) => g.addEventListener('message', (e) => { const x = JSON.parse(e.data); if (x.ok) g.send('{"k":"tamo"}'); if (x.k === 'nazad') r(); })); return true;
    })()]); for (const w of [g, h]) if (w) w.close(4000, 'kraj'); return new Response(ok ? 'SOBE RADE (' + (Date.now() - t0) + ' ms)' : 'SOBE NE RADE: nema odgovora', { status: ok ? 200 : 503 });
  } catch (e) { return new Response('SOBE NE RADE: ' + e.message, { status: 503 }); }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url); if (u.pathname === '/rang') {
      if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
      try { return await env.RANG.get(env.RANG.idFromName('svi')).fetch(req); } catch (e) { console.error(e); return new Response(JSON.stringify({ greska: String(e.message) }), { status: 503, headers: CORS }); }
    }
    const m = /^\/soba\/([^/]+)$/.exec(u.pathname); if (!m) return new Response('Nema ove strane.', { status: 404 });
    if (m[1] === 'provera') return provera(env);
    const o = req.headers.get('Origin') || 'null'; if (!(o === 'null' || o.startsWith('file:') || o === u.origin || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o))) return new Response('Ne može.', { status: 403 });
    if (!ABC.test(m[1])) return new Response('Loš kod.', { status: 400 }); if (req.headers.get('Upgrade') !== 'websocket') return new Response('Server za sobe radi.', { status: 426 });
    return env.SOBE.get(env.SOBE.idFromName(m[1])).fetch(req);
  },
};
