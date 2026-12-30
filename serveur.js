const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
let ADMIN = process.env.ADMIN_PASSWORD, PORT = process.env.PORT || 3000;
if (!ADMIN || ADMIN.length < 8) { console.error('Définissez ADMIN_PASSWORD (8 caractères minimum).'); process.exit(1); }
const FICHIER = process.env.DATA || path.join(__dirname, 'donnees.json');
const db = fs.existsSync(FICHIER) ? JSON.parse(fs.readFileSync(FICHIER)) : { users: {}, appels: [] };
const sauver = () => { fs.writeFileSync(FICHIER + '.tmp', JSON.stringify(db)); fs.renameSync(FICHIER + '.tmp', FICHIER); };
const hacher = (mdp, sel) => crypto.scryptSync(mdp, sel, 32).toString('hex');
const egal = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
db.conso ||= {}; db.positions ||= {};
const debits = new Map(), jour = () => new Date().toISOString().slice(0, 10);
function compter(u, env, recu) {
  const j = db.conso[jour()] ||= {}, c = j[u] ||= { env: 0, recu: 0 };
  c.env += env; c.recu += recu;
}
// Derrière Caddy (local), l'adresse réelle du visiteur est dans X-Forwarded-For
const adresse = req => { const a = req.socket.remoteAddress; return /^(::1|(::ffff:)?127\.)/.test(a) ? String(req.headers['x-forwarded-for'] || a).split(',').pop().trim() : a; };
const ice = process.env.TURN_URL ? [{ urls: process.env.TURN_URL, username: process.env.TURN_USER, credential: process.env.TURN_PASS }] : [];
const DOSSIER = path.dirname(FICHIER), recs = new Map();
const media = f => path.join(DOSSIER, 'enregistrements', path.basename(f));
fs.mkdirSync(path.join(DOSSIER, 'enregistrements'), { recursive: true });
function archiver(de, vers, texte, f) {
  if (!db.enreg) return;
  let fichier, nom;
  if (f) {
    nom = f.nom; fichier = crypto.randomUUID() + (path.extname(f.nom).replace(/[^.\w]/g, '').slice(0, 8) || '.bin');
    const note = e => e && console.error(e.message);
    if (estDepot(f.url)) fs.copyFile(path.join(DEPOT, path.basename(f.url)), media(fichier), note);
    else fs.writeFile(media(fichier), Buffer.from(f.url.slice(f.url.indexOf('base64,') + 7), 'base64'), note);
  }
  (db.archive ||= []).push({ de, vers, texte, fichier, nom, t: Date.now() });
  db.archive = db.archive.slice(-5000);
}
// Gros fichiers : déposés par HTTP, lien impossible à deviner, effacés après 30 jours
const DEPOT = path.join(DOSSIER, 'depot'), jetons = new Map();
fs.mkdirSync(DEPOT, { recursive: true });
const TYPES = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.pdf': 'application/pdf' };
const estDepot = x => /^\/depot\/[\w-]+(\.\w{1,8})?$/.test(x);
setInterval(() => { for (const f of fs.readdirSync(DEPOT)) { const p = path.join(DEPOT, f); if (Date.now() - fs.statSync(p).mtimeMs > 30 * 864e5 && !(db.boite || []).some(x => x.fichier?.url === '/depot/' + f)) fs.rmSync(p, { force: true }); } }, 3600e3);
function depot(req, res) {
  const url = new URL(req.url, 'http://x'), cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'X-Jeton, Content-Type', 'Access-Control-Allow-Methods': 'POST', 'X-Content-Type-Options': 'nosniff' };
  const fin = (code, corps = '') => { res.writeHead(code, cors); res.end(corps); };
  if (req.method === 'OPTIONS') return fin(204);
  if (req.method === 'POST' && url.pathname === '/depot') {
    if (!jetons.has(req.headers['x-jeton'])) return fin(401);
    if (Number(req.headers['content-length']) > 5e8) return fin(413);
    const nom = crypto.randomUUID() + path.extname(url.searchParams.get('nom') || '').toLowerCase().replace(/[^.\w]/g, '').slice(0, 9);
    const p = path.join(DEPOT, nom), sortie = fs.createWriteStream(p);
    let taille = 0;
    req.on('data', c => { taille += c.length; if (taille > 5e8) req.destroy(); });
    req.on('aborted', () => { sortie.destroy(); fs.rmSync(p, { force: true }); });
    sortie.on('error', () => fin(507));
    sortie.on('finish', () => fin(200, '/depot/' + nom));
    return req.pipe(sortie);
  }
  const p = path.join(DEPOT, path.basename(url.pathname));
  if (req.method !== 'GET' || !estDepot(url.pathname) || !fs.existsSync(p)) return fin(404);
  const taille = fs.statSync(p).size, type = TYPES[path.extname(p)] || 'application/octet-stream', dl = url.searchParams.get('dl');
  const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  const debut = r ? Number(r[1]) : 0, bout = r && r[2] ? Math.min(Number(r[2]), taille - 1) : taille - 1;
  if (debut > bout) return fin(416);
  res.writeHead(r ? 206 : 200, { ...cors, 'Content-Type': type, 'Content-Length': bout - debut + 1, 'Accept-Ranges': 'bytes',
    ...(r && { 'Content-Range': `bytes ${debut}-${bout}/${taille}` }), ...(dl !== null && { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(dl) }) });
  fs.createReadStream(p, { start: debut, end: bout }).pipe(res);
}
/* Groupes de discussion */
const mesGroupes = u => ({ t: 'groupes', liste: Object.entries(db.groupes ||= {}).filter(([, g]) => g.membres.includes(u)).map(([id, g]) => ({ id, ...g })) });
function groupe(u, m) {
  db.groupes ||= {};
  const existe = v => Object.hasOwn(db.users, v);
  let g = Object.hasOwn(db.groupes, m.id) ? db.groupes[m.id] : null, touches = [];
  if (m.action === 'creer') {
    const nom = String(m.nom || '').trim().slice(0, 40);
    if (!nom) return;
    g = db.groupes['g:' + crypto.randomUUID()] = { nom, admins: [u], membres: [...new Set([u, ...[].concat(m.membres).filter(existe)])].slice(0, 60) };
  } else if (!g || !g.membres.includes(u)) return;
  else {
    touches = [...g.membres];
    const admin = g.admins.includes(u), v = m.qui;
    if (m.action === 'quitter') g.membres = g.membres.filter(x => x !== u);
    else if (!admin || !existe(v)) return;
    else if (m.action === 'ajouter' && !g.membres.includes(v) && g.membres.length < 60) g.membres.push(v);
    else if (m.action === 'retirer') g.membres = g.membres.filter(x => x !== v);
    else if (m.action === 'admin' && g.membres.includes(v)) g.admins = g.admins.includes(v) ? g.admins.filter(x => x !== v) : [...g.admins, v];
    g.admins = g.admins.filter(x => g.membres.includes(x));
    if (!g.admins.length && g.membres.length) g.admins = [g.membres[0]];
    if (!g.membres.length) delete db.groupes[m.id];
  }
  for (const v of new Set([...touches, ...g.membres])) envoyer(v, mesGroupes(v));
  sauver();
}
function versGroupe(u, id, message) {
  const g = Object.hasOwn(db.groupes || {}, id) && db.groupes[id];
  if (!g || !g.membres.includes(u)) return false;
  for (const v of g.membres) if (v !== u) livrer(v, { ...message, de: u, groupe: id });
  return true;
}
const enLigne = new Map(), attente = new Map(), salles = new Map(), echecs = new Map();

