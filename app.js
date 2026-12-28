const $ = id => document.getElementById(id);
const fils = new Map(), pairs = new Map(), neufs = new Set();
const SLOGAN = '<span class="j">COOPEC COODEFI</span> <span class="b">: la promotion du gagne petit</span>';
let ice = [], relance, ws, compte, actif, annuaire = [], appel, flux, sonnerie, enregistreur;
const dire = o => ws?.readyState === 1 && ws.send(JSON.stringify(o));

let recherche = false, dernier = '';
const nomDe = n => annuaire.find(c => c.n === n)?.nom || n;
async function connecter() {
  clearTimeout(relance);
  if (recherche || (ws && ws.readyState < 2)) return;
  recherche = true;
  $('erreur').textContent = 'Recherche du serveur…';
  const adresse = $('serveur').value.trim() || await window.bureau.trouver() || dernier;
  recherche = false;
  if (!adresse) {
    $('serveur').hidden = false;
    $('erreur').textContent = 'Serveur introuvable. Vérifiez le réseau ou saisissez son adresse.';
    relance = setTimeout(connecter, 4000);
    return;
  }
  compte = { user: $('user').value.trim(), pass: $('pass').value, serveur: adresse };
  $('erreur').textContent = '';
  try { ws = new WebSocket(compte.serveur); } catch { $('erreur').textContent = 'Adresse du serveur invalide.'; return; }
  ws.onopen = () => dire({ t: 'login', user: compte.user, pass: compte.pass });
  ws.onmessage = e => recevoir(JSON.parse(e.data)).catch(x => { alert('Appel impossible : ' + x.message); raccrocher(); });
  ws.onclose = e => {
    finir();
    if ([4001, 4002, 4003].includes(e.code)) {
      $('appli').hidden = true; $('connexion').hidden = false;
      $('erreur').textContent = { 4001: 'Compte modifié ou supprimé.', 4002: 'Compte ouvert sur un autre poste.', 4003: 'Nom ou mot de passe refusé.' }[e.code];
    } else {
      $('etat').textContent = 'Serveur injoignable, nouvel essai…';
      $('erreur').textContent = 'Serveur injoignable.';
      relance = setTimeout(connecter, 4000);
    }
  };
}

async function recevoir(m) {
  if (m.t === 'ok') {
    ice = m.ice || [];
    $('connexion').hidden = true; $('appli').hidden = false;
    $('etat').textContent = 'En ligne : ' + compte.user;
    $('diffuser').hidden = !m.diffusion;
    window.bureau.save($('souvenir').checked ? compte : null);
    localiser();
  } else if (m.t === 'droits') $('diffuser').hidden = !m.diffusion;
  else if (m.t === 'annuaire') { annuaire = m.liste; liste(); }
  else if (m.t === 'info') alert(m.texte);
  else if (m.t === 'msg') {
    ajouter(m.de, { texte: (m.diffusion ? '📢 ' : '') + (m.texte || ''), fichier: m.fichier });
    if (m.diffusion) window.bureau.ring(true), setTimeout(() => appel?.entrant || window.bureau.ring(false), 2000);
  } else if (m.t === 'appel') {
    appel = { salle: m.salle, video: m.video, entrant: true };
    montrer(nomDe(m.de), 'Appel ' + (m.video ? 'vidéo' : 'audio') + ' entrant'); sonner('entrant');
  } else if (m.t === 'salle') { if (appel) appel.salle = m.salle; else dire({ t: 'quitter' }); }
  else if (m.t === 'fin') { if (appel && (!m.salle || m.salle === appel.salle)) { finir(); if (m.info) alert(m.info); } }
  else if (!appel || m.salle !== appel.salle) return;
  else if (m.t === 'membres') { for (const n of m.liste) await offrir(n); }
  else if (m.t === 'parti') { pairs.get(m.de)?.pc.close(); pairs.get(m.de)?.v.remove(); pairs.delete(m.de); }
  else if (m.t === 'signal') await signal(m.de, m.data);
}

