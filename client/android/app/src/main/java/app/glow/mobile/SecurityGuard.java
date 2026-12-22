package app.glow.mobile;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Проверка окружения для геомодуля. Вход в приложение она НЕ блокирует: root, эмулятор или установленный
 * менеджер хуков только попадают в маску env, которую сервер видит рядом с точкой (заголовок X-Glow-Env).
 * Координаты перестают уходить, только когда подмена активна: найден Frida/Xposed в самом процессе
 * или система сообщила, что точка подставная (см. LocationService.spoofActive).
 *
 * Важно: это сигнал, а не броня. Пересобранный клиент может отключить и эту проверку; серверная часть
 * (сверка скорости, акселерометра и отпечатка подписи) поэтому не доверяет телефону на слово.
 */
final class SecurityGuard {
    static final int ENV_ROOT = 1;
    /** Хук-фреймворк работает прямо в процессе приложения */
    static final int ENV_HOOK = 2;
    static final int ENV_FRIDA = 4;
    static final int ENV_EMULATOR = 8;
    /** На телефоне стоит приложение для подмены GPS (само по себе ещё не подмена) */
    static final int ENV_SPOOF_APP = 16;
    /** Установлен менеджер хуков (LSPosed/Xposed Installer), но в процессе Glow он не замечен */
    static final int ENV_HOOK_PKG = 32;

    /** Перепроверка не чаще раза в 30 минут: служба просыпается от каждого push, а батарея важнее */
    private static final long TTL_MS = 30 * 60_000L;
    private static final String[] SU_PATHS = {
        "/system/bin/su", "/system/xbin/su", "/sbin/su", "/su/bin/su", "/system/sd/xbin/su",
        "/system/app/Superuser.apk", "/system/bin/failsafe/su", "/data/local/xbin/su", "/data/local/bin/su"
    };
    /** Пакеты должны совпадать с <queries> в манифесте, иначе с Android 11 система их не покажет */
    static final String[] HOOK_PACKAGES = {
        "de.robv.android.xposed.installer", "org.lsposed.manager", "io.github.lsposed.manager", "com.saurik.substrate"
    };
    static final String[] ROOT_PACKAGES = { "com.topjohnwu.magisk", "eu.chainfire.supersu", "com.noshufou.android.su" };
    static final String[] SPOOF_PACKAGES = {
        "com.lexa.fakegps", "com.incorporateapps.fakegps.fre", "com.blogspot.newapphorizons.fakegps", "com.fakegps.mock",
        "ru.gavrikov.mocklocations", "com.theappninjas.gpsjoystick", "com.evezzon.fakegps", "com.gsmartstudio.fakegps",
        "com.usefullapps.fakegpslocation", "com.rosteam.gpsemulator", "fr.dvilleneuve.lockito", "com.lkr.fakelocation"
    };