// 10 échecs par adresse : blocage de 5 minutes
const bloque = ip => { const e = echecs.get(ip); return e && e.n >= 10 && Date.now() - e.t < 3e5; };
const echec = ip => { const e = echecs.get(ip); echecs.set(ip, { n: e && Date.now() - e.t < 3e5 ? e.n + 1 : 1, t: Date.now() }); };

const envoyer = (u, m) => { const ws = enLigne.get(u); if (ws) { const t = JSON.stringify(m); compter(u, 0, Buffer.byteLength(t)); ws.send(t); } return !!ws; };
function livrer(u, m) {
  if (envoyer(u, m)) return;
  const file = attente.get(u) || [];
  file.push(m); attente.set(u, file.slice(-100));
}
const annuaire = () => { for (const u of enLigne.keys()) envoyer(u, { t: 'annuaire', liste: Object.keys(db.users).map(n => ({ n, nom: db.users[n].nom, ligne: enLigne.has(n) })) }); };

/* Appels : une salle regroupe les participants d'un appel ou d'une réunion */
function cloturer(id) {
  const s = salles.get(id);
  clearTimeout(s.minuteur);
  for (const u of new Set([...s.membres, ...s.invites])) envoyer(u, { t: 'fin', salle: id });
  s.log.statut = s.log.repondu ? 'terminé' : 'manqué';
  s.log.duree = s.log.repondu ? Math.round((Date.now() - s.log.repondu) / 1000) : 0;
  salles.delete(id); sauver();
}
function quitter(u) {
  for (const [id, s] of salles) {
    if (!s.membres.delete(u) && !s.invites.has(u)) continue;
    s.invites.delete(u);
    for (const v of s.membres) envoyer(v, { t: 'parti', salle: id, de: u });
    if (s.membres.size === 0 || (s.membres.size === 1 && s.invites.size === 0)) cloturer(id);
  }
}
const occupe = u => [...salles.values()].some(s => s.membres.has(u) || s.invites.has(u));

