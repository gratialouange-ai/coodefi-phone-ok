const { app, BrowserWindow, ipcMain, safeStorage, Notification, dialog, powerSaveBlocker, session, nativeImage, desktopCapturer } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), dgram = require('dgram');
let win, quitting = false;
const file = () => path.join(app.getPath('userData'), 'compte.bin');

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  app.setAppUserModelId('cd.coodefi.phone');
  // Lancement à l'ouverture de la session Windows (version installée)
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });
  win = new BrowserWindow({ icon: path.join(__dirname, 'icon.ico'),
    width: 430, height: 840, minWidth: 320, minHeight: 500, title: 'COODEFI PHONE',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false,
                      autoplayPolicy: 'no-user-gesture-required' }
  });
  win.loadFile('index.html');
  session.defaultSession.setDisplayMediaRequestHandler((_, cb) => desktopCapturer.getSources({ types: ['screen'] }).then(s => cb({ video: s[0] })));
  const connu = lireCle();
  if (connu) demarrer(connu).catch(e => dialog.showErrorBox('Serveur COODEFI', e.message));
  // Mises à jour automatiques depuis GitHub (version installée)
  if (app.isPackaged) {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.on('error', e => console.error(e.message));
    autoUpdater.once('update-downloaded', async () => {
      const { response } = await dialog.showMessageBox(win, { message: 'Une mise à jour de COODEFI PHONE est prête.', buttons: ['Installer maintenant', 'Plus tard'], cancelId: 1 });
      if (response === 0) { quitting = true; autoUpdater.quitAndInstall(); }
    });
    const verifier = () => autoUpdater.checkForUpdates().catch(() => {});
    verifier(); setInterval(verifier, 4 * 3600 * 1000);
  }
  // Fermer la fenêtre la réduit : les appels continuent d'arriver
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.minimize(); } });
});
app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });
app.on('before-quit', () => quitting = true);

