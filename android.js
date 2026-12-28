// Version Android : remplace les fonctions de l'application Windows
window.bureau = {
  ring: on => navigator.vibrate?.(on ? [600, 300, 600, 300, 600] : 0),
  plein: () => {}, quit: () => alert('Utilisez le bouton Accueil du téléphone.'),
  save: async d => d ? localStorage.setItem('compte', JSON.stringify(d)) : localStorage.removeItem('compte'),
  load: async () => { try { return JSON.parse(localStorage.getItem('compte')); } catch { return null; } },
  trouver: async () => '',
  admin: async ({ serveur }) => {
    const adresse = (serveur || '').split(',')[0].trim();
    if (!adresse) return { erreur: 'Saisissez d’abord l’adresse du serveur.' };
    location.href = adresse.replace(/^ws/, 'http');
    return {};
  },
  position: () => new Promise(ok => navigator.geolocation.getCurrentPosition(
    p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 20000 }))
};

// Sur Android, l'adresse du serveur reste toujours visible
document.getElementById('serveur').hidden = false;

// Mise à jour : propose la dernière version publiée
const VERSION = '__VERSION__';
fetch('https://api.github.com/repos/gratialouange-ai/coodefi-phone-ok/releases/latest').then(r => r.json()).then(d => {
  const apk = d.assets?.find(a => a.name === 'COODEFI-PHONE.apk');
  if (apk && d.tag_name !== 'v' + VERSION && confirm('Une mise à jour de COODEFI PHONE est disponible. La télécharger ?')) location.href = apk.browser_download_url;
}).catch(() => {});