// Circulation récente (sans le contenu) pour les graphiques
const flux = [];
function noter(de, vers, type, octets) { flux.push({ de, vers, type, octets, t: Date.now() }); (db.historique ||= []).push({ de, vers, type, octets, t: Date.now() }); db.historique = db.historique.slice(-1000); if (flux.length > 200) flux.shift(); }
function traiter(u, m) {
  const num = v => Number.isFinite(v) && v >= 0 && v < 1e9 ? v : 0;
  if (m.t === 'stats') {
    const e = num(m.env), r = num(m.recu);
    compter(u, e, r); debits.set(u, { kbps: Math.round((e + r) * 8 / 5000), t: Date.now() });
  } else if (m.t === 'position') {
    if (Number.isFinite(m.lat) && Math.abs(m.lat) <= 90 && Number.isFinite(m.lon) && Math.abs(m.lon) <= 180)
      db.positions[u] = { lat: m.lat, lon: m.lon, precision: num(m.precision), date: new Date().toISOString() };
  } else if (m.t === 'msg' || m.t === 'diffuser') {
    const texte = typeof m.texte === 'string' ? m.texte.slice(0, 5000) : undefined;
    const f = m.fichier && typeof m.fichier.url === 'string' && (estDepot(m.fichier.url) || (m.fichier.url.startsWith('data:') && m.fichier.url.length < 35e6))
      ? { nom: String(m.fichier.nom).slice(0, 200), url: m.fichier.url } : undefined;
    if (!texte && !f) return;
    if (m.t === 'msg' && String(m.to).startsWith('g:')) {
      if (versGroupe(u, m.to, { t: 'msg', texte, fichier: f, id: String(m.id || '').slice(0, 40) })) archiver(u, db.groupes[m.to].nom, texte, f);
      return;
    }
    const taille = f ? f.url.length : texte.length;
    if (m.t === 'msg') { if (db.users[m.to]) archiver(u, m.to, texte, f), noter(u, m.to, f ? 'fichier' : 'message', taille), livrer(m.to, { t: 'msg', de: u, texte, fichier: f, id: String(m.id || '').slice(0, 40) }); return; }
    if (!db.users[u].diffusion) return envoyer(u, { t: 'info', texte: 'Diffusion non autorisée.' });
    archiver(u, 'tous', texte, f);
    for (const v of Object.keys(db.users)) if (v !== u) noter(u, v, 'diffusion', taille), livrer(v, { t: 'msg', de: u, texte, fichier: f, diffusion: true });
    envoyer(u, { t: 'info', texte: 'Message envoyé à tout le monde.' });
  } else if (m.t === 'rec') {
    if (db.enreg && recs.get(m.salle) === u && typeof m.data === 'string') {
      const f = media(m.salle + '.webm');
      if (!fs.existsSync(f) || fs.statSync(f).size < 3e8) fs.appendFileSync(f, Buffer.from(m.data, 'base64'));
    }
  } else if (m.t === 'suppr' || m.t === 'modif') {
    if (String(m.to).startsWith('g:')) versGroupe(u, m.to, { t: m.t, id: String(m.id), texte: String(m.texte || '').slice(0, 5000) });
    else if (Object.hasOwn(db.users, m.to)) livrer(m.to, { t: m.t, de: u, id: String(m.id), texte: String(m.texte || '').slice(0, 5000) });
  } else if (m.t === 'ajouter' || m.t === 'retirer') {
    const s = salles.get(m.salle), v = m.to;
    if (!s || s.chef !== u || v === u) return;
    if (m.t === 'ajouter') {
      if (!enLigne.has(v) || occupe(v) || s.membres.size + s.invites.size >= (s.log.video ? 6 : 60)) return envoyer(u, { t: 'info', texte: 'Ajout impossible : occupé, hors ligne ou réunion pleine.' });
      s.invites.add(v); s.log.vers.push(v); envoyer(v, { t: 'appel', salle: m.salle, de: u, video: s.log.video });
    } else if (s.membres.delete(v) || s.invites.delete(v)) {
      envoyer(v, { t: 'fin', salle: m.salle, info: 'Vous avez été retiré de la réunion.' });
      for (const w of s.membres) envoyer(w, { t: 'parti', salle: m.salle, de: v });
    }
  } else if (m.t === 'sugg' || m.t === 'boite') {
    // Aucun auteur n'est enregistré : seul l'expéditeur connaît la clé « id » de sa suggestion
    db.boite ||= [];
    const liste = () => ({ t: 'boite', liste: db.boite.map(({ n, texte, jour, fichier }) => ({ n, texte, jour, fichier })).reverse() });
    if (m.t === 'sugg') {
      const texte = String(m.texte || '').slice(0, 2000), x = db.boite.find(y => y.cle === m.id);
      const fichier = m.fichier && estDepot(String(m.fichier.url)) ? { url: m.fichier.url, nom: String(m.fichier.nom).slice(0, 80) } : undefined;
      const oter = y => y?.fichier && fs.rmSync(path.join(DEPOT, path.basename(y.fichier.url)), { force: true });
      if (m.action === 'envoyer' && (texte || fichier) && !x) db.boite.push({ n: crypto.randomUUID(), cle: String(m.id).slice(0, 60), texte, fichier, jour: jour() });
      else if (m.action === 'modifier' && x && (texte || fichier)) { if (x.fichier?.url !== fichier?.url) oter(x); x.texte = texte; x.fichier = fichier; }
      else if (m.action === 'supprimer' && x) { oter(x); db.boite.splice(db.boite.indexOf(x), 1); }
      else if (m.action === 'retirer' && db.users[u].boite) oter(db.boite.find(y => y.n === m.n)), db.boite = db.boite.filter(y => y.n !== m.n);
      db.boite = db.boite.slice(-2000); sauver();
    }
    if (db.users[u].boite && (m.t === 'boite' || m.action === 'retirer')) envoyer(u, liste());
  } else if (m.t === 'groupe') {
    groupe(u, m);
  } else if (m.t === 'lu') {
    if (Object.hasOwn(db.users, m.to) && Array.isArray(m.ids)) livrer(m.to, { t: 'lu', de: u, ids: m.ids.slice(0, 200).map(String) });
  } else if (m.t === 'inviter') {
    const cibles = [...new Set([].concat(m.to))].filter(v => v !== u && enLigne.has(v) && !occupe(v)).slice(0, m.video ? 5 : 59);
    if (occupe(u)) return;
    const log = { de: u, vers: [].concat(m.to).slice(0, 59).map(String), video: !!m.video, debut: new Date().toISOString(), statut: 'en cours', duree: 0 };
    db.appels.push(log); db.appels = db.appels.slice(-5000);
    if (!cibles.length) { log.statut = 'indisponible'; sauver(); return envoyer(u, { t: 'fin', info: 'Correspondant hors ligne ou occupé.' }); }
    const id = crypto.randomUUID();
    const s = { membres: new Set([u]), invites: new Set(cibles), log };
    s.minuteur = setTimeout(() => { for (const v of s.invites) envoyer(v, { t: 'fin', salle: id }); s.invites.clear(); if (s.membres.size < 2) cloturer(id); }, 40000);
    if (db.enreg) { log.fichier = id + '.webm'; recs.set(id, u); }
    s.chef = u;
    salles.set(id, s); sauver();
    envoyer(u, { t: 'salle', salle: id });
    for (const v of cibles) envoyer(v, { t: 'appel', salle: id, de: u, video: !!m.video });
  } else if (m.t === 'accepter') {
    const s = salles.get(m.salle);
    if (!s || !s.invites.delete(u)) return envoyer(u, { t: 'fin', salle: m.salle });
    envoyer(u, { t: 'membres', salle: m.salle, liste: [...s.membres] });
    s.membres.add(u); s.log.repondu ||= Date.now();
  } else if (m.t === 'signal') {
    const s = salles.get(m.salle);
    if (s && s.membres.has(u) && s.membres.has(m.to)) envoyer(m.to, { t: 'signal', salle: m.salle, de: u, data: m.data });
  } else if (m.t === 'salle-msg') {
    const s = salles.get(m.salle);
    if (!s || !s.membres.has(u)) return;
    const x = { t: 'salle-msg', salle: m.salle, de: u, texte: typeof m.texte === 'string' ? m.texte.slice(0, 1000) : undefined, main: typeof m.main === 'boolean' ? m.main : undefined };
    for (const v of s.membres) if (v !== u) envoyer(v, x);
  } else if (m.t === 'quitter') quitter(u);
}

