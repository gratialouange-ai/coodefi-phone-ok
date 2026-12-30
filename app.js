const $ = id => document.getElementById(id);
/* Messages dans la page : les fenêtres natives bloquaient la saisie sous Windows */
function alert(msg) {
  const d = document.createElement('div'); d.className = 'avis-bulle'; d.setAttribute('popover', 'manual'); d.textContent = msg;
  document.body.append(d); d.showPopover?.(); setTimeout(() => d.remove(), 4500);
}
function confirmer(msg) {
  return new Promise(ok => {
    const d = document.createElement('dialog'), p = document.createElement('p'); d.className = 'dlg'; p.textContent = msg; d.append(p);
    for (const [t, v] of [['✔ Confirmer', 'oui'], ['Annuler', '']]) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => d.close(v); d.append(b); }
    d.onclose = () => { ok(d.returnValue === 'oui'); d.remove(); };
    document.body.append(d); d.showModal();
  });
}

const fils = new Map(), pairs = new Map(), neufs = new Set();
const SLOGAN = '<span class="j">COOPEC COODEFI</span> <span class="b">: la promotion du gagne petit</span>';
let ice = [], relance, ws, compte, actif, annuaire = [], appel, flux, sonnerie, enregistreur;
const dire = o => { if (ws?.readyState !== 1) return false; ws.send(JSON.stringify(o)); return true; };

// Accepte un lien https://, un nom de domaine ou une adresse ws://
const lien = x => {
  x = x.trim().replace(/\/(phone)?\/?$/, '').replace(/^http/, 'ws');
  return !x || /^wss?:\/\//.test(x) ? x : 'wss://' + x;
};
let recherche = false, dernier = '', essai = 0;
let groupes = [], jeton = '';
const nomDe = n => groupes.find(g => g.id === n)?.nom || annuaire.find(c => c.n === n)?.nom || n;
async function connecter() {
  clearTimeout(relance);
  if (recherche || (ws && ws.readyState < 2)) return;
  recherche = true;
  $('erreur').textContent = 'Recherche du serveur…';
  const tape = $('serveur').value.trim(), saisie = tape || dernier;
  const liste = saisie.split(',').map(lien).filter(Boolean), choix = liste[essai++ % (liste.length || 1)] || '';
  const adresse = tape ? choix : await window.bureau.trouver() || choix;
  recherche = false;
  if (!adresse) {
    $('serveur').hidden = false;
    $('erreur').textContent = 'Serveur introuvable. Nouvel essai…';
    relance = setTimeout(connecter, 2000);
    return;
  }
  compte = { user: $('user').value.trim(), pass: $('pass').value.trim(), serveur: saisie || adresse };
  $('erreur').textContent = '';
  try { ws = new WebSocket(compte.serveur); } catch { $('erreur').textContent = 'Adresse du serveur invalide.'; return; }
  const essaiEnCours = ws;
  setTimeout(() => { if (essaiEnCours.readyState === 0) essaiEnCours.close(); }, 4000);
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
      relance = setTimeout(connecter, 2000);
    }
  };
}

async function recevoir(m) {
  if (m.t === 'ok') {
    signaler(m.enreg); jeton = m.jeton;
    ice = m.ice || [];
    $('connexion').hidden = true; $('appli').hidden = false;
    $('etat').textContent = 'En ligne : ' + compte.user;
    $('diffuser').hidden = !m.diffusion; $('voir-boite').hidden = !m.boite;
    window.bureau.save($('souvenir').checked ? compte : null);
    localiser();
  } else if (m.t === 'suppr' || m.t === 'modif') {
    const liste = fils.get(m.groupe || m.de) || [], x = liste.find(y => !y.moi && y.id === m.id && (!m.groupe || y.de === m.de));
    if (x) { if (m.t === 'suppr') liste.splice(liste.indexOf(x), 1); else x.texte = m.texte + ' (modifié)'; dessiner(); badge(); }
  } else if (m.t === 'boite') {
    $('toutes').replaceChildren(...m.liste.map(x => ligneSugg(x, `${x.jour} · Anonyme : `, [['🗑 Supprimer', async () => {
      if (await confirmer('Supprimer ce message de la boîte ?')) dire({ t: 'sugg', action: 'retirer', n: x.n });
    }]])));
  }
  else if (m.t === 'enreg') signaler(m.actif);
  else if (m.t === 'droits' && ($('voir-boite').hidden = !m.boite, false)) {}
  else if (m.t === 'droits') $('diffuser').hidden = !m.diffusion;
  else if (m.t === 'annuaire') { annuaire = m.liste; liste(); }
  else if (m.t === 'info') alert(m.texte);
  else if (m.t === 'lu') { for (const x of fils.get(m.de) || []) if (m.ids.includes(x.id)) x.lu = true; if (m.de === actif) dessiner(); }
  else if (m.t === 'msg') {
    ajouter(m.groupe || m.de, { de: m.de, texte: (m.diffusion ? '📢 ' : '') + (m.texte || ''), fichier: m.fichier, id: m.id });
    bip();
    if (m.diffusion) window.bureau.ring(true), setTimeout(() => appel?.entrant || window.bureau.ring(false), 2000);
  } else if (m.t === 'appel') {
    appel = { salle: m.salle, video: m.video, entrant: true };
    montrer(nomDe(m.de), 'Appel ' + (m.video ? 'vidéo' : 'audio') + ' entrant'); sonner('entrant');
  } else if (m.t === 'salle') { if (appel) appel.salle = m.salle; else dire({ t: 'quitter' }); }
  else if (m.t === 'fin') { if (appel && (!m.salle || m.salle === appel.salle)) { finir(); if (m.info) alert(m.info); } }
  else if (!appel || m.salle !== appel.salle) return;
  else if (m.t === 'salle-msg') salleMsg(m);
  else if (m.t === 'membres') { for (const n of m.liste) await offrir(n); }
  else if (m.t === 'parti') { pairs.get(m.de)?.pc.close(); pairs.get(m.de)?.v.remove(); pairs.delete(m.de); }
  else if (m.t === 'signal') await signal(m.de, m.data);
}

