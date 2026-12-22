package app.glow.mobile;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Смена иконки на рабочем столе: включаем один activity-alias из манифеста, остальные выключаем.
 *
 * Почему иконка не меняется сразу: если выключить ярлык, с которого приложение сейчас запущено, лаунчер
 * (Samsung, Xiaomi, часть Pixel) убирает старый значок с рабочего стола, а по нажатию на него пишет «приложение удалено»,
 * иногда ещё и закрывает окно. Поэтому выбор запоминается, а переключение делается, когда приложение свёрнуто.
 * Значок на рабочем столе, который не пропадёт при следующих сменах, — pin(): закреплённый ярлык ведёт прямо в
 * MainActivity, а не в alias.
 */
@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {
    private static final String[] VARIANTS = { "default", "night", "nature", "autumn", "halloween", "winter", "love", "gold", "neon" };

    private static final String PREFS = "glow_icon";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private ComponentName alias(String variant) {
        String suffix = variant.substring(0, 1).toUpperCase() + variant.substring(1);
        return new ComponentName(getContext(), "app.glow.mobile.Icon" + suffix);
    }

    @PluginMethod
    public void get(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        String current = "default";
        for (String v : VARIANTS) {
            int state = pm.getComponentEnabledSetting(alias(v));
            boolean on = state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                || (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && v.equals("default"));
            if (on) { current = v; break; }
        }
        // Выбрано, но ещё не применено (приложение на экране): показываем выбранное
        String pending = prefs().getString("pending", null);
        JSObject ret = new JSObject();
        ret.put("name", pending != null ? pending : current);
        call.resolve(ret);
    }

    @PluginMethod
    public void set(PluginCall call) {
        String name = call.getString("name", "default");
        boolean known = false;
        for (String v : VARIANTS) if (v.equals(name)) known = true;
        if (!known) {
            call.reject("unknown icon");
            return;
        }
        // Применим, когда приложение уйдёт в фон (handleOnPause): выключать ярлык под ногами нельзя
        prefs().edit().putString("pending", name).apply();
        call.resolve();
    }

    private void apply(String name) {
        PackageManager pm = getContext().getPackageManager();
        // Сначала включаем новый ярлык, потом выключаем остальные — иначе на миг не будет ни одного
        pm.setComponentEnabledSetting(alias(name), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        for (String v : VARIANTS) {
            if (!v.equals(name)) {
                pm.setComponentEnabledSetting(alias(v), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            }
        }
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        String pending = prefs().getString("pending", null);
        if (pending == null) return;
        prefs().edit().remove("pending").apply();
        try {
            apply(pending);
        } catch (Exception ignored) {
            // не вышло — останется прежняя иконка
        }
    }

    /** Закрепить значок Glow на рабочем столе: он ведёт в приложение напрямую и не пропадает при смене иконки */
    @PluginMethod
    public void pin(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ok", false);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(ret);
            return;
        }
        try {
            Context c = getContext();
            ShortcutManager sm = c.getSystemService(ShortcutManager.class);
            String name = call.getString("name", "default");
            int res = c.getResources().getIdentifier("ic_glow_" + name, "mipmap", c.getPackageName());
            if (sm == null || !sm.isRequestPinShortcutSupported() || res == 0) {
                call.resolve(ret);
                return;
            }
            Intent open = new Intent(Intent.ACTION_MAIN).setComponent(new ComponentName(c, "app.glow.mobile.MainActivity")).addCategory(Intent.CATEGORY_LAUNCHER);
            ShortcutInfo info = new ShortcutInfo.Builder(c, "glow-home-" + name)
                .setShortLabel("Glow")
                .setIcon(Icon.createWithResource(c, res))
                .setIntent(open)
                .build();
            ret.put("ok", sm.requestPinShortcut(info, null));
        } catch (Exception ignored) {
            // лаунчер не поддерживает закрепление
        }
        call.resolve(ret);
    }
}