/* Administration */
async function api(req, res) {
  if (req.url.startsWith('/depot')) return depot(req, res);
  const rep = (code, obj, type) => { res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' }); res.end(type ? obj : JSON.stringify(obj)); };
  if (req.method === 'GET' && req.url === '/') return rep(200, fs.readFileSync(path.join(__dirname, 'admin.html')), 'text/html; charset=utf-8');
  if (req.method === 'GET' && req.url === '/telecharger') {
    const exe = path.join(__dirname, 'telecharger', 'COODEFI-PHONE-Setup.exe');
    if (!fs.existsSync(exe)) return rep(404, { erreur: 'Installateur absent.' });
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(exe).size, 'Content-Disposition': 'attachment; filename="COODEFI-PHONE-Setup.exe"' });
    return fs.createReadStream(exe).pipe(res);
  }
  // Téléphone dans le navigateur
  if (req.method === 'GET' && req.url === '/phone') return rep(200, fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
    .replace('<head>', '<head><meta name="viewport" content="width=device-width,initial-scale=1">')
    .replace('<script src="app.js">', '<script src="web.js"></script><script src="app.js">'), 'text/html; charset=utf-8');
  if (req.method === 'GET' && req.url === '/logo.png') return rep(200, fs.readFileSync(path.join(__dirname, 'logo.png')), 'image/png');
  if (req.method === 'GET' && (req.url === '/app.js' || req.url === '/web.js')) return rep(200, fs.readFileSync(path.join(__dirname, req.url.slice(1))), 'text/javascript; charset=utf-8');
  const ip = adresse(req);
  if (bloque(ip)) return rep(429, { erreur: 'Trop d’essais. Attendez 5 minutes.' });
  if (!egal(String(req.headers['x-admin'] || ''), encodeURIComponent(ADMIN))) { echec(ip); return rep(401, { erreur: 'Mot de passe administrateur incorrect.' }); }
  if (req.method === 'GET' && req.url === '/api/users') return rep(200, Object.entries(db.users).map(([n, x]) => ({ n, diffusion: x.diffusion, ligne: enLigne.has(n) })));
  if (req.method === 'GET' && req.url === '/api/etat') return rep(200, {
    users: Object.entries(db.users).map(([n, x]) => ({ n, nom: x.nom || '', diffusion: x.diffusion, boite: !!x.boite, ligne: enLigne.has(n), position: db.positions[n],
      env: 0, recu: 0, ...db.conso[jour()]?.[n], kbps: Date.now() - (debits.get(n)?.t || 0) < 12000 ? debits.get(n).kbps : 0 })),
    actifs: [...salles].map(([id, s]) => ({ id, de: s.log.de, membres: [...s.membres], invites: [...s.invites], video: s.log.video, debut: s.log.debut })),
    flux: flux.filter(x => Date.now() - x.t < 60000), historique: (db.historique || []).slice(-200).reverse(), enreg: !!db.enreg, archive: (db.archive || []).slice(-200).reverse(), appels: db.appels.slice(-1000).reverse() });
  if (req.method === 'POST' && req.url.startsWith('/api/couper/')) {
    const id = req.url.slice(12);
    if (salles.has(id)) cloturer(id);
    return rep(200, { ok: true });
  }
  if (req.method === 'POST' && req.url === '/api/flux/effacer') { db.historique = []; flux.length = 0; sauver(); return rep(200, { ok: true }); }
  if (req.method === 'POST' && req.url === '/api/admin') {
    let c = '';
    for await (const x of req) { c += x; if (c.length > 1000) return req.destroy(); }
    let mdp; try { mdp = String(JSON.parse(c).mdp || ''); } catch { return rep(400, { erreur: 'Données invalides' }); }
    if (mdp.length < 8) return rep(400, { erreur: 'Mot de passe admin : 8 caractères minimum.' });
    ADMIN = mdp; process.emit('coodefi-admin', mdp); return rep(200, { ok: true });
  }
  if (req.method === 'GET' && req.url.startsWith('/api/media/')) {
    const f = media(req.url.slice(11));
    return fs.existsSync(f) && fs.statSync(f).isFile() ? rep(200, fs.readFileSync(f), 'application/octet-stream') : rep(404, { erreur: 'Fichier absent.' });
  }
  if (req.method === 'POST' && (req.url === '/api/enreg' || req.url === '/api/effacer')) {
    let c = '';
    for await (const x of req) { c += x; if (c.length > 1000) return req.destroy(); }
    let d; try { d = JSON.parse(c); } catch { return rep(400, { erreur: 'Données invalides' }); }
    const oter = f => f && fs.rmSync(media(f), { force: true });
    if (req.url === '/api/enreg') { db.enreg = !!d.actif; for (const u of enLigne.keys()) envoyer(u, { t: 'enreg', actif: db.enreg }); }
    else if (d.messages) { (db.archive || []).forEach(a => oter(a.fichier)); db.archive = []; }
    else for (const a of db.appels) if (a.fichier === d.f) { oter(a.fichier); delete a.fichier; }
    sauver(); return rep(200, { ok: true });
  }
  if (req.url !== '/api/users' || !['POST', 'DELETE'].includes(req.method)) return rep(404, { erreur: 'Introuvable' });
  let corps = '';
  for await (const c of req) { corps += c; if (corps.length > 1e4) return req.destroy(); }
  let d; try { d = JSON.parse(corps); } catch { return rep(400, { erreur: 'Données invalides' }); }
  const n = String(d.n || '');
  if (n.toLowerCase() === 'admin' || !/^(?!__)[\w.-]{2,30}$/.test(n)) return rep(400, { erreur: 'Nom : 2 à 30 lettres, chiffres, points ou tirets.' });
  const x = Object.hasOwn(db.users, n) ? db.users[n] : null;
  const couper = () => { quitter(n); enLigne.get(n)?.close(4001); };
  if (req.method === 'DELETE') { couper(); delete db.users[n]; delete db.positions[n]; for (const g of Object.values(db.groupes || {})) { g.membres = g.membres.filter(x => x !== n); g.admins = g.admins.filter(x => x !== n); } attente.delete(n); }
  else {
    if (d.nouveau && x) return rep(409, { erreur: 'Cet utilisateur existe déjà.' });
    if ((!x || d.mdp) && String(d.mdp || '').length < 6) return rep(400, { erreur: 'Mot de passe : 6 caractères minimum.' });
    const user = x || (db.users[n] = { diffusion: false });
    if (d.mdp) { user.sel = crypto.randomBytes(16).toString('hex'); user.hash = hacher(String(d.mdp), user.sel); if (x) couper(); }
    if (typeof d.nom === 'string') user.nom = d.nom.trim().slice(0, 60);
    if (typeof d.boite === 'boolean') { user.boite = d.boite; envoyer(n, { t: 'droits', diffusion: user.diffusion, boite: d.boite }); }
    if (typeof d.diffusion === 'boolean') { user.diffusion = d.diffusion; envoyer(n, { t: 'droits', diffusion: d.diffusion, boite: !!user.boite }); }
  }
  sauver(); annuaire(); rep(200, { ok: true });
}

