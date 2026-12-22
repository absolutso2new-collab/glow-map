package app.glow.mobile;

import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int NIGHT = Color.parseColor("#000000");

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Зашифрованное хранилище токена открывается через ключ в Keystore — на части телефонов это сотни миллисекунд, а страница
        // ждёт токен до первого экрана. Прогреваем в фоне, пока грузится WebView; тот же замок не даст открыть его дважды
        final android.content.Context appContext = getApplicationContext();
        new Thread(() -> SecureStore.get(appContext), "glow-secure-warmup").start();
        registerPlugin(AppIconPlugin.class);
        registerPlugin(UpdaterPlugin.class);
        registerPlugin(GlowLocationPlugin.class);
        registerPlugin(GlowSecurePlugin.class);
        super.onCreate(savedInstanceState);
        // Отладка WebView (chrome://inspect) — только в сборке, которую сам собрали с GLOW_DEBUGGABLE=1; в выпущенном приложении выключена
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        darkSystemBars();
        tuneWebView();
        requestMaxRefreshRate();
    }

    @Override
    public void onResume() {
        super.onResume();
        // Samsung и другие сбрасывают частоту при возврате из фона — просим её снова
        requestMaxRefreshRate();
    }

    /** Самая высокая частота экрана (120 Гц на S25 Ultra и т.п.) при том же разрешении */
    private void requestMaxRefreshRate() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        try {
            Window window = getWindow();
            Display display = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? getDisplay() : getWindowManager().getDefaultDisplay();
            if (display == null) return;
            Display.Mode current = display.getMode();
            Display.Mode best = current;
            for (Display.Mode m : display.getSupportedModes()) {
                boolean sameSize = m.getPhysicalWidth() == current.getPhysicalWidth() && m.getPhysicalHeight() == current.getPhysicalHeight();
                if (sameSize && m.getRefreshRate() > best.getRefreshRate() + 0.5f) best = m;
            }
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.preferredDisplayModeId = best.getModeId();
            lp.preferredRefreshRate = best.getRefreshRate();
            window.setAttributes(lp);
        } catch (Exception ignored) {
            // не критично: останется частота по умолчанию
        }
    }

    /** Строка состояния и панель жестов под цвет приложения, без белых полос */
    private void darkSystemBars() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(NIGHT);
        window.setNavigationBarColor(NIGHT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) window.setNavigationBarDividerColor(NIGHT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.setNavigationBarContrastEnforced(false);
        View decor = window.getDecorView();
        decor.setBackgroundColor(NIGHT);
        // Светлые значки на тёмном фоне
        int flags = decor.getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(flags);
    }

    private void tuneWebView() {
        if (getBridge() == null) return;
        WebView web = getBridge().getWebView();
        if (web == null) return;
        web.setBackgroundColor(NIGHT);
        // Крупный шрифт в настройках телефона не ломает вёрстку
        web.getSettings().setTextZoom(100);
        web.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
        // Без «резинки» по краям — прокрутка как в нативном приложении
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        }
    }
}
