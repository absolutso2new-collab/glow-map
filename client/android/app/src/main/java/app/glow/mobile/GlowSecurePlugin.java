package app.glow.mobile;

import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Токен сессии для приложения: читается и пишется только через зашифрованное хранилище (SecureStore) */
@CapacitorPlugin(name = "GlowSecure")
public class GlowSecurePlugin extends Plugin {

    /** Отпечаток подписи APK (SHA-256) и маска признаков окружения; уходит на сервер в заголовках X-Glow-Sig / X-Glow-Env */
    @PluginMethod
    public void attest(PluginCall call) {
        JSObject o = new JSObject();
        try {
            o.put("sig", SecurityGuard.signature(getContext()));
            o.put("env", SecurityGuard.scanNow(getContext()));
        } catch (Throwable e) {
            o.put("sig", "");
            o.put("env", 0);
        }
        call.resolve(o);
    }

    @PluginMethod
    public void get(PluginCall call) {
        JSObject o = new JSObject();
        if (!"token".equals(call.getString("key"))) {
            call.reject("unknown key");
            return;
        }
        SharedPreferences p = SecureStore.get(getContext());
        o.put("ok", p != null);
        o.put("value", p == null ? null : SecureStore.token(getContext()));
        call.resolve(o);
    }

    @PluginMethod
    public void set(PluginCall call) {
        if (!"token".equals(call.getString("key"))) {
            call.reject("unknown key");
            return;
        }
        String value = call.getString("value");
        JSObject o = new JSObject();
        o.put("ok", SecureStore.setToken(getContext(), value));
        call.resolve(o);
    }
}
