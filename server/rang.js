// Rang lista svih igrača „Preživi KST”: jedan Durable Object sa malom bazom.
import { DurableObject } from 'cloudflare:workers';

const MAX_SKOR = 40000, NA_LISTI = 50, KRAJEVI = /^[a-z]{0,12}$/;
const broj = (v, m) => Math.max(0, Math.min(m, Math.floor(+v) || 0));
export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export class Rang extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.kes = null; this.novi = new Map(); this.zadnji = new Map();
    this.sql.exec(`CREATE TABLE IF NOT EXISTS igraci (id TEXT PRIMARY KEY, ime TEXT NOT NULL, best INTEGER NOT NULL, kraj TEXT NOT NULL, dan TEXT NOT NULL, uk INTEGER NOT NULL, vece INTEGER NOT NULL, tr INTEGER NOT NULL, sakrij INTEGER NOT NULL DEFAULT 0, noci TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS po_best ON igraci (sakrij, best DESC); CREATE INDEX IF NOT EXISTS po_uk ON igraci (sakrij, uk DESC);`);
  }
  red(r) { return { p: r.id.slice(0, 8), ime: r.ime, best: r.best, dan: r.dan, uk: r.uk, vece: r.vece, tr: r.tr }; }
  liste() {
    if (!this.kes) { const q = (k) => this.sql.exec(`SELECT * FROM igraci WHERE sakrij = 0 ORDER BY ${k} DESC LIMIT ${NA_LISTI}`).toArray().map((r) => this.red(r)); this.kes = { vece: q('best'), legende: q('uk'), n: this.sql.exec('SELECT count(*) AS n FROM igraci WHERE sakrij = 0').one().n }; }
    return this.kes;
  }
  nadji(id) { return this.sql.exec('SELECT * FROM igraci WHERE id = ?', id).toArray()[0]; }
  odgovor(id) {
    const r = id && this.nadji(id), o = { ...this.liste() }; if (r && !r.sakrij) { const m = (k) => this.sql.exec(`SELECT count(*) AS n FROM igraci WHERE sakrij = 0 AND ${k} > ?`, r[k]).one().n + 1; o.ja = { ...this.red(r), mv: m('best'), ml: m('uk') }; } return json(o);
  }
  async fetch(req) {
    if (req.method !== 'POST') return this.odgovor(''); const t = await req.text(); if (t.length > 3000) return json({ greska: 'predugo' }, 413); let m; try { m = JSON.parse(t); } catch { m = null; } if (!m || typeof m !== 'object') return json({ greska: 'loš zahtev' }, 400);
    if (typeof m.k !== 'string' || !/^[0-9a-f]{32}$/.test(m.k)) return this.odgovor(''); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kst:' + m.k)), id = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    let r = this.nadji(id); if (r && typeof m.javno === 'boolean' && r.sakrij !== (m.javno ? 0 : 1)) { this.sql.exec('UPDATE igraci SET sakrij = ? WHERE id = ?', m.javno ? 0 : 1, id); this.kes = null; }
    if (Array.isArray(m.r) && m.r.length && m.javno !== false) {
      const sad = Date.now(), ip = req.headers.get('CF-Connecting-IP') || '?', z = this.zadnji.get(id) || 0; if (sad - z < 3000) return json({ greska: 'polako' }, 429); if (this.zadnji.size > 5000) this.zadnji.clear(); this.zadnji.set(id, sad);
      if (!r) { const q = this.novi.get(ip) || { t: sad, n: 0 }; if (sad - q.t > 3600e3) { q.t = sad; q.n = 0; } if (++q.n > 60) return json({ greska: 'previše novih igrača' }, 429); if (this.novi.size > 5000) this.novi.clear(); this.novi.set(ip, q); }
      const ime = String(m.ime || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 12) || 'Bezimeni', dan = new Date().toISOString().slice(0, 10), noci = r ? JSON.parse(r.noci) : []; let { best = -1, kraj = '', uk = 0, vece = 0 } = r || {}, bd = r ? r.dan : dan, ima = false;
      for (const x of m.r.slice(0, 10)) { const n = String((x && x.n) || '').slice(0, 16), s = Number(x && x.s); if (!n || noci.includes(n) || !Number.isInteger(s) || s < 0 || s > MAX_SKOR) continue; noci.push(n); ima = true; uk += s; vece++; if (s > best) { best = s; bd = dan; kraj = KRAJEVI.test(x.kraj || '') ? x.kraj || '' : ''; } }
      if (ima) { this.sql.exec('INSERT OR REPLACE INTO igraci (id, ime, best, kraj, dan, uk, vece, tr, sakrij, noci) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)', id, ime, best, kraj, bd, uk, vece, Math.max(r ? r.tr : 0, broj(m.tr, 40)), JSON.stringify(noci.slice(-30))); this.kes = null; }
    }
    return this.odgovor(id);
  }
}