/* Appels et réunions : une connexion WebRTC par participant */
// Sonnerie entrante : double coup 400 + 450 Hz. Retour d'appel : 425 Hz, 1,5 s puis 3,5 s de silence.
let audio;
function sonner(type) {
  window.bureau.ring(type === 'entrant'); clearInterval(sonnerie);
  audio?.close(); audio = null;
  if (!type) return;
  audio = new AudioContext();
  const ton = (freqs, debut, duree) => freqs.forEach(f => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f; g.gain.value = type === 'entrant' ? 0.3 : 0.1;
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + debut); o.stop(audio.currentTime + debut + duree);
  });
  const jouer = type === 'entrant' ? () => { ton([400, 450], 0, 0.4); ton([400, 450], 0.6, 0.4); } : () => ton([425], 0, 1.5);
  jouer(); sonnerie = setInterval(jouer, type === 'entrant' ? 3000 : 5000);
}
function montrer(qui, phase) {
  $('appel').hidden = false; $('qui').textContent = qui; $('phase').textContent = phase;
  $('repondre').hidden = !appel.entrant; $('camera').hidden = $('local').hidden = !appel.video;
  $('micro').textContent = 'Couper le micro'; $('camera').textContent = 'Couper la caméra';
}
async function capter() {
  const a = appel;
  const f = await navigator.mediaDevices.getUserMedia({ audio: true, video: a.video });
  if (appel !== a) { f.getTracks().forEach(t => t.stop()); return false; }
  flux = f; $('local').srcObject = f; return true;
}
function pair(n) {
  if (pairs.has(n)) return pairs.get(n);
  const salle = appel.salle, pc = new RTCPeerConnection({ iceServers: ice }), v = document.createElement('video');
  v.autoplay = v.playsInline = true; $('distants').append(v);
  flux.getTracks().forEach(t => pc.addTrack(t, flux));
  pc.ontrack = e => { sonner(null); v.srcObject = e.streams[0]; $('phase').textContent = 'En communication'; };
  pc.onicecandidate = e => e.candidate && dire({ t: 'signal', salle, to: n, data: { ice: e.candidate } });
  const p = { pc, v, file: Promise.resolve() };
  pairs.set(n, p); return p;
}
async function offrir(n) {
  const { pc } = pair(n);
  await pc.setLocalDescription();
  dire({ t: 'signal', salle: appel.salle, to: n, data: { sdp: pc.localDescription } });
}
function signal(n, d) {
  const p = pair(n), salle = appel.salle;
  return p.file = p.file.then(async () => {
    if (d.ice) return p.pc.addIceCandidate(d.ice);
    await p.pc.setRemoteDescription(d.sdp);
    if (d.sdp.type !== 'offer') return;
    await p.pc.setLocalDescription();
    dire({ t: 'signal', salle, to: n, data: { sdp: p.pc.localDescription } });
  });
}
async function appeler(cibles, video) {
  if (appel || !cibles.length) return;
  appel = { video }; montrer(cibles.map(nomDe).join(', '), 'Appel en cours…');
  try { if (await capter()) { sonner('retour'); dire({ t: 'inviter', to: cibles, video }); } }
  catch { finir(); alert(video ? 'Micro ou caméra inaccessible.' : 'Micro inaccessible.'); }
}
function finir() {
  sonner(null); appel = null;
  pairs.forEach(p => { p.pc.close(); p.v.remove(); }); pairs.clear();
  flux?.getTracks().forEach(t => t.stop()); flux = null; $('local').srcObject = null;
  $('appel').hidden = true;
}
const raccrocher = () => { dire({ t: 'quitter' }); finir(); };
function basculer(type, id, nom) {
  const t = flux?.getTracks().find(x => x.kind === type);
  if (!t) return;
  t.enabled = !t.enabled;
  $(id).textContent = (t.enabled ? 'Couper ' : 'Réactiver ') + nom;
}

