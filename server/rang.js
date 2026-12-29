// Rang lista svih igrača „Preživi KST”: jedan Durable Object sa malom bazom.
import { DurableObject } from 'cloudflare:workers';

const MAX_SKOR = 40000, NA_LISTI = 50, KRAJEVI = /^[a-z]{0,12}$/;
const CIR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'dj', е: 'e', ж: 'z', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'dz', ш: 's' };
const cisto = (t) => String(t || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 12).trim();
const kljuc = (t) => [...cisto(t).toLowerCase()].map((c) => CIR[c] ?? c).join('').replace(/đ/g, 'dj').normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');   // „Žare”, „zare” i „Жаре” su isto ime
const SLOVA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', noviKod = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => SLOVA[b % 32]).join('');
const broj = (v, m) => Math.max(0, Math.min(m, Math.floor(+v) || 0));
export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export class Rang extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.kes = null; this.novi = new Map(); this.pokusaji = new Map(); this.zadnji = new Map();
    this.sql.exec(`CREATE TABLE IF NOT EXISTS igraci (id TEXT PRIMARY KEY, ime TEXT NOT NULL, best INTEGER NOT NULL, kraj TEXT NOT NULL, dan TEXT NOT NULL, uk INTEGER NOT NULL, vece INTEGER NOT NULL, tr INTEGER NOT NULL, sakrij INTEGER NOT NULL DEFAULT 0, noci TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS po_best ON igraci (sakrij, best DESC); CREATE INDEX IF NOT EXISTS po_uk ON igraci (sakrij, uk DESC);
      CREATE TABLE IF NOT EXISTS nalozi (id TEXT PRIMARY KEY, ime TEXT NOT NULL, kljuc TEXT NOT NULL UNIQUE, kod TEXT NOT NULL); CREATE TABLE IF NOT EXISTS uredjaji (id TEXT PRIMARY KEY, igrac TEXT NOT NULL);`);
  }
  red(r) { return { p: r.id.slice(0, 8), ime: r.ime, best: r.best, dan: r.dan, uk: r.uk, vece: r.vece, tr: r.tr }; }
  liste() {
    if (!this.kes) { const q = (k) => this.sql.exec(`SELECT * FROM igraci WHERE sakrij = 0 ORDER BY ${k} DESC LIMIT ${NA_LISTI}`).toArray().map((r) => this.red(r)); this.kes = { vece: q('best'), legende: q('uk'), n: this.sql.exec('SELECT count(*) AS n FROM igraci WHERE sakrij = 0').one().n }; }
    return this.kes;
  }
  nadji(id) { return this.sql.exec('SELECT * FROM igraci WHERE id = ?', id).toArray()[0]; }
  nalog(id) { return this.sql.exec('SELECT * FROM nalozi WHERE id = ?', id).toArray()[0]; }
  vlasnik(k) { return this.sql.exec('SELECT * FROM nalozi WHERE kljuc = ?', k).toArray()[0]; }
  cesto(mapa, key, max, ms) { const t = Date.now(), q = mapa.get(key); if (!q || t - q.t > ms) { if (mapa.size > 5000) mapa.clear(); mapa.set(key, { t, n: 1 }); return false; } return ++q.n > max; }
  uzmi(id, ime) {   // vraća false ako je ime tuđe
    const k = kljuc(ime); if (!k) return false; const v = this.vlasnik(k), n = this.nalog(id); if (v && v.id !== id) return false; if (n && n.ime === cisto(ime)) return true;
    if (n) this.sql.exec('UPDATE nalozi SET ime = ?, kljuc = ? WHERE id = ?', cisto(ime), k, id); else this.sql.exec('INSERT INTO nalozi (id, ime, kljuc, kod) VALUES (?, ?, ?, ?)', id, cisto(ime), k, noviKod());
    this.sql.exec('UPDATE igraci SET ime = ? WHERE id = ?', cisto(ime), id); this.kes = null; return true;
  }
  slobodno(ime) { for (let i = 2; i < 1000; i++) { const s = ' ' + i, p = cisto(ime).slice(0, 12 - s.length).trim() + s; if (!this.vlasnik(kljuc(p))) return p; } return ''; }
  spoji(id, uredjaj, ime, kod) {   // drugi uređaj istog igrača: poeni se sabiraju
    const n = this.vlasnik(kljuc(ime)); if (!n || n.kod !== kod) return false; if (n.id === id) return true;
    const a = this.nadji(n.id), b = this.nadji(id);
    if (b) { const t = b.best > (a ? a.best : -1) ? b : a, noci = JSON.stringify([...(a ? JSON.parse(a.noci) : []), ...JSON.parse(b.noci)].slice(-60)); this.sql.exec('INSERT OR REPLACE INTO igraci (id, ime, best, kraj, dan, uk, vece, tr, sakrij, noci) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', n.id, n.ime, t.best, t.kraj, t.dan, b.uk + (a ? a.uk : 0), b.vece + (a ? a.vece : 0), Math.max(b.tr, a ? a.tr : 0), a ? a.sakrij : b.sakrij, noci); }
    this.sql.exec('DELETE FROM igraci WHERE id = ?', id); this.sql.exec('DELETE FROM nalozi WHERE id = ?', id); this.sql.exec('UPDATE uredjaji SET igrac = ? WHERE igrac = ?', n.id, id); this.sql.exec('INSERT OR REPLACE INTO uredjaji (id, igrac) VALUES (?, ?)', uredjaj, n.id); this.kes = null; return true;
  }
  odgovor(id) {
    const r = id && this.nadji(id), o = { ...this.liste() }; if (r && !r.sakrij) { const m = (k) => this.sql.exec(`SELECT count(*) AS n FROM igraci WHERE sakrij = 0 AND ${k} > ?`, r[k]).one().n + 1; o.ja = { ...this.red(r), mv: m('best'), ml: m('uk') }; } const n = id && this.nalog(id); if (n) o.moj = { ime: n.ime, kod: n.kod }; return json(o);
  }
  async fetch(req) {
    if (req.method !== 'POST') return this.odgovor(''); const t = await req.text(); if (t.length > 3000) return json({ greska: 'predugo' }, 413); let m; try { m = JSON.parse(t); } catch { m = null; } if (!m || typeof m !== 'object') return json({ greska: 'loš zahtev' }, 400);
    if (typeof m.k !== 'string' || !/^[0-9a-f]{32}$/.test(m.k)) return this.odgovor(''); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kst:' + m.k)), uredjaj = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32), ip = req.headers.get('CF-Connecting-IP') || '?';
    let id = (this.sql.exec('SELECT igrac FROM uredjaji WHERE id = ?', uredjaj).toArray()[0] || { igrac: uredjaj }).igrac;
    if (typeof m.kod === 'string') {
      if (this.cesto(this.pokusaji, 'ip' + ip, 10, 600e3) || this.cesto(this.pokusaji, 'ime' + kljuc(m.ime), 30, 3600e3)) return json({ greska: 'Previše pokušaja. Probaj za deset minuta.' }, 429);
      if (!this.spoji(id, uredjaj, m.ime, m.kod.toUpperCase().replace(/[^A-Z0-9]/g, ''))) return json({ greska: 'Ime i kod se ne slažu.' }, 403); return this.odgovor(this.vlasnik(kljuc(m.ime)).id);
    }
    if (m.uzmi) {
      if (!kljuc(m.ime)) return json({ greska: 'Ime mora da ima bar jedno slovo.' }, 400); if (!this.nalog(id) && this.cesto(this.novi, 'n' + ip, 60, 3600e3)) return json({ greska: 'Previše novih igrača odavde. Probaj kasnije.' }, 429);
      if (!this.uzmi(id, m.ime)) return json({ zauzeto: true, predlog: this.slobodno(m.ime) }, 409); return this.odgovor(id);
    }
    let r = this.nadji(id); if (r && typeof m.javno === 'boolean' && r.sakrij !== (m.javno ? 0 : 1)) { this.sql.exec('UPDATE igraci SET sakrij = ? WHERE id = ?', m.javno ? 0 : 1, id); this.kes = null; }
    if (Array.isArray(m.r) && m.r.length && m.javno !== false) {
      const sad = Date.now(), z = this.zadnji.get(uredjaj) || 0; if (sad - z < 3000) return json({ greska: 'polako' }, 429); if (this.zadnji.size > 5000) this.zadnji.clear(); this.zadnji.set(uredjaj, sad);
      if (!r && this.cesto(this.novi, ip, 60, 3600e3)) return json({ greska: 'previše novih igrača' }, 429);
      if (kljuc(m.ime) && !this.nalog(id) && !this.uzmi(id, m.ime)) this.uzmi(id, this.slobodno(m.ime));   // igrao bez neta sa tuđim imenom
      const ime = (this.nalog(id) || { ime: 'Bezimeni' }).ime, dan = new Date().toISOString().slice(0, 10), noci = r ? JSON.parse(r.noci) : []; let { best = -1, kraj = '', uk = 0, vece = 0 } = r || {}, bd = r ? r.dan : dan, ima = false;
      for (const x of m.r.slice(0, 10)) { const n = String((x && x.n) || '').slice(0, 16), s = Number(x && x.s); if (!n || noci.includes(n) || !Number.isInteger(s) || s < 0 || s > MAX_SKOR) continue; noci.push(n); ima = true; uk += s; vece++; if (s > best) { best = s; bd = dan; kraj = KRAJEVI.test(x.kraj || '') ? x.kraj || '' : ''; } }
      if (ima) { this.sql.exec('INSERT OR REPLACE INTO igraci (id, ime, best, kraj, dan, uk, vece, tr, sakrij, noci) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)', id, ime, best, kraj, bd, uk, vece, Math.max(r ? r.tr : 0, broj(m.tr, 40)), JSON.stringify(noci.slice(-60))); this.kes = null; }
    }
    return this.odgovor(id);
  }
}
