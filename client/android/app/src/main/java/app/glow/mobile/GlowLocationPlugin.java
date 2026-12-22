package app.glow.mobile;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.os.Build;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.location.LocationServices;

/** Мост между приложением и LocationService: запуск/остановка службы и точки из неё, пока приложение на экране */
@CapacitorPlugin(name = "GlowLocation")
public class GlowLocationPlugin extends Plugin {
    private final LocationService.Sink sink = this::deliver;

    @Override
    public void load() {
        LocationService.sink = sink;
    }

    private void deliver(Location l) {
        JSObject o = new JSObject();
        o.put("lat", l.getLatitude());
        o.put("lng", l.getLongitude());
        o.put("accuracy", l.hasAccuracy() ? l.getAccuracy() : 50);
        if (l.hasSpeed()) o.put("speed", l.getSpeed());
        if (l.hasBearing()) o.put("heading", l.getBearing());
        o.put("time", l.getTime());
        // Заряд едет вместе с каждой точкой: не ждём отдельного события Battery Status API (в WebView его нет)
        int[] b = LocationService.batteryNow(getContext());
        if (b[0] >= 0) {
            o.put("battery", b[0]);
            o.put("charging", b[1] == 1);
        }
        // Акселерометр/датчик значимого движения: лежит телефон или нет (нет поля — датчика нет)
        Boolean motion = LocationService.motionNow();
        if (motion != null) o.put("motion", motion.booleanValue());
        notifyListeners("location", o);
    }

    private boolean hasLocation() {
        Context c = getContext();
        return ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasAlways() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** server, token — куда служба шлёт точки в фоне */
    @PluginMethod
    public void start(PluginCall call) {
        String server = call.getString("server");
        String token = call.getString("token");
        if (server == null || token == null || !hasLocation()) {
            call.resolve(result(false));
            return;
        }
        SecureStore.setServiceToken(getContext(), token);
        SharedPreferences p = getContext().getSharedPreferences(LocationService.PREFS, Context.MODE_PRIVATE);
        p.edit().putString("server", server).putBoolean("enabled", true).apply();
        LocationService.sink = sink;
        LocationService.setAppVisible(true);
        try {
            LocationService.start(getContext());
            call.resolve(result(true));
        } catch (Exception e) {
            call.resolve(result(false));
        }
    }

    /** Открыта ли сама вкладка карты: чаты/маркет/профиль -> экономные 45 секунд без точного GPS */
    @PluginMethod
    public void setScreen(PluginCall call) {
        LocationService.setScreenMap(Boolean.TRUE.equals(call.getBoolean("map", false)));
        call.resolve();
    }

    /** Друг открыл карту: последняя точка + свежий заряд, точный GPS не дольше watchLeaseSec секунд */
    @PluginMethod
    public void locate(PluginCall call) {
        Integer lease = call.getInt("watchLeaseSec", 0);
        LocationService.locate(getContext(), lease == null ? 0 : Math.max(0, lease));
        JSObject o = new JSObject();
        o.put("ok", true);
        call.resolve(o);
    }

    /** Мгновенный заряд из BatteryManager (Battery Status API в Android WebView недоступен) */
    @PluginMethod
    public void battery(PluginCall call) {
        int[] b = LocationService.batteryNow(getContext());
        JSObject o = new JSObject();
        o.put("level", b[0]);
        o.put("charging", b[1] == 1);
        call.resolve(o);
    }

    /** Выход из аккаунта или фон выключен в настройках (токен при выходе стирает само приложение через GlowSecure) */
    @PluginMethod
    public void stop(PluginCall call) {
        SharedPreferences p = getContext().getSharedPreferences(LocationService.PREFS, Context.MODE_PRIVATE);
        p.edit().putBoolean("enabled", false).apply();
        LocationService.stop(getContext());
        call.resolve();
    }

    /** «Разрешить всегда»: служба переживёт перезапуск телефона и сможет отвечать на «тихий» push */
    @PluginMethod
    public void requestAlways(PluginCall call) {
        if (hasAlways() || getActivity() == null) {
            call.resolve(result(true));
            return;
        }
        // На Android 11+ откроется страница настроек с вариантом «Разрешить в любом режиме»
        ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.ACCESS_BACKGROUND_LOCATION }, 7302);
        call.resolve(result(true));
    }

    /** Последняя точка телефона подставная? Нужно, когда точки идут через Capacitor, а не через службу */
    @PluginMethod
    public void lastMock(PluginCall call) {
        JSObject o = new JSObject();
        if (!hasLocation()) {
            o.put("mock", false);
            call.resolve(o);
            return;
        }
        try {
            LocationServices.getFusedLocationProviderClient(getContext()).getLastLocation()
                .addOnSuccessListener(l -> {
                    o.put("mock", LocationService.isMock(l));
                    call.resolve(o);
                })
                .addOnFailureListener(e -> {
                    o.put("mock", false);
                    call.resolve(o);
                });
        } catch (SecurityException e) {
            o.put("mock", false);
            call.resolve(o);
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject o = result(LocationService.enabled(getContext()));
        o.put("always", hasAlways());
        call.resolve(o);
    }

    private JSObject result(boolean ok) {
        JSObject o = new JSObject();
        o.put("ok", ok);
        return o;
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        LocationService.sink = sink;
        LocationService.setAppVisible(true);
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        LocationService.setAppVisible(false);
    }

    @Override
    protected void handleOnDestroy() {
        LocationService.setAppVisible(false);
        if (LocationService.sink == sink) LocationService.sink = null;
        super.handleOnDestroy();
    }
}