/* Messagerie */
function ouvrir(n) { actif = n; neufs.delete(n); $('titre').textContent = nomDe(n); liste(); dessiner(); }
function liste() {
  $('contacts').replaceChildren(...annuaire.filter(c => c.n !== compte.user).map(c => {
    const b = document.createElement('button');
    b.textContent = (c.nom ? `${c.nom} (${c.n})` : c.n) + (c.ligne ? '  (en ligne)' : '');
    b.className = (c.n === actif ? 'actif' : '') + (neufs.has(c.n) ? ' neuf' : '');
    b.onclick = () => { ouvrir(c.n); onglet('messages'); }; return b;
  }));
}
function dessiner() {
  $('fil').replaceChildren(...(fils.get(actif) || []).map(m => {
    const d = document.createElement('div'), f = m.fichier;
    d.className = 'msg' + (m.moi ? ' moi' : ''); d.textContent = m.texte || '';
    if (f) {
      if (f.url.startsWith('data:audio/')) { const a = new Audio(f.url); a.controls = true; d.append(a); }
      if (f.url.startsWith('data:image/')) { const i = new Image(); i.src = f.url; d.append(i); }
      if (f.url.startsWith('data:video/')) { const v = document.createElement('video'); v.src = f.url; v.controls = true; d.append(v); }
      const l = document.createElement('a'); l.href = f.url; l.download = f.nom; l.textContent = f.nom; d.append(l);
    }
    return d;
  }));
  $('fil').scrollTop = $('fil').scrollHeight;
}
function ajouter(n, m) {
  if (!fils.has(n)) fils.set(n, []);
  fils.get(n).push(m);
  if (n === actif) dessiner(); else if (!m.moi) { neufs.add(n); liste(); }
}
function envoyer(contenu) {
  if (!actif) return alert('Choisissez un correspondant.');
  if (!dire({ t: 'msg', to: actif, ...contenu })) return alert('Serveur injoignable.');
  ajouter(actif, { moi: true, ...contenu }); return true;
}
function joindre(blob, nom) {
  if (blob.size > 25e6) return alert('Fichier trop grand : 25 Mo au maximum.');
  const r = new FileReader(), cible = actif;
  r.onload = () => { if (cible === actif) envoyer({ fichier: { nom, url: r.result } }); else alert('Envoi annulé : conversation changée.'); };
  r.readAsDataURL(blob);
}
async function vocal() {
  if (enregistreur) return enregistreur.stop();
  if (!actif) return alert('Choisissez un correspondant.');
  try {
    const f = await navigator.mediaDevices.getUserMedia({ audio: true }), morceaux = [];
    enregistreur = new MediaRecorder(f, { audioBitsPerSecond: 24000 });
    enregistreur.ondataavailable = e => morceaux.push(e.data);
    enregistreur.onstop = () => { f.getTracks().forEach(t => t.stop()); enregistreur = null; $('vocal').textContent = 'Vocal'; joindre(new Blob(morceaux, { type: 'audio/webm' }), 'vocal.webm'); };
    enregistreur.start(); $('vocal').textContent = 'Arrêter et envoyer';
  } catch { alert('Micro inaccessible.'); }
}

/* Boutons */
async function administrer() {
  $('erreur').textContent = 'Ouverture de l’administration…';
  const r = await window.bureau.admin({ mdp: $('pass').value, serveur: $('serveur').value.trim() || await window.bureau.trouver() });
  if (r.erreur) return $('erreur').textContent = r.erreur;
  $('user').value = $('pass').value = '';
  $('erreur').textContent = r.local ? 'Serveur actif. Les autres PC le trouvent automatiquement. Adresse de secours : ' + r.ips.map(i => `ws://${i}:3000`).join(' ou ') : 'Administration ouverte.';
}
$('entrer').onclick = () => { if ($('user').value.trim().toLowerCase() === 'admin') return administrer(); if (!ws || ws.readyState > 1) connecter(); };
const saisis = () => $('numero').value.split(',').map(x => x.trim()).filter(Boolean);
const cibles = () => saisis().length ? saisis() : actif ? [actif] : [];
$('audio').onclick = () => appeler(cibles(), false);
$('video').onclick = () => appeler(cibles(), true);
function onglet(nom) {
  for (const v of ['clavier', 'contacts', 'messages']) $('v-' + v).hidden = v !== nom;
  document.querySelectorAll('#onglets button').forEach(b => b.classList.toggle('actif', b.dataset.v === nom));
}
document.querySelectorAll('#onglets button').forEach(b => b.onclick = () => onglet(b.dataset.v));
for (const k of '123456789*0#') {
  const b = document.createElement('button');
  b.textContent = k; b.onclick = () => { $('numero').value += k; };
  $('touches').append(b);
}
$('virgule').onclick = () => { $('numero').value += ','; };
$('effacer').onclick = () => { $('numero').value = $('numero').value.slice(0, -1); };
$('slogan').innerHTML = $('slogan2').innerHTML = SLOGAN;
$('autre').onclick = () => { $('serveur').hidden = false; $('serveur').focus(); };