    private static final ExecutorService POOL = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "glow-guard");
        t.setDaemon(true);
        return t;
    });

    private static volatile int env = 0;
    private static volatile long envAt = 0;
    private static volatile String sig = null;
    private static volatile boolean running = false;

    private SecurityGuard() {
    }

    /** Последний результат проверки (0, пока первая ещё не закончилась). Не блокирует, можно звать из любого потока */
    static int env() {
        return env;
    }

    /** Подмена активна: хук в процессе или Frida. Root и эмулятор сюда не входят */
    static boolean blocksLocation() {
        return (env & (ENV_HOOK | ENV_FRIDA)) != 0;
    }

    /** SHA-256 сертификата подписи APK, hex в нижнем регистре; пусто, если прочитать не удалось */
    static String signature(Context c) {
        String s = sig;
        if (s != null) return s;
        s = computeSignature(c.getApplicationContext());
        sig = s;
        return s;
    }

    /** Перепроверить окружение в фоне, не чаще раза в 30 минут. Сокет и чтение /proc нельзя делать в главном потоке */
    static void refreshAsync(Context c) {
        final Context app = c.getApplicationContext();
        if (running || System.currentTimeMillis() - envAt < TTL_MS) return;
        running = true;
        try {
            POOL.execute(() -> {
                try {
                    signature(app);
                    env = scan(app);
                    envAt = System.currentTimeMillis();
                } catch (Throwable ignored) {
                    // проверка не критична: без неё работаем как раньше
                } finally {
                    running = false;
                }
            });
        } catch (Exception e) {
            running = false;
        }
    }

    /** Для плагина: синхронная проверка (зовётся не из главного потока, у Capacitor плагины работают в своём) */
    static int scanNow(Context c) {
        Context app = c.getApplicationContext();
        signature(app);
        env = scan(app);
        envAt = System.currentTimeMillis();
        return env;
    }

    // ---------- проверки ----------

    private static int scan(Context c) {
        int e = 0;
        if (rooted(c)) e |= ENV_ROOT;
        if (hookedInProcess()) e |= ENV_HOOK;
        if (fridaPresent()) e |= ENV_FRIDA;
        if (emulator()) e |= ENV_EMULATOR;
        if (anyInstalled(c, SPOOF_PACKAGES)) e |= ENV_SPOOF_APP;
        if (anyInstalled(c, HOOK_PACKAGES)) e |= ENV_HOOK_PKG;
        return e;
    }

    private static boolean rooted(Context c) {
        String tags = Build.TAGS;
        if (tags != null && tags.contains("test-keys")) return true;
        for (String p : SU_PATHS) if (new File(p).exists()) return true;
        return anyInstalled(c, ROOT_PACKAGES);
    }

    /** Xposed/LSPosed внутри нашего процесса: загружается их мост или он виден в стеке вызовов */
    private static boolean hookedInProcess() {
        try {
            ClassLoader.getSystemClassLoader().loadClass("de.robv.android.xposed.XposedBridge");
            return true;
        } catch (Throwable ignored) {
            // моста нет
        }
        try {
            for (StackTraceElement el : new Throwable().getStackTrace()) {
                String cls = el.getClassName();
                if (cls.startsWith("de.robv.android.xposed") || cls.startsWith("org.lsposed") || cls.startsWith("com.saurik.substrate")) return true;
            }
        } catch (Throwable ignored) {
            // нет стека
        }
        return mapsContain("XposedBridge", "lspd", "edxp", "libsubstrate");
    }

    /** Frida: сервер на стандартном порту или её библиотеки в памяти процесса */
    private static boolean fridaPresent() {
        if (new File("/data/local/tmp/frida-server").exists()) return true;
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress("127.0.0.1", 27042), 150);
            return true;
        } catch (Exception ignored) {
            // порт закрыт — норма
        }
        return mapsContain("frida", "gum-js-loop", "linjector");
    }

    /** Есть ли в списке подгруженных в процесс библиотек одна из подстрок (читаем построчно, до первого совпадения) */
    private static boolean mapsContain(String... needles) {
        try (BufferedReader r = new BufferedReader(new FileReader("/proc/self/maps"))) {
            String line;
            while ((line = r.readLine()) != null) {
                for (String n : needles) if (line.contains(n)) return true;
            }
        } catch (Exception ignored) {
            // нет доступа — считаем, что чисто
        }
        return false;
    }

    private static boolean emulator() {
        String fp = Build.FINGERPRINT == null ? "" : Build.FINGERPRINT;
        String model = Build.MODEL == null ? "" : Build.MODEL;
        String hw = Build.HARDWARE == null ? "" : Build.HARDWARE;
        String product = Build.PRODUCT == null ? "" : Build.PRODUCT;
        return fp.startsWith("generic") || fp.startsWith("unknown") || fp.contains("emulator") || fp.contains("sdk_gphone")
            || model.contains("Emulator") || model.contains("Android SDK built for") || model.contains("sdk_gphone")
            || hw.contains("goldfish") || hw.contains("ranchu")
            || product.startsWith("sdk") || product.contains("emulator")
            || "Genymotion".equalsIgnoreCase(Build.MANUFACTURER);
    }

    private static boolean anyInstalled(Context c, String[] packages) {
        PackageManager pm = c.getPackageManager();
        for (String p : packages) {
            try {
                pm.getPackageInfo(p, 0);
                return true;
            } catch (PackageManager.NameNotFoundException ignored) {
                // не установлен (или скрыт от нас правилами видимости пакетов)
            } catch (Exception ignored) {
                // менеджер пакетов недоступен
            }
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    private static String computeSignature(Context c) {
        try {
            PackageManager pm = c.getPackageManager();
            Signature[] signers;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                SigningInfo si = pi.signingInfo;
                if (si == null) return "";
                signers = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
            } else {
                PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
                signers = pi.signatures;
            }
            if (signers == null || signers.length == 0) return "";
            // Текущий сертификат подписи — последний в истории; при нескольких подписантах берём первого
            Signature cur = signers[signers.length - 1];
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] h = md.digest(cur.toByteArray());
            StringBuilder sb = new StringBuilder(64);
            for (byte b : h) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
