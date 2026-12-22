// Хук electron-builder: после упаковки переключает «предохранители» (fuses) в самом exe.
// Это единственная защита, которая работает ДО запуска кода приложения:
//  - RunAsNode off: переменная ELECTRON_RUN_AS_NODE не превращает Glow.exe в обычный Node;
//  - EnableNodeCliInspectArguments off: флаги --inspect и --inspect-brk не открывают отладчик (иначе --inspect-brk
//    останавливает процесс раньше, чем успеет выполниться main.cjs);
//  - EnableNodeOptionsEnvironmentVariable off: NODE_OPTIONS=--inspect не действует;
//  - OnlyLoadAppFromAsar: приложение читается только из app.asar, подложить рядом папку app нельзя.
// Если переключить не удалось — сборка падает, чтобы не выпустить exe без защиты.
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true
  });
  console.log(`  • fuses: RunAsNode, NODE_OPTIONS и --inspect выключены в ${path.basename(exe)}`);
};
