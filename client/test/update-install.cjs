// Обновление в exe: установленное приложение качает установщик нового выпуска во временную папку и запускает его с --updated;
// портативная копия (3.17 и старше) качает exe рядом, убирает себя и запускает новый — так она переезжает на установщик.
// Вместо настоящего установщика — крошечный exe, который записывает свои аргументы в файл (собирается компилятором .NET из Windows).
// Запуск (после npm run build): node client/test/update-install.cjs
const { _electron } = require('playwright-core');
const { execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

let failed = 0;
const check = (cond, label) => {
  if (!cond) failed++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const csc = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'glow-upd-'));

function buildFakeInstaller() {
  const src = path.join(work, 'fake.cs');
  fs.writeFileSync(
    src,
    'using System; using System.IO;\nclass P { static void Main(string[] a) { File.AppendAllText(Environment.GetEnvironmentVariable("GLOW_FAKE_INSTALL_OUT"), "ARGS:" + string.Join("|", a) + "\\n"); } }\n'
  );
  const exe = path.join(work, 'fake.exe');
  execFileSync(csc, ['/nologo', `/out:${exe}`, src], { stdio: 'pipe' });
  return fs.readFileSync(exe);
}

async function run({ portable }) {
  const label = portable ? 'портативная копия' : 'установленное приложение';
  const userData = fs.mkdtempSync(path.join(work, 'ud-'));
  const out = path.join(work, `out-${portable ? 'p' : 'i'}.txt`);
  const exeBytes = buildFakeInstaller();
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits++;
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': exeBytes.length });
    res.end(exeBytes);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;

  const env = { ...process.env, GLOW_TEST_USERDATA: userData, GLOW_TEST_RELEASES_PREFIX: base, GLOW_FAKE_INSTALL_OUT: out };
  delete env.PORTABLE_EXECUTABLE_FILE;
  let oldExe = '';
  if (portable) {
    const dir = path.join(work, 'portable');
    fs.mkdirSync(dir, { recursive: true });
    oldExe = path.join(dir, 'Glow-3.17.3.exe');
    fs.writeFileSync(oldExe, 'старая портативная версия');
    env.PORTABLE_EXECUTABLE_FILE = oldExe;
  }

  const app = await _electron.launch({
    executablePath: path.join(__dirname, '../node_modules/electron/dist/electron.exe'),
    args: [path.join(__dirname, 'update-install-main.cjs')],
    env
  });
  const p = await app.firstWindow();
  await p.context().route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
  await p.waitForLoadState('domcontentloaded');

  // Чужой адрес отвергается, как и раньше
  const bad = await p.evaluate(() => window.glowDesktop.installUpdate('https://evil.example/Glow-9.9.9.exe', '9.9.9'));
  check(bad.ok === false, `${label}: чужой адрес обновления отвергнут (${bad.error})`);

  const progress = [];
  await p.exposeFunction('onProgress', (v) => progress.push(v));
  await p.evaluate(() => window.glowDesktop.onUpdateProgress((v) => window.onProgress(v)));
  const r = await p.evaluate((u) => window.glowDesktop.installUpdate(u, '9.9.9'), `${base}Glow-9.9.9.exe`);
  check(r.ok === true, `${label}: обновление принято (${JSON.stringify(r)})`);
  check(hits === 1, `${label}: установщик скачан один раз`);
  check(progress.length > 0 && progress[progress.length - 1].done === exeBytes.length, `${label}: прогресс дошёл до полного размера`);

  // Приложение выходит само, дальше работает установщик
  await app.waitForEvent('close', { timeout: 8000 }).catch(() => undefined);
  let text = '';
  for (let i = 0; i < 40 && !text; i++) {
    await wait(250);
    if (fs.existsSync(out)) text = fs.readFileSync(out, 'utf8');
  }
  if (portable) {
    check(/ARGS:\s*$/m.test(text), `${label}: новый exe запущен без аргументов (${JSON.stringify(text.trim())})`);
    await wait(1500);
    check(!fs.existsSync(oldExe), `${label}: старый exe убран`);
    check(fs.existsSync(path.join(path.dirname(oldExe), 'Glow-9.9.9.exe')), `${label}: новый exe лежит рядом`);
  } else {
    check(/ARGS:--updated\s*$/m.test(text), `${label}: установщик запущен с --updated (${JSON.stringify(text.trim())})`);
    check(fs.existsSync(path.join(os.tmpdir(), 'glow-update', 'Glow-9.9.9.exe')), `${label}: установщик лежит во временной папке`);
    fs.rmSync(path.join(os.tmpdir(), 'glow-update', 'Glow-9.9.9.exe'), { force: true });
  }
  server.close();
  await app.close().catch(() => undefined);
}

(async () => {
  await run({ portable: false });
  await run({ portable: true });
  fs.rmSync(work, { recursive: true, force: true });
  console.log(failed ? `\n${failed} провалено` : '\nвсё прошло');
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
