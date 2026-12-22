// Сборка Android APK: подбирает JDK 17 и Android SDK, запускает Gradle, кладёт APK в dist-bin
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const androidDir = path.join(root, 'android');
const version = require(path.join(root, 'package.json')).version;

function findJdk() {
  if (process.env.GLOW_JAVA_HOME) return process.env.GLOW_JAVA_HOME;
  const base = path.join(os.homedir(), '.glow-tools', 'jdk17-extract');
  if (fs.existsSync(base)) {
    const dir = fs.readdirSync(base).find((d) => d.startsWith('jdk-17'));
    if (dir) return path.join(base, dir);
  }
  const studio = 'C:/Program Files/Android/Android Studio/jbr';
  if (fs.existsSync(studio)) return studio;
  return process.env.JAVA_HOME;
}

function findSdk() {
  const candidates = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk')];
  return candidates.find((p) => p && fs.existsSync(p));
}

const jdk = findJdk();
const sdk = findSdk();
if (!jdk) throw new Error('Не найдена JDK 17. Положи её в ~/.glow-tools/jdk17-extract или укажи GLOW_JAVA_HOME.');
if (!sdk) throw new Error('Не найден Android SDK. Установи Android Studio или укажи ANDROID_HOME.');

fs.writeFileSync(path.join(androidDir, 'local.properties'), `sdk.dir=${sdk.replace(/\\/g, '\\\\')}\n`);
console.log(`JDK: ${jdk}\nSDK: ${sdk}`);

const env = { ...process.env, JAVA_HOME: jdk, ANDROID_HOME: sdk, PATH: `${path.join(jdk, 'bin')}${path.delimiter}${process.env.PATH}` };
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
execFileSync(`"${gradlew}"`, ['assembleDebug', '--no-daemon', '--console=plain'], { cwd: androidDir, env, stdio: 'inherit', shell: true });

const apk = path.join(androidDir, 'app/build/outputs/apk/debug/app-debug.apk');
const outDir = path.join(root, '..', 'dist-bin');
fs.mkdirSync(outDir, { recursive: true });
const target = path.join(outDir, `Glow-${version}.apk`);
fs.copyFileSync(apk, target);
console.log(`APK готов: ${target}`);
