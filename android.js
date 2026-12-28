// Version Android : remplace les fonctions de l'application Windows
window.bureau = {
  ring: on => navigator.vibrate?.(on ? [600, 300, 600, 300, 600] : 0),
  plein: () => {}, quit: () => alert('Utilisez le bouton Accueil du téléphone.'),
  save: async d => d ? localStorage.setItem('compte', JSON.stringify(d)) : localStorage.removeItem('compte'),
  load: async () => { try { return JSON.parse(localStorage.getItem('compte')); } catch { return null; } },
  trouver: async () => '',
  admin: async () => ({ erreur: 'Ouvrez l’administration depuis un ordinateur.' }),
  position: () => new Promise(ok => navigator.geolocation.getCurrentPosition(
    p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 20000 }))
};