/* Bande passante : octets échangés pendant les appels, toutes les 5 secondes */
setInterval(async () => {
  let env = 0, recu = 0;
  for (const p of pairs.values()) {
    let e = 0, r = 0;
    (await p.pc.getStats()).forEach(s => { if (s.type === 'transport') { e += s.bytesSent || 0; r += s.bytesReceived || 0; } });
    env += Math.max(0, e - (p.env || 0)); recu += Math.max(0, r - (p.recu || 0)); p.env = e; p.recu = r;
  }
  if (env || recu) dire({ t: 'stats', env, recu });
}, 5000);

/* Position (signalée à l'utilisateur à l'écran) et reconnexion réseau / Wi-Fi */
async function localiser() {
  const p = await window.bureau.position();
  if (p) dire({ t: 'position', ...p });
}
setInterval(() => { if (ws?.readyState === 1) localiser(); }, 120000);
addEventListener('offline', () => {
  if (!ws) return;
  const ancien = ws; ancien.onclose({ code: 1006 }); ancien.onclose = ancien.onmessage = null; ancien.close(); ws = null;
});
addEventListener('online', () => { if (compte) connecter(); });
$('reunion').onclick = () => {
  const liste = saisis();
  if (!liste.length) return $('numero').focus();
  appeler(liste, confirm('Réunion avec vidéo ?\nOK : vidéo. Annuler : audio seul.'));
};
$('diffuser').onclick = () => {
  const texte = $('texte').value.trim();
  if (!texte) { $('texte').focus(); return alert('Écrivez d’abord le message en bas, puis appuyez sur ce bouton.'); }
  if (confirm('Envoyer ce message à tout le monde ?') && dire({ t: 'diffuser', texte })) $('texte').value = '';
};
$('repondre').onclick = async () => {
  appel.entrant = false; sonner(null); $('repondre').hidden = true; $('phase').textContent = 'Connexion…';
  try { if (await capter()) dire({ t: 'accepter', salle: appel.salle }); }
  catch { raccrocher(); alert('Micro ou caméra inaccessible.'); }
};
$('raccrocher').onclick = raccrocher;
$('micro').onclick = () => basculer('audio', 'micro', 'le micro');
$('camera').onclick = () => basculer('video', 'camera', 'la caméra');
$('envoyer').onclick = () => { const texte = $('texte').value.trim(); if (texte && envoyer({ texte })) $('texte').value = ''; };
$('texte').onkeydown = e => { if (e.key === 'Enter') $('envoyer').click(); };
$('joindre').onclick = () => $('fichier').click();
$('fichier').onchange = e => { const f = e.target.files[0]; if (f) joindre(f, f.name); e.target.value = ''; };
$('vocal').onclick = vocal;
$('sortir').onclick = async () => { await window.bureau.save(null); location.reload(); };
$('quitter').onclick = () => window.bureau.quit();
window.bureau.load().then(c => {
  if (!c?.serveur) return;
  dernier = c.serveur;
  for (const k of ['user', 'pass']) $(k).value = c[k];
  connecter();
});