const tls = process.env.CERT && { cert: fs.readFileSync(process.env.CERT), key: fs.readFileSync(process.env.KEY) };
const serveur = tls ? https.createServer(tls, api) : http.createServer(api);
const wss = new WebSocketServer({ server: serveur, maxPayload: 36e6 }).on('connection', (ws, req) => {
  let u;
  const delai = setTimeout(() => u || ws.close(), 10000);
  ws.on('error', () => {});
  ws.vivant = true; ws.on('pong', () => ws.vivant = true);
  ws.on('message', brut => {
    try {
      const m = JSON.parse(brut);
      if (u) { if (enLigne.get(u) !== ws) return; compter(u, brut.length, 0); return traiter(u, m); }
      const ip = adresse(req), x = Object.hasOwn(db.users, m.user) && db.users[m.user];
      if (bloque(ip) || m.t !== 'login' || !x || !egal(hacher(String(m.pass), x.sel), x.hash)) { echec(ip); return ws.close(4003); }
      u = m.user; clearTimeout(delai);
      enLigne.get(u)?.close(4002); quitter(u); enLigne.set(u, ws);
      const jeton = crypto.randomUUID(); jetons.set(jeton, u); ws.on('close', () => jetons.delete(jeton));
      envoyer(u, mesGroupes(u));
      envoyer(u, { t: 'ok', jeton, boite: !!x.boite, diffusion: x.diffusion, ice, enreg: !!db.enreg }); annuaire();
      for (const msg of attente.get(u) || []) envoyer(u, msg);
      attente.delete(u);
    } catch (e) { console.error(e.message); }
  });
  ws.on('close', () => { if (u && enLigne.get(u) === ws) { quitter(u); enLigne.delete(u); annuaire(); } });
});
wss.on('error', () => {});

