const { app, BrowserWindow, ipcMain, safeStorage, Notification, dialog } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs'), path = require('path');
let win, quitting = false;
const file = () => path.join(app.getPath('userData'), 'compte.bin');

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  app.setAppUserModelId('cd.coodefi.phone');
  // Lancement à l'ouverture de la session Windows (version installée)
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });
  win = new BrowserWindow({
    width: 430, height: 840, minWidth: 380, minHeight: 640, title: 'COODEFI PHONE',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false,
                      autoplayPolicy: 'no-user-gesture-required' }
  });
  win.loadFile('index.html');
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
ipcMain.on('quit', () => app.quit());
ipcMain.handle('save', (_, data) => {
  if (data && safeStorage.isEncryptionAvailable())
    fs.writeFileSync(file(), safeStorage.encryptString(JSON.stringify(data)));
  else fs.rmSync(file(), { force: true });
});
ipcMain.handle('load', () => {
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file()))); }
  catch { return null; }
});