ipcMain.on('ring', (_, on) => {
  if (on) { if (win.isMinimized()) win.restore(); win.show(); app.focus({ steal: true }); win.moveTop(); win.focus();
    if (Notification.isSupported()) new Notification({ title: 'COODEFI PHONE', body: 'Appel ou message entrant', silent: true }).show(); }
  win.setAlwaysOnTop(on, 'screen-saver');
  win.flashFrame(on);
});
// Position fournie par le service de localisation de Windows
const SCRIPT = "Add-Type -AssemblyName System.Device; $w=New-Object System.Device.Location.GeoCoordinateWatcher 'High'; $null=$w.TryStart($false,[TimeSpan]::FromSeconds(10)); $i=0; while($w.Position.Location.IsUnknown -and $i -lt 40){Start-Sleep -Milliseconds 250;$i++}; $p=$w.Position.Location; if(-not $p.IsUnknown){$c=[Globalization.CultureInfo]::InvariantCulture; [string]::Format($c,'{0};{1};{2}',$p.Latitude,$p.Longitude,$p.HorizontalAccuracy)}";
ipcMain.handle('position', () => new Promise(ok => {
  execFile('powershell.exe', ['-NoProfile', '-Command', SCRIPT], { timeout: 25000, windowsHide: true }, (e, sortie) => {
    const [lat, lon, precision] = String(sortie || '').trim().split(';').map(Number);
    ok(!e && Number.isFinite(lon) ? { lat, lon, precision: precision || 0 } : null);
  });
}));
/* Serveur intégré : ce poste devient le serveur à la première connexion « admin » */
const PORT = 3000, cle = () => path.join(app.getPath('userData'), 'serveur.bin');
let lancement;
const lireCle = () => { try { return safeStorage.decryptString(fs.readFileSync(cle())); } catch { return null; } };
function demarrer(mdp) {
  return lancement ||= new Promise((ok, echec) => {
    const data = path.join(app.getPath('userData'), 'donnees.json'), ancien = 'C:\\COODEFI\\serveur\\donnees.json';
    if (!fs.existsSync(data) && fs.existsSync(ancien)) fs.copyFileSync(ancien, data);
    Object.assign(process.env, { ADMIN_PASSWORD: mdp, PORT: String(PORT), DATA: data });
    const srv = require('./serveur.js');
    srv.once('listening', () => { annoncer(); powerSaveBlocker.start('prevent-app-suspension'); ok(); });
    srv.once('error', e => { delete require.cache[require.resolve('./serveur.js')]; lancement = null; echec(e); });
  });
}
/* Découverte du serveur sur le réseau local (UDP 3001) */
function annoncer() {
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  s.on('error', e => console.error(e.message));
  s.on('message', (m, r) => { if (String(m) === 'COODEFI?') s.send(`COODEFI!${PORT}`, r.port, r.address); });
  s.bind(3001);
}
ipcMain.handle('trouver', () => new Promise(ok => {
  if (lireCle()) return ok(`ws://localhost:${PORT}`);
  const s = dgram.createSocket('udp4');
  let fini = false;
  const finir = v => { if (fini) return; fini = true; clearTimeout(t); s.close(); ok(v); };
  const t = setTimeout(() => finir(''), 2500);
  s.on('error', () => finir(''));
  s.on('message', (m, r) => { const [mot, port] = String(m).split('!'); if (mot === 'COODEFI' && Number(port)) finir(`ws://${r.address}:${Number(port)}`); });
  s.bind(() => {
    s.setBroadcast(true);
    const diffusions = Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal)
      .map(i => i.address.split('.').map((o, k) => o | (~i.netmask.split('.')[k] & 255)).join('.'));
    for (const a of new Set(['255.255.255.255', ...diffusions])) s.send('COODEFI?', 3001, a, () => {});
  });
}));
// Nouveau mot de passe admin choisi dans l'administration
process.on('coodefi-admin', m => fs.writeFileSync(cle(), safeStorage.encryptString(m)));
ipcMain.handle('admin', async (_, { mdp, serveur }) => {
  try {
    const miennes = ['localhost', '127.0.0.1', ...Object.values(os.networkInterfaces()).flat().map(i => i.address)];
    const hote = serveur ? new URL(serveur).hostname : 'localhost';
    let url = serveur.replace(/^ws/, 'http');
    if (miennes.includes(hote)) {
      if (mdp.length < 8) return { erreur: 'Mot de passe admin : 8 caractères minimum.' };
      const connu = lireCle();
      if (connu && connu !== mdp) return { erreur: 'Mot de passe admin incorrect.' };
      if (!connu) {
        const { response } = await dialog.showMessageBox(win, { message: 'Ce poste va devenir le serveur COODEFI, avec ce mot de passe admin.', buttons: ['Confirmer', 'Annuler'], cancelId: 1 });
        if (response !== 0) return { erreur: 'Annulé.' };
      }
      await demarrer(mdp);
      if (!connu) fs.writeFileSync(cle(), safeStorage.encryptString(mdp));
      url = `http://localhost:${PORT}`;
    }
    const w = new BrowserWindow({ icon: path.join(__dirname, 'icon.ico'), width: 1100, height: 760, title: 'Administration COODEFI', autoHideMenuBar: true });
    await w.loadURL(url);
    await w.webContents.executeJavaScript(`document.getElementById('admin').value=${JSON.stringify(mdp)};document.getElementById('ouvrir').click()`);
    return { ips: Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address), local: miennes.includes(hote) };
  } catch (e) {
    return { erreur: e.code === 'EADDRINUSE' ? 'Le port 3000 est occupé : fermez la fenêtre noire demarrer-serveur.' : 'Serveur inaccessible : ' + e.message };
  }
});
// Sur le poste serveur, « Quitter » réduit la fenêtre : le serveur reste en ligne
// Plein écran pendant les appels
let agrandi = false;
ipcMain.on('plein', (_, on) => {
  if (on && !win.isMaximized()) { win.maximize(); agrandi = true; }
  else if (!on && agrandi) { win.unmaximize(); agrandi = false; }
});
ipcMain.on('badge', (_, url, n) => win.setOverlayIcon(n ? nativeImage.createFromDataURL(url) : null, n + ' non lus'));
ipcMain.on('quit', () => lancement ? win.minimize() : app.quit());
ipcMain.handle('save', (_, data) => {
  if (data && safeStorage.isEncryptionAvailable())
    fs.writeFileSync(file(), safeStorage.encryptString(JSON.stringify(data)));
  else fs.rmSync(file(), { force: true });
});
ipcMain.handle('load', () => {
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file()))); }
  catch { return null; }
});
