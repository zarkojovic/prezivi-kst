# prezivi-kst

Igra je u `public/`, server za sobe u `server/soba.js` (Cloudflare Durable Object, jedan po kodu sobe).
Test veze sa sobom: `/proba` (iz telefona) i `/soba/provera` (server sam sa sobom).

Rang lista svih igrača: `server/rang.js` (Durable Object sa SQLite bazom), adresa `/rang`.