// HTTPS (port 3443) : obligatoire pour le micro et la caméra dans un navigateur
function certificat() {
  const fichier = path.join(path.dirname(FICHIER), 'certificat.json');
  if (fs.existsSync(fichier)) return JSON.parse(fs.readFileSync(fichier));
  const ips = Object.values(require('os').networkInterfaces()).flat().filter(i => i.family === 'IPv4').map(i => ({ type: 7, ip: i.address }));
  const c = require('selfsigned').generate([{ name: 'commonName', value: 'COODEFI PHONE' }], { days: 825, keySize: 2048, algorithm: 'sha256',
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...ips] }] });
  const r = { key: c.private, cert: c.cert };
  fs.writeFileSync(fichier, JSON.stringify(r));
  return r;
}
const web = https.createServer(certificat(), api);
const wssWeb = new WebSocketServer({ server: web, maxPayload: 36e6 });
wssWeb.on('connection', (ws, req) => wss.emit('connection', ws, req));
wssWeb.on('error', () => {});
web.on('error', e => console.error(e.message));
serveur.on('error', e => console.error(e.message));
serveur.listen(PORT, () => {
  web.listen(Number(process.env.PORT_WEB) || 3443);
  setInterval(() => {
    for (const ws of [...wss.clients, ...wssWeb.clients]) { if (!ws.vivant) ws.terminate(); else { ws.vivant = false; ws.ping(); } }
    sauver();
  }, 30000);
  console.log(`COODEFI serveur : ${tls ? 'https' : 'http'}://localhost:${PORT}`);
});
module.exports = serveur;
