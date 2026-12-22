package app.glow.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKeys;

/**
 * Токен сессии в зашифрованном виде: EncryptedSharedPreferences, ключ — в Android Keystore
 * (достать его из резервной копии или с рутованного бэкапа файлов нельзя).
 * Android 5 (API 22) Keystore для этого не годится — там хранилище недоступно, и токен остаётся у WebView, как раньше.
 */
final class SecureStore {
    private static final String FILE = "glow_secure";
    private static volatile SharedPreferences prefs;

    private SecureStore() {}

    /** null — зашифрованное хранилище на этом телефоне недоступно */
    static synchronized SharedPreferences get(Context c) {
        if (prefs != null) return prefs;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return null;
        Context app = c.getApplicationContext();
        try {
            prefs = open(app);
        } catch (Exception first) {
            // Ключ в Keystore потерян (сброс блокировки экрана, перенос на другой телефон) — файл уже не прочитать.
            // Начинаем с чистого: человеку придётся войти заново, но приложение не падает
            try {
                app.deleteSharedPreferences(FILE);
                prefs = open(app);
            } catch (Exception second) {
                prefs = null;
            }
        }
        return prefs;
    }

    private static SharedPreferences open(Context app) throws Exception {
        String key = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC);
        return EncryptedSharedPreferences.create(
            FILE,
            key,
            app,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }

    static String token(Context c) {
        SharedPreferences p = get(c);
        if (p == null) return null;
        migrateLegacy(c, p);
        return p.getString("token", null);
    }

    /** false — сохранить негде */
    static boolean setToken(Context c, String token) {
        SharedPreferences p = get(c);
        if (p == null) return false;
        SharedPreferences.Editor e = p.edit();
        if (token == null) e.remove("token");
        else e.putString("token", token);
        return e.commit();
    }

    /** Токен для фоновой службы. На Android 5 шифровать нечем — там он, как и раньше, в обычных настройках приложения */
    static String serviceToken(Context c) {
        if (get(c) != null) return token(c);
        return c.getSharedPreferences(LocationService.PREFS, Context.MODE_PRIVATE).getString("token", null);
    }

    static void setServiceToken(Context c, String token) {
        if (setToken(c, token)) return;
        SharedPreferences.Editor e = c.getSharedPreferences(LocationService.PREFS, Context.MODE_PRIVATE).edit();
        if (token == null) e.remove("token");
        else e.putString("token", token);
        e.apply();
    }

    /** До 3.13 фоновая служба держала токен открытым текстом — переносим и стираем старую копию */
    private static void migrateLegacy(Context c, SharedPreferences secure) {
        SharedPreferences plain = c.getSharedPreferences(LocationService.PREFS, Context.MODE_PRIVATE);
        String old = plain.getString("token", null);
        if (old == null) return;
        if (secure.getString("token", null) == null) secure.edit().putString("token", old).commit();
        plain.edit().remove("token").commit();
    }
}
