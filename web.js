// Version navigateur : remplace les fonctions de l'application Windows
window.bureau = {
  ring: on => { if (navigator.vibrate) navigator.vibrate(on ? [600, 300, 600, 300, 600] : 0); document.title = on ? '📞 Appel entrant' : 'COODEFI PHONE'; },
  plein: () => {},
  quit: () => alert('Fermez simplement l’onglet.'),
  save: async d => d ? localStorage.setItem('compte', JSON.stringify(d)) : localStorage.removeItem('compte'),
  load: async () => { try { return JSON.parse(localStorage.getItem('compte')); } catch { return null; } },
  trouver: async () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`,
  admin: async () => { location.href = '/'; return {}; },
  position: () => new Promise(ok => navigator.geolocation.getCurrentPosition(
    p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy }), () => ok(null), { enableHighAccuracy: true, timeout: 20000 }))
};