/* Appels et réunions : une connexion WebRTC par participant */
// Sonneries : carillon mélodique à l'arrivée, tonalité douce pour l'appelant
let audio;
function sonner(type) {
  window.bureau.ring(type === 'entrant'); clearInterval(sonnerie);
  audio?.close(); audio = null;
  if (!type) return;
  audio = new AudioContext();
  const note = (f, debut, duree, volume) => {
    const t = audio.currentTime + debut, o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume * Number(localStorage.getItem('volume') ?? 1), t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + duree);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + duree);
  };
  const jouer = type === 'entrant'
    ? () => [0, 1.1].forEach(d => [659, 831, 988, 1319, 988].forEach((f, i) => { note(f, d + i * 0.13, 0.6, 0.3); note(f * 2, d + i * 0.13, 0.25, 0.06); }))
    : () => { note(425, 0, 1.4, 0.12); note(480, 0, 1.4, 0.06); };
  jouer(); sonnerie = setInterval(jouer, type === 'entrant' ? 3200 : 4500);
}
function montrer(qui, phase) {
  noterAppel(qui); $('appel').hidden = false; $('distants').classList.toggle('audio', !appel.video); $('qui').textContent = qui; $('phase').textContent = phase;
  $('repondre').hidden = !appel.entrant; $('camera').hidden = $('local').hidden = !appel.video; $('b-gerer').hidden = !appel.initiateur;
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
  const tuile = document.createElement('div'), etiquette = document.createElement('span');
  tuile.className = 'tuile'; etiquette.textContent = nomDe(n); v.autoplay = v.playsInline = true;
  tuile.append(v, etiquette); v.onresize = () => tuile.classList.toggle('img', v.videoWidth > 0); $('distants').append(tuile);
  tuile.dataset.n = n;
  flux.getTracks().forEach(t => pc.addTrack(t, flux));
  if (partage) { const s = pc.getSenders().find(x => x.track?.kind === 'video'); if (s) s.replaceTrack(partage); else pc.addTrack(partage, flux); }
  pc.ontrack = e => { sonner(null); v.srcObject = e.streams[0]; setTimeout(enregistrer, 500); $('phase').textContent = 'En communication'; };
  pc.onicecandidate = e => e.candidate && dire({ t: 'signal', salle, to: n, data: { ice: e.candidate } });
  pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState !== 'connected') return;
    for (const s of pc.getSenders()) if (s.track?.kind === 'audio') { const r = s.getParameters(); if (r.encodings?.[0]) { r.encodings[0].maxBitrate = 24000; s.setParameters(r).catch(() => {}); } }
  });
  const p = { pc, v: tuile, file: Promise.resolve() };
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
  appel = { video, initiateur: true }; montrer(cibles.map(nomDe).join(', '), 'Appel en cours…');
  try { if (await capter()) { sonner('retour'); dire({ t: 'inviter', to: cibles, video }); } }
  catch { finir(); alert(video ? 'Micro ou caméra inaccessible.' : 'Micro inaccessible.'); }
}
/* Pendant la réunion : messages, lever la main, partage d'écran */
let partage, maMain = false;
const couleur = n => `hsl(${[...n].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 360} 75% 35%)`;
function bulle(n, texte) {
  const d = document.createElement('div'), qui = document.createElement('small');
  d.className = 'msg'; d.style.borderLeft = `6px solid ${couleur(n)}`; d.textContent = texte;
  qui.textContent = n === compte.user ? 'Moi' : nomDe(n); qui.style.color = couleur(n); d.append(qui);
  $('chat-fil').append(d); $('chat-fil').scrollTop = 1e9;
}
function salleMsg(m) {
  if (m.texte) { bulle(m.de, m.texte); if ($('chat').hidden) $('voir-chat').textContent = '💬 Nouveau'; }
  if (m.main !== undefined) {
    const e = [...$('distants').children].find(x => x.dataset.n === m.de)?.querySelector('span');
    if (e) e.textContent = (m.main ? '✋ ' : '') + nomDe(m.de);
    if (m.main) bulle(m.de, '✋ demande la parole');
  }
}
async function diffuserEcran(piste) {
  for (const [n, p] of pairs) {
    const tr = p.pc.getTransceivers().find(t => t.receiver.track.kind === 'video');
    if (tr) {
      await tr.sender.replaceTrack(piste);
      if (piste && tr.direction !== 'sendrecv') { tr.direction = 'sendrecv'; tr.sender.setStreams?.(flux); await offrir(n); }
    } else if (piste) { p.pc.addTrack(piste, flux); await offrir(n); }
  }
}
async function arreterPartage() {
  if (!partage) return;
  partage.onended = null; partage.stop(); partage = null; $('partager').textContent = '🖥 Partager';
  await diffuserEcran(flux?.getVideoTracks()[0] || null);
}
$('partager').hidden = !navigator.mediaDevices?.getDisplayMedia;
$('partager').onclick = async () => {
  if (partage) return arreterPartage();
  try {
    const piste = (await navigator.mediaDevices.getDisplayMedia({ video: true })).getVideoTracks()[0];
    if (!appel || !flux) return piste.stop();
    partage = piste; piste.onended = arreterPartage; $('partager').textContent = '⏹ Arrêter le partage';
    await diffuserEcran(piste);
  } catch { alert('Partage d’écran impossible.'); }
};
$('main-levee').onclick = () => {
  if (!appel?.salle) return;
  maMain = !maMain; dire({ t: 'salle-msg', salle: appel.salle, main: maMain });
  $('main-levee').textContent = maMain ? '✋ Baisser la main' : '✋ Lever la main';
};
$('voir-chat').onclick = () => { $('chat').hidden = !$('chat').hidden; $('voir-chat').textContent = '💬 Message'; };
$('chat-envoyer').onclick = () => {
  const texte = $('chat-texte').value.trim();
  if (texte && appel?.salle && dire({ t: 'salle-msg', salle: appel.salle, texte })) { bulle(compte.user, texte); $('chat-texte').value = ''; }
};
$('chat-texte').onkeydown = e => { if (e.key === 'Enter') $('chat-envoyer').click(); };
function finir() {
  arreterEnreg();
  partage?.stop(); partage = null; maMain = false; $('chat').hidden = true; $('chat-fil').replaceChildren();
  $('partager').textContent = '🖥 Partager'; $('main-levee').textContent = '✋ Lever la main'; $('voir-chat').textContent = '💬 Message';
  sonner(null); appel = null;
  pairs.forEach(p => { p.pc.close(); p.v.remove(); }); pairs.clear();
  flux?.getTracks().forEach(t => t.stop()); flux = null; $('local').srcObject = null;
  $('appel').hidden = true; window.bureau.plein(false); grand = false;
}
const raccrocher = () => { dire({ t: 'quitter' }); finir(); };
function basculer(type, id, nom) {
  const t = flux?.getTracks().find(x => x.kind === type);
  if (!t) return;
  t.enabled = !t.enabled;
  $(id).textContent = (t.enabled ? 'Couper ' : 'Réactiver ') + nom;
}

