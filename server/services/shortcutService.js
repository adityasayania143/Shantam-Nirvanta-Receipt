const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function resolveDesktopPath() {
  if (process.env.SHANTAM_DESKTOP_DIR) {
    return path.resolve(process.env.SHANTAM_DESKTOP_DIR);
  }
  return null;
}

async function getWindowsDesktopPath() {
  const override = resolveDesktopPath();
  if (override) {
    fs.mkdirSync(override, { recursive: true });
    return override;
  }

  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-Command', "[Environment]::GetFolderPath('Desktop')"],
    { windowsHide: true }
  );
  const resolved = String(stdout || '').trim();
  if (!resolved || !fs.existsSync(resolved)) {
    throw new Error('Could not locate Windows Desktop directory');
  }
  return resolved;
}

function buildLauncherBatch(port = 3001) {
  const safePort = Number(port) || 3001;
  return `@echo off
setlocal
cd /d "%~dp0"
set "APP_URL=http://localhost:${safePort}"
set "HEALTH_URL=http://localhost:${safePort}/api/health"

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%HEALTH_URL%' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if %errorlevel%==0 goto OPEN_BROWSER

start "Shantam Nirvanta Server" /MIN cmd /c "cd /d \"%~dp0\" && set PORT=${safePort} && node server/index.js"

for /L %%i in (1,1,20) do (
  powershell -NoProfile -Command "Start-Sleep -Milliseconds 500; try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%HEALTH_URL%' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
  if not errorlevel 1 goto OPEN_BROWSER
)

:OPEN_BROWSER
start "" "%APP_URL%"
exit /b 0
`;
}

async function buildAppIconIfNeeded() {
  const iconPath = path.join(ROOT_DIR, 'storage', 'shantam_icon.ico');
  if (fs.existsSync(iconPath)) return iconPath;

  try {
    const { chromium } = require('playwright-core');
    const candidates = [
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ].filter(Boolean);
    const executablePath = candidates.find((p) => fs.existsSync(p));
    const browser = await chromium.launch({ executablePath, headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 128, height: 128 } });
      await page.setContent(`
        <html><body style="margin:0;background:transparent;display:flex;align-items:center;justify-content:center;width:128px;height:128px;">
          <svg viewBox="0 0 128 128" width="128" height="128" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#ec2682"/>
                <stop offset="100%" stop-color="#a21258"/>
              </linearGradient>
            </defs>
            <rect x="6" y="6" width="116" height="116" rx="28" fill="url(#g)" stroke="#ffffff" stroke-width="4"/>
            <text x="64" y="56" text-anchor="middle" font-family="Georgia,serif" font-size="34" font-weight="bold" fill="#ffffff">SN</text>
            <rect x="24" y="72" width="80" height="26" rx="13" fill="#ffffff"/>
            <text x="64" y="90" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="bold" fill="#b5125d">TOWER-C</text>
          </svg>
        </body></html>
      `);
      const pngBuffer = Buffer.from(await page.screenshot({ type: 'png', omitBackground: true }));

      // Wrap 128x128 PNG inside standard Windows .ico container
      const header = Buffer.alloc(22);
      header.writeUInt16LE(0, 0); // reserved
      header.writeUInt16LE(1, 2); // type = 1 (ICO)
      header.writeUInt16LE(1, 4); // image count = 1
      header.writeUInt8(128, 6); // width
      header.writeUInt8(128, 7); // height
      header.writeUInt8(0, 8); // color palette
      header.writeUInt8(0, 9); // reserved
      header.writeUInt16LE(1, 10); // planes
      header.writeUInt16LE(32, 12); // bpp
      header.writeUInt32LE(pngBuffer.length, 14); // bytes
      header.writeUInt32LE(22, 18); // offset

      fs.mkdirSync(path.dirname(iconPath), { recursive: true });
      fs.writeFileSync(iconPath, Buffer.concat([header, pngBuffer]));
      return iconPath;
    } finally {
      await browser.close();
    }
  } catch {
    return null;
  }
}

async function createDesktopShortcut({ port = 3001 } = {}) {
  if (process.platform !== 'win32') {
    throw new Error('Desktop shortcut creation is supported on Windows');
  }

  const desktopDir = await getWindowsDesktopPath();
  const launcherPath = path.join(ROOT_DIR, 'launch-shantam-nirvanta.bat');
  fs.writeFileSync(launcherPath, buildLauncherBatch(port), 'utf8');

  const iconPath = await buildAppIconIfNeeded();
  const shortcutPath = path.join(desktopDir, 'Shantam Nirvanta Receipts.lnk');

  const esc = (s) => String(s).replace(/'/g, "''");
  const psLines = [
    "$ws = New-Object -ComObject WScript.Shell;",
    `$sc = $ws.CreateShortcut('${esc(shortcutPath)}');`,
    `$sc.TargetPath = '${esc(launcherPath)}';`,
    `$sc.WorkingDirectory = '${esc(ROOT_DIR)}';`,
    '$sc.WindowStyle = 7;',
    "$sc.Description = 'Open Shantam Nirvanta Tower-C Receipt Management System';",
  ];
  if (iconPath && fs.existsSync(iconPath)) {
    psLines.push(`$sc.IconLocation = '${esc(iconPath)},0';`);
  }
  psLines.push('$sc.Save();');

  await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psLines.join(' ')], {
    windowsHide: true,
  });

  return {
    shortcutPath,
    launcherPath,
    url: `http://localhost:${Number(port) || 3001}`,
  };
}

module.exports = {
  createDesktopShortcut,
};