/* Messagerie */
function ouvrir(n) { actif = n; neufs.delete(n); $('titre').textContent = $('nom-chat').textContent = nomDe(n); choisis.clear(); barre(); if (enEdition) { enEdition = null; $('envoyer').textContent = '➤'; $('texte').value = ''; } liste(); dessiner(); }
function liste() {
  $('contacts').replaceChildren(...annuaire.filter(c => c.n !== compte.user).map(c => {
    const b = document.createElement('button');
    b.textContent = (c.nom ? `${c.nom} (${c.n})` : c.n) + (c.ligne ? '  (en ligne)' : '');
    b.className = (c.n === actif ? 'actif' : '') + (neufs.has(c.n) ? ' neuf' : '');
    b.onclick = () => { ouvrir(c.n); onglet('messages'); }; return b;
  }));
  const creer = document.createElement('button');
  creer.textContent = '➕ Nouveau groupe'; creer.className = 'or'; creer.onclick = () => ficheGroupe();
  $('contacts').prepend(creer, ...groupes.map(g => {
    const b = document.createElement('button');
    b.textContent = '👥 ' + g.nom; b.className = (g.id === actif ? 'actif' : '') + (neufs.has(g.id) ? ' neuf' : '');
    b.onclick = () => { ouvrir(g.id); onglet('messages'); }; return b;
  }));
}
function dessiner() {
  $('fil').replaceChildren(...(fils.get(actif) || []).map(m => {
    const d = document.createElement('div'), f = m.fichier;
    d.className = 'msg' + (m.moi ? ' moi' : '') + (choisis.has(m) ? ' choisi' : '');
    d.onclick = e => { if (['A', 'AUDIO', 'VIDEO'].includes(e.target.tagName)) return; choisis.delete(m) || choisis.add(m); barre(); dessiner(); };
    const gps = (m.texte || '').match(/📍 (https:\/\/www\.openstreetmap\.org\/\S+)$/);
    if (gps) { const a = document.createElement('a'); a.href = gps[1]; a.target = '_blank'; a.textContent = '📍 Voir la position'; d.append(a); }
    else d.textContent = m.texte || '';
    if (f && f.url.startsWith('/depot/')) {
      const url = ws.url.replace(/^ws/, 'http').replace(/\/$/, '') + f.url;
      const genre = /\.(mp4|webm|mov)$/.test(f.url) ? 'video' : /\.(jpe?g|png)$/.test(f.url) ? 'img' : /\.mp3$/.test(f.url) ? 'audio' : '';
      if (genre) { const x = document.createElement(genre); x.src = url; x.controls = true; x.preload = 'metadata'; d.append(x); }
      const l = document.createElement('a'); l.href = url + '?dl=' + encodeURIComponent(f.nom); l.target = '_blank'; l.textContent = '📄 ' + f.nom; d.append(l);
    } else if (f) {
      if (f.url.startsWith('data:audio/')) { const a = new Audio(f.url); a.controls = true; d.append(a); }
      if (f.url.startsWith('data:image/')) { const i = new Image(); i.src = f.url; d.append(i); }
      if (f.url.startsWith('data:video/')) { const v = document.createElement('video'); v.src = f.url; v.controls = true; d.append(v); }
      const l = document.createElement('a'); l.href = f.url; l.download = f.nom; l.textContent = '📄 ' + f.nom; d.append(l);
    }
    if (!m.moi && m.de && actif.startsWith('g:')) { const q = document.createElement('small'); q.textContent = nomDe(m.de); q.style.cssText = `display:block;font-weight:700;color:${couleur(m.de)}`; d.prepend(q); }
    const h = document.createElement('span'); h.className = 'heure'; h.textContent = m.h + (m.moi ? (m.lu ? ' ✓✓' : ' ✓') : ''); d.append(h);
    return d;
  }));
  $('fil').scrollTop = $('fil').scrollHeight;
}
function ajouter(n, m) {
  if (!fils.has(n)) fils.set(n, []);
  m.h = new Date().toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' });
  fils.get(n).push(m);
  setTimeout(badge);
  if (n === actif) { dessiner(); setTimeout(marquerLu); } else if (!m.moi) { neufs.add(n); liste(); }
}
function envoyer(contenu) {
  if (!actif) return alert('Choisissez un correspondant.');
  const id = Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  if (!dire({ t: 'msg', to: actif, id, ...contenu })) return alert('Serveur injoignable.');
  ajouter(actif, { moi: true, id, ...contenu }); return true;
}
function joindre(blob, nom) {
  if (blob.size > 2e6 && blob.size <= 5e8) return deposer(blob, nom);
  if (blob.size > 5e8) return alert('Fichier trop grand : 500 Mo au maximum.');
  const r = new FileReader(), cible = actif;
  r.onload = () => { if (cible === actif) envoyer({ fichier: { nom, url: r.result } }); else alert('Envoi annulé : conversation changée.'); };
  r.readAsDataURL(blob);
}
let brouillon;
async function vocal() {
  if (enregistreur) return enregistreur.stop();
  if (!actif) return alert('Choisissez un correspondant.');
  try {
    const f = await navigator.mediaDevices.getUserMedia({ audio: true }), morceaux = [];
    enregistreur = new MediaRecorder(f, { audioBitsPerSecond: 24000 });
    enregistreur.ondataavailable = e => morceaux.push(e.data);
    enregistreur.onstop = () => {
      f.getTracks().forEach(t => t.stop()); enregistreur = null; $('vocal').textContent = '🎤';
      brouillon = { blob: new Blob(morceaux, { type: 'audio/webm' }), num: actif };
      $('ecoute').src = URL.createObjectURL(brouillon.blob); $('apercu').hidden = false;
    };
    jeter(); enregistreur.start(); $('vocal').textContent = '⏹';
    let sec = 0; $('chrono').hidden = false; $('chrono').textContent = '🔴 Enregistrement 0:00';
    const horloge = setInterval(() => { sec++; $('chrono').textContent = `🔴 Enregistrement ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }, 1000);
    enregistreur.addEventListener('stop', () => { clearInterval(horloge); $('chrono').hidden = true; });
  } catch { alert('Micro inaccessible.'); }
}
function jeter() { brouillon = null; $('apercu').hidden = true; $('ecoute').removeAttribute('src'); }
$('jeter').onclick = jeter;
$('envoyer-vocal').onclick = () => {
  if (!brouillon) return;
  if (brouillon.num !== actif) return alert('Revenez à la conversation de départ pour envoyer ce vocal.');
  joindre(brouillon.blob, 'vocal.webm'); jeter();
};
const fermerPhoto = () => { $('viseur').srcObject?.getTracks().forEach(t => t.stop()); $('viseur').srcObject = null; $('photo').hidden = true; };
async function photo() {
  try { $('viseur').srcObject = await navigator.mediaDevices.getUserMedia({ video: true }); $('photo').hidden = false; }
  catch { alert('Caméra inaccessible.'); }
}
$('fermer-photo').onclick = fermerPhoto;
$('capturer').onclick = () => {
  const v = $('viseur'), c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  if (!c.width) return;
  c.getContext('2d').drawImage(v, 0, 0); fermerPhoto();
  c.toBlob(b => joindre(b, 'photo.jpg'), 'image/jpeg', 0.85);
};
for (const k of ['😊','😂','😍','👍','🙏','👏','🔥','🎉','😢','😮','❤️','✅','🤝','💰','📌','☎️']) {
  const b = document.createElement('button'); b.textContent = k; b.onclick = () => { $('texte').value += k; $('emojis').hidden = true; }; $('emojis').append(b);
}
$('emoji').onclick = () => { $('emojis').hidden = !$('emojis').hidden; $('menu').hidden = true; };
$('dossier').onchange = e => {
  const fichiers = [...e.target.files];
  if (fichiers.length > 20) alert('Seuls les 20 premiers fichiers du dossier sont envoyés.');
  fichiers.slice(0, 20).forEach(f => joindre(f, f.name)); e.target.value = '';
};
document.querySelectorAll('#menu button').forEach(b => b.onclick = async () => {
  $('menu').hidden = true;
  if (!actif) return alert('Choisissez un correspondant.');
  const choix = b.dataset.f;
  if (choix === 'photo') return photo();
  if (choix === 'dossier') return $('dossier').click();
  if (choix === 'position') {
    const cible = actif, p = await window.bureau.position();
    if (!p || cible !== actif) return alert('Position indisponible.');
    return envoyer({ texte: `📍 https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}` });
  }
  $('fichier').accept = choix === 'galerie' ? 'image/*,video/*' : '';
  $('fichier').click();
});

/* Réunion : choix des participants */
$('reunion').onclick = () => {
  $('liste-choix').replaceChildren(...annuaire.filter(c => c.n !== compte.user).map(c => {
    const l = document.createElement('label'), x = document.createElement('input');
    x.type = 'checkbox'; x.value = c.n; x.disabled = !c.ligne;
    x.onchange = () => { if ($('liste-choix').querySelectorAll(':checked').length > 59) x.checked = false; };
    l.append(x, ` ${nomDe(c.n)} (${c.n})${c.ligne ? '' : ' — hors ligne'}`); return l;
  }));
  $('choix').hidden = false;
};
const lancer = video => {
  const liste = [...$('liste-choix').querySelectorAll(':checked')].map(x => x.value);
  if (!liste.length) return alert('Cochez au moins une personne.');
  if (video && liste.length > 5) return alert('En vidéo : 6 participants au maximum. Lancez en audio pour un grand groupe.');
  $('choix').hidden = true; appeler(liste, video);
};
$('lancer-audio').onclick = () => lancer(false);
$('lancer-video').onclick = () => lancer(true);
$('annuler-choix').onclick = () => { $('choix').hidden = true; };

/* Accusés de lecture */
function marquerLu() {
  if (!actif || $('v-messages').hidden || document.hidden) return;
  const neufsLus = (fils.get(actif) || []).filter(m => !m.moi && m.id && !m.vu);
  if (neufsLus.length && dire({ t: 'lu', to: actif, ids: neufsLus.map(m => m.id) })) neufsLus.forEach(m => m.vu = true);
  for (const m of fils.get(actif) || []) m.vu = true;
  badge();
}
document.addEventListener('visibilitychange', marquerLu);

/* Réglages */
const historique = () => { try { return JSON.parse(localStorage.getItem('histo')) || []; } catch { return []; } };
function voirHistorique() {
  $('histo').replaceChildren(...historique().map(x => { const p = document.createElement('p'); p.textContent = x; return p; }));
}
function noterAppel(qui) {
  localStorage.setItem('histo', JSON.stringify([`${new Date().toLocaleString('fr')} · ${appel.entrant ? '↙ reçu' : '↗ émis'} · ${appel.video ? '📹' : '📞'} ${qui}`, ...historique()].slice(0, 100)));
  voirHistorique();
}
voirHistorique();
$('vider').onclick = () => { localStorage.removeItem('histo'); voirHistorique(); };
$('volume').value = localStorage.getItem('volume') ?? 1;
$('volume').oninput = () => localStorage.setItem('volume', $('volume').value);
$('essai').onclick = () => { if (appel) return; sonner('entrant'); setTimeout(() => { if (!appel) sonner(null); }, 3000); };
$('reconnecter').onclick = () => { if (ws?.readyState === 1) ws.close(); else connecter(); };
$('d-ok').onclick = () => {
  const [u, p, s] = ['d-user', 'd-pass', 'd-serveur'].map(i => $(i).value.trim());
  if (!u || !p || !s) return alert('Remplissez les trois cases. L’adresse commence par ws:// ou wss://');
  $('user').value = u; $('pass').value = p; $('serveur').value = s; localStorage.setItem('lien', s); $('d-pass').value = '';
  if (ws) { ws.onclose = ws.onmessage = null; ws.close(); ws = null; }
  finir(); connecter();
};
const LANGUES = {
  fr: ['Clavier', 'Contacts', 'Messages', 'Appel audio', 'Appel vidéo', 'Réunion', 'Effacer', '🔄 Reconnexion', '🔓 Se déconnecter', '⏻ Quitter'],
  en: ['Keypad', 'Contacts', 'Messages', 'Audio call', 'Video call', 'Meeting', 'Delete', '🔄 Reconnect', '🔓 Log out', '⏻ Quit']
};
function traduire(l) {
  const cibles = [...document.querySelectorAll('#onglets button')].slice(0, 3).concat(['audio', 'video', 'reunion', 'effacer', 'reconnecter', 'sortir', 'quitter'].map($));
  cibles.forEach((e, i) => { e.textContent = LANGUES[l][i]; });
  $('langue').value = l; localStorage.setItem('langue', l);
}
$('langue').onchange = () => traduire($('langue').value);
traduire(localStorage.getItem('langue') === 'en' ? 'en' : 'fr');

/* Pendant l'appel */
let grand = false;
$('ecran-plein').onclick = () => { grand = !grand; window.bureau.plein(grand); if (!navigator.userAgent.includes('Electron')) grand ? document.documentElement.requestFullscreen?.() : document.exitFullscreen?.().catch(() => {}); };
$('chat-fermer').onclick = () => { $('chat').hidden = true; };

/* Enregistrement (annoncé à l'écran) : le poste de l'appelant envoie le mélange au serveur */
let enreg = false, bande;
function signaler(oui) { enreg = !!oui; document.querySelectorAll('.avis').forEach(e => { e.hidden = !enreg; }); if (!enreg) arreterEnreg(); }
function enregistrer() {
  if (!enreg || !appel?.initiateur || !appel.salle || !flux) return;
  if (bande) return bande.brancher();
  const salle = appel.salle, ctx = new AudioContext(), sortie = ctx.createMediaStreamDestination(), vus = new Set();
  const brancher = () => [flux, ...[...$('distants').querySelectorAll('video')].map(v => v.srcObject)].forEach(f => {
    if (f && !vus.has(f.id) && f.getAudioTracks().length) { vus.add(f.id); ctx.createMediaStreamSource(f).connect(sortie); }
  });
  brancher();
  const pistes = [...sortie.stream.getAudioTracks()];
  let dessin;
  if (appel.video) {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 640; c.height = 360;
    dessin = setInterval(() => {
      const vs = [...$('distants').querySelectorAll('video'), $('local')], col = Math.ceil(Math.sqrt(vs.length)), w = c.width / col, h = c.height / Math.ceil(vs.length / col);
      g.fillRect(0, 0, c.width, c.height);
      vs.forEach((v, i) => { if (v.videoWidth) g.drawImage(v, (i % col) * w, Math.floor(i / col) * h, w, h); });
    }, 100);
    pistes.push(...c.captureStream(10).getVideoTracks());
  }
  const r = new MediaRecorder(new MediaStream(pistes), { audioBitsPerSecond: 24000, videoBitsPerSecond: 200000 });
  let file = Promise.resolve();
  r.ondataavailable = e => {
    file = file.then(() => new Promise(ok => {
      const l = new FileReader();
      l.onload = () => { dire({ t: 'rec', salle, data: l.result.slice(l.result.indexOf(',', l.result.indexOf('base64')) + 1) }); ok(); };
      l.readAsDataURL(e.data);
    }));
  };
  r.onstop = () => { clearInterval(dessin); ctx.close(); };
  r.start(5000); bande = { r, brancher };
}
function arreterEnreg() { if (bande) { bande.r.stop(); bande = null; } }

/* Lancer le serveur depuis le téléphone */
$('s-go').onclick = async () => {
  const r = await window.bureau.admin({ mdp: $('s-pass').value.trim(), serveur: '' });
  $('s-pass').value = '';
  alert(r.erreur || 'Serveur en marche sur ce PC.');
};

/* Sonnerie de message et nombre de non lus */
function bip() {
  const c = new AudioContext();
  [880, 1320].forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.12; o.frequency.value = f; g.gain.setValueAtTime(0.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.3); });
  setTimeout(() => c.close(), 800);
}
function badge() {
  const n = [...fils.values()].flat().filter(m => !m.moi && !m.vu).length, b = document.querySelector('[data-v=messages]');
  if (n) b.dataset.n = n; else delete b.dataset.n;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = 32; g.fillStyle = '#e53935'; g.arc(16, 16, 16, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.textAlign = 'center'; g.fillText(n > 99 ? '99' : n, 16, 22);
  window.bureau.badge?.(c.toDataURL(), n);
}

/* Sélection, modification, suppression */
const choisis = new Set();
let enEdition = null;
function barre() {
  const t = [...choisis], m = t[0];
  $('barre-sel').hidden = !t.length;
  $('m-modif').hidden = !(t.length === 1 && m.moi && m.texte && !m.fichier && !m.lu);
  $('m-tous').hidden = !t.every(x => x.moi && x.id);
}
function retirer() { fils.set(actif, (fils.get(actif) || []).filter(x => !choisis.has(x))); choisis.clear(); barre(); dessiner(); badge(); }
$('m-non').onclick = () => { choisis.clear(); barre(); dessiner(); };
$('m-moi').onclick = async () => { if (await confirmer('Supprimer de votre appareil ?')) retirer(); };
$('m-tous').onclick = async () => {
  if (!await confirmer('Supprimer pour tout le monde ?')) return;
  if (![...choisis].every(x => dire({ t: 'suppr', to: actif, id: x.id }))) return alert('Serveur injoignable.');
  retirer();
};
$('m-modif').onclick = () => {
  enEdition = { m: [...choisis][0], num: actif };
  $('texte').value = enEdition.m.texte; $('envoyer').textContent = '✔'; $('m-non').onclick(); $('texte').focus();
};

/* Participants pendant la réunion (lanceur uniquement) */
function gerer() {
  $('liste-gerer').replaceChildren(...annuaire.filter(c => c.n !== compte.user && c.ligne).map(c => {
    const b = document.createElement('button'), dedans = pairs.has(c.n);
    b.textContent = `${dedans ? '➖ Retirer' : '➕ Ajouter'} ${nomDe(c.n)}`;
    b.onclick = () => { if (appel?.salle) dire({ t: dedans ? 'retirer' : 'ajouter', salle: appel.salle, to: c.n }); $('gerer').hidden = true; };
    return b;
  }));
  $('gerer').hidden = false;
}
$('b-gerer').onclick = gerer;
$('gerer-fin').onclick = () => { $('gerer').hidden = true; };

/* Boîte anonyme : texte, photo, vidéo, vocal, fichier */
const miennes = () => { try { return JSON.parse(localStorage.getItem('sugg')) || []; } catch { return []; } };
let edition = null, jointe = null, micro = null;
const base = () => ws.url.replace(/^ws/, 'http').replace(/\/$/, '');
function televerser(blob, nom) {
  return new Promise((ok, echec) => {
    const x = new XMLHttpRequest();
    x.open('POST', base() + '/depot?nom=' + encodeURIComponent(nom)); x.setRequestHeader('X-Jeton', jeton);
    x.upload.onprogress = e => { $('etat-boite').textContent = `⬆ ${Math.round(e.loaded / e.total * 100)} %`; };
    x.onload = () => x.status === 200 ? ok(x.responseText) : echec(); x.onerror = echec; x.send(blob);
  });
}
function piece(f) {
  const bloc = document.createElement('div'), url = base() + f.url;
  const genre = /\.(mp4|mov)$/.test(f.url) ? 'video' : /\.(jpe?g|png)$/.test(f.url) ? 'img' : /\.(mp3|webm)$/.test(f.url) ? 'audio' : '';
  if (genre) { const m = document.createElement(genre); m.src = url; m.controls = true; m.style.maxWidth = '100%'; bloc.append(m); }
  const l = document.createElement('a'); l.href = url + '?dl=' + encodeURIComponent(f.nom); l.target = '_blank'; l.textContent = '📄 ' + f.nom; bloc.append(l);
  return bloc;
}
function joindreBoite(blob, nom) {
  if (blob.size > 5e8) return alert('Fichier trop grand : 500 Mo au maximum.');
  jointe = { blob, nom }; $('etat-boite').textContent = '📎 Pièce prête : ' + nom;
}
function viderBoite() {
  edition = jointe = null; $('sugg').value = ''; $('etat-boite').textContent = ''; $('sugg-go').textContent = '📮 Déposer'; $('sugg-annuler').hidden = true;
}
function ligneSugg(x, titre, actions) {
  const d = document.createElement('div'), p = document.createElement('p'); d.className = 'lettre'; p.textContent = titre + x.texte; d.append(p);
  if (x.fichier) d.append(piece(x.fichier));
  for (const [icone, f] of actions) { const b = document.createElement('button'); b.textContent = icone; b.onclick = f; d.append(b); }
  return d;
}
function mesSuggestions(liste = miennes()) {
  localStorage.setItem('sugg', JSON.stringify(liste));
  if (ws?.readyState !== 1) return $('mes-sugg').replaceChildren();
  $('mes-sugg').replaceChildren(...liste.map(x => ligneSugg(x, '', [
    ['✏️ Modifier', () => { edition = x; jointe = null; $('sugg').value = x.texte; $('sugg').focus(); $('sugg-go').textContent = '✔ Enregistrer'; $('sugg-annuler').hidden = false; }],
    ['🗑 Supprimer', async () => {
      if (!await confirmer('Supprimer ce message de la boîte ?')) return;
      if (!dire({ t: 'sugg', action: 'supprimer', id: x.id })) return alert('Serveur injoignable.');
      viderBoite(); mesSuggestions(miennes().filter(y => y.id !== x.id));
    }]
  ])));
}
$('sugg-go').onclick = async () => {
  const texte = $('sugg').value.trim(), ancien = edition, piece_ = jointe;
  if (!texte && !piece_ && !ancien?.fichier) return alert('Écrivez un message ou joignez un fichier.');
  if (ws?.readyState !== 1) return alert('Serveur injoignable.');
  $('sugg-go').disabled = true;
  try {
    const fichier = piece_ ? { url: await televerser(piece_.blob, piece_.nom), nom: piece_.nom } : ancien?.fichier;
    const id = ancien?.id || crypto.getRandomValues(new Uint32Array(4)).join('-');
    if (!dire({ t: 'sugg', action: ancien ? 'modifier' : 'envoyer', id, texte, fichier })) throw 0;
    const x = { id, texte, fichier };
    viderBoite(); mesSuggestions(ancien ? miennes().map(y => y.id === id ? x : y) : [...miennes(), x]);
    alert(ancien ? 'Message modifié.' : 'Message déposé anonymement.');
  } catch { alert('Envoi échoué. Réessayez.'); }
  $('sugg-go').disabled = false;
};
$('sugg-annuler').onclick = viderBoite;
for (const [bouton, champ, nom] of [['sugg-image', 'sugg-img', 'image'], ['sugg-doc', 'sugg-fic', 'fichier']]) {
  $(bouton).onclick = () => $(champ).click();
  $(champ).onchange = e => {
    const f = e.target.files[0]; e.target.value = '';
    if (f) joindreBoite(f, nom + (f.name.match(/\.\w{1,8}$/)?.[0] || ''));   // nom d'origine retiré
  };
}
$('sugg-vocal').onclick = async () => {
  if (micro) return micro.stop();
  try {
    const f = await navigator.mediaDevices.getUserMedia({ audio: true }), morceaux = [];
    let sec = 0;
    const horloge = setInterval(() => { $('etat-boite').textContent = `🔴 ${++sec} s`; }, 1000);
    micro = new MediaRecorder(f); micro.ondataavailable = e => morceaux.push(e.data);
    micro.onstop = () => {
      clearInterval(horloge); f.getTracks().forEach(t => t.stop()); micro = null; $('sugg-vocal').textContent = '🎤 Vocal';
      joindreBoite(new Blob(morceaux, { type: 'audio/webm' }), 'vocal.webm');
    };
    micro.start(); $('sugg-vocal').textContent = '⏹ Arrêter';
  } catch { alert('Micro inaccessible.'); }
};
$('ouvrir-boite').onclick = () => { $('boite').hidden = false; mesSuggestions(); };
$('boite-fin').onclick = () => { micro?.stop(); $('boite').hidden = true; };
$('voir-boite').onclick = () => dire({ t: 'boite' });

/* Lien du serveur distant mémorisé */
$('serveur').value = localStorage.getItem('lien') || '';
$('entrer').addEventListener('click', () => localStorage.setItem('lien', $('serveur').value.trim()));

/* Boutons */
async function administrer() {
  $('erreur').textContent = 'Ouverture de l’administration…';
  const r = await window.bureau.admin({ mdp: $('pass').value, serveur: $('serveur').value.trim() || await window.bureau.trouver() });
  if (r.erreur) return $('erreur').textContent = r.erreur;
  $('user').value = $('pass').value = '';
  $('erreur').textContent = r.local ? 'Serveur actif. Les autres PC le trouvent automatiquement. Adresse de secours : ' + r.ips.map(i => `ws://${i}:3000`).join(' ou ') : 'Administration ouverte.';
}
for (const id of ['user', 'pass']) $(id).oninput = () => { $('erreur').textContent = ''; };
$('entrer').onclick = () => { if ($('user').value.trim().toLowerCase() === 'admin') return administrer(); if (!ws || ws.readyState > 1) connecter(); };
// Envoi d'un gros fichier avec sa progression
function deposer(blob, nom) {
  const cible = actif, x = new XMLHttpRequest();
  if (!cible || ws?.readyState !== 1) return alert('Choisissez un correspondant et vérifiez la connexion.');
  x.open('POST', ws.url.replace(/^ws/, 'http').replace(/\/$/, '') + '/depot?nom=' + encodeURIComponent(nom));
  x.setRequestHeader('X-Jeton', jeton);
  x.upload.onprogress = e => { $('chrono').hidden = false; $('chrono').textContent = `⬆ ${nom} : ${Math.round(e.loaded / e.total * 100)} %`; };
  x.onloadend = () => {
    $('chrono').hidden = true;
    if (x.status !== 200) return alert('Envoi du fichier échoué.');
    const id = Date.now() + '-' + Math.random().toString(36).slice(2, 7), fichier = { nom, url: x.responseText };
    if (dire({ t: 'msg', to: cible, id, fichier })) ajouter(cible, { moi: true, id, fichier });
  };
  x.send(blob);
}

/* Groupes : création et gestion par les administrateurs */
function ficheGroupe(g) {
  const bouton = (texte, f) => { const b = document.createElement('button'); b.textContent = texte; b.onclick = f; return b; };
  const agir = (action, qui) => dire({ t: 'groupe', action, id: g.id, qui });
  const autres = annuaire.filter(c => c.n !== compte.user), admin = g?.admins.includes(compte.user);
  const lignes = [];
  if (!g) {
    const nom = document.createElement('input'); nom.placeholder = 'Nom du groupe';
    lignes.push(nom, ...autres.map(c => { const l = document.createElement('label'), x = document.createElement('input'); x.type = 'checkbox'; x.value = c.n; l.append(x, ' ' + nomDe(c.n)); return l; }),
      bouton('✔ Créer le groupe', () => {
        if (!nom.value.trim()) return nom.focus();
        dire({ t: 'groupe', action: 'creer', nom: nom.value, membres: [...$('liste-groupe').querySelectorAll(':checked')].map(x => x.value) });
        $('groupe').hidden = true;
      }));
  } else {
    for (const n of g.membres) {
      const d = document.createElement('div'); d.textContent = nomDe(n) + (g.admins.includes(n) ? ' ⭐ admin ' : ' ');
      if (admin && n !== compte.user) d.append(bouton(g.admins.includes(n) ? 'Retirer admin' : 'Nommer admin', () => agir('admin', n)), bouton('➖ Retirer', () => agir('retirer', n)));
      lignes.push(d);
    }
    if (admin) lignes.push(...autres.filter(c => !g.membres.includes(c.n)).map(c => bouton('➕ ' + nomDe(c.n), () => agir('ajouter', c.n))));
    lignes.push(bouton('🚪 Quitter le groupe', async () => { if (await confirmer('Quitter ce groupe ?')) agir('quitter'); }));
  }
  $('liste-groupe').replaceChildren(...lignes); $('groupe').hidden = false;
}
$('entete').onclick = () => { const g = groupes.find(x => x.id === actif); if (g) ficheGroupe(g); };
$('groupe-fin').onclick = () => { $('groupe').hidden = true; };

const saisis = () => $('numero').value.split(',').map(x => x.trim()).filter(Boolean);
const cibles = () => saisis().length ? saisis() : groupes.find(g => g.id === actif)?.membres.filter(n => n !== compte.user) || (actif ? [actif] : []);
$('audio').onclick = () => appeler(cibles(), false);
$('video').onclick = () => appeler(cibles(), true);
function onglet(nom) {
  for (const v of ['clavier', 'contacts', 'messages', 'reglages']) $('v-' + v).hidden = v !== nom;
  $('appli').dataset.v = nom;
  setTimeout(marquerLu);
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
$('autre').onclick = () => { $('serveur').hidden = false; $('serveur').value ||= dernier; $('serveur').focus(); };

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
$('diffuser').onclick = async () => {
  const texte = $('texte').value.trim();
  if (!texte) { $('texte').focus(); return alert('Écrivez d’abord le message en bas, puis appuyez sur ce bouton.'); }
  if (await confirmer('Envoyer ce message à tout le monde ?') && dire({ t: 'diffuser', texte })) $('texte').value = '';
};
$('repondre').onclick = async () => {
  appel.entrant = false; sonner(null); $('repondre').hidden = true; $('phase').textContent = 'Connexion…';
  try { if (await capter()) dire({ t: 'accepter', salle: appel.salle }); }
  catch { raccrocher(); alert('Micro ou caméra inaccessible.'); }
};
$('raccrocher').onclick = raccrocher;
$('micro').onclick = () => basculer('audio', 'micro', 'le micro');
$('camera').onclick = () => basculer('video', 'camera', 'la caméra');
$('envoyer').onclick = () => {
  const texte = $('texte').value.trim();
  if (!texte) return;
  if (enEdition && enEdition.num === actif) {
    if (enEdition.m.lu) alert('Déjà lu : modification impossible.');
    else if (!dire({ t: 'modif', to: actif, id: enEdition.m.id, texte })) return alert('Serveur injoignable.');
    else enEdition.m.texte = texte;
    enEdition = null; $('envoyer').textContent = '➤'; $('texte').value = ''; return dessiner();
  }
  if (envoyer({ texte })) $('texte').value = '';
};
$('texte').onkeydown = e => { if (e.key === 'Enter') $('envoyer').click(); };
$('joindre').onclick = () => { $('menu').hidden = !$('menu').hidden; $('emojis').hidden = true; };
$('fichier').onchange = e => { [...e.target.files].slice(0, 20).forEach(f => joindre(f, f.name)); e.target.value = ''; };
$('vocal').onclick = vocal;
$('sortir').onclick = async () => { await window.bureau.save(null); location.reload(); };
$('quitter').onclick = () => window.bureau.quit();
window.bureau.load().then(c => {
  if (!c?.serveur) return;
  dernier = c.serveur;
  for (const k of ['user', 'pass']) $(k).value = c[k];
  connecter();
});
