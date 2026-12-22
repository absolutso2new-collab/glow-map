package app.glow.mobile;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.tasks.CancellationTokenSource;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Геопозиция для Glow: одна служба и для открытого приложения, и для фона.
 *
 * Батарея по принципам Zenly / Blink:
 *  - PASSIVE_PROVIDER подписан всегда (0% батареи): бесплатно забираем точки, которые просят другие приложения;
 *  - экран открыт, но не карта — Wi-Fi/вышки раз в 45 секунд;
 *  - экран открыт, карта, стоим — точная точка раз в 20 секунд и только при сдвиге на 10 метров;
 *  - экран открыт, карта, едем (speed >= 1.2 м/с) — GPS раз в 3–4 секунды;
 *  - фон, никто не смотрит — только экономный режим раз в 4 минуты и сдвиг 100 метров, без постоянного GPS;
 *  - фон, друг смотрит (watchLease) — сразу последняя точка и заряд, затем GPS раз в 8 секунд в движении;
 *    на месте — одна точная точка и GPS выключается; через 60 секунд без продления аренды — жёсткий таймаут;
 *  - заряд ниже 20% — только Wi-Fi/вышки раз в 5 минут.
 *
 * Заряд читается через BatteryManager (BATTERY_PROPERTY_CAPACITY + isCharging) на каждом событии и едет
 * вместе с каждой точкой, поэтому друзья видят процент и молнию даже когда телефон спит.
 */
public class LocationService extends Service {
    static final String PREFS = "glow_location";
    static final String ACTION_LOCATE = "app.glow.mobile.LOCATE";
    static final String EXTRA_WATCH_LEASE_SEC = "watchLeaseSec";
    private static final String CHANNEL = "location";
    private static final int NOTE_ID = 7071;

    /** Пассивная подписка: другие приложения просят GPS — координаты бесплатно достаются и нам */
    private static final long PASSIVE_MIN_TIME_MS = 60_000L;
    private static final float PASSIVE_MIN_DISTANCE_M = 50f;
    /** Пока друг смотрит, раз в 45 секунд шлём дешёвый POST — так сервер продлевает аренду, пока карта открыта */
    private static final long WATCH_KEEPALIVE_MS = 45_000L;

    /** Куда отдавать точки, пока приложение открыто (ставит GlowLocationPlugin) */
    interface Sink {
        void onFix(Location l);
    }

    static volatile Sink sink;
    static volatile boolean appVisible = false;
    /** Открыта ли сама вкладка карты (ставит GlowLocationPlugin.setScreen) */
    static volatile boolean screenMap = false;
    private static volatile LocationService instance;

    private enum Mode {
        /** Экран, не карта: 45 секунд, без точного GPS */
        SCREEN_OTHER,
        /** Карта только открылась: быстрый первый замер */
        SCREEN_MAP_START,
        /** Карта, стоим: 20 секунд и сдвиг 10 метров */
        SCREEN_MAP_STILL,
        /** Карта, едем: 3–4 секунды, точный GPS */
        SCREEN_MAP_MOVING,
        /** Фон, никто не смотрит: Wi-Fi/вышки раз в 4 минуты, сдвиг 100 метров */
        BG_IDLE,
        /** Фон, друг смотрит и человек едет: GPS раз в 8 секунд */
        BG_WATCH_MOVING,
        /** Фон, друг смотрит и человек стоит: GPS уже погашен, ждём пассивную точку или сдвиг > 75 м */
        BG_WATCH_STILL,
        /** Заряд < 20%: только Wi-Fi/вышки, раз в 5 минут */
        LOW
    }

    private FusedLocationProviderClient fused;
    private LocationManager lm;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private Mode mode;
    private boolean activeRequests;
    private boolean passiveStarted;

    private Location lastFix;
    private Location lastSent;
    private Location lastUiFix;
    private long lastSentAt;
    private long lastUiAt;
    private long lastFixAt;
    private float lastSpeed;
    private int batteryLevel = -1;
    private boolean charging;

    private boolean mapOpen;
    private long mapWarmupUntil;
    private long watchLeaseUntil;
    private boolean watchStill;
    private MotionSensor motionSensor;

    /** Когда в последний раз пришла подставная точка (Location.isMock); по ней сервер видит, что рядом есть спуфер */
    private static volatile long lastMockAt;

    private final LocationCallback callback = new LocationCallback() {
        @Override
        public void onLocationResult(@NonNull LocationResult result) {
            Location l = result.getLastLocation();
            if (l != null) onFix(l, true);
        }
    };

    /** Пассивные точки: 0% батареи, но приходят только когда GPS/Wi-Fi просят другие приложения */
    private final LocationListener passiveListener = new LocationListener() {
        @Override
        public void onLocationChanged(@NonNull Location location) {
            onPassiveFix(location);
        }

        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {
            // устаревший колбэк, нужен для minSdk 22
        }

        @Override
        public void onProviderEnabled(@NonNull String provider) {
        }

        @Override
        public void onProviderDisabled(@NonNull String provider) {
        }
    };

    private final BroadcastReceiver batteryReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            int before = batteryLevel;
            boolean wasCharging = charging;
            readBattery(intent);
            boolean fivePercent = before >= 0 && Math.abs(batteryLevel - before) >= 5;
            // Заряд поменялся на 5% или включили/выключили зарядку — сразу говорим серверу, не ждём точки
            if ((fivePercent || wasCharging != charging) && !appVisible) send(lastFix, true);
            applyMode(false);
        }
    };

    private final Runnable heartbeat = new Runnable() {
        @Override
        public void run() {
            // Стоим на месте: раз в 10 минут говорим серверу, что мы на связи (и сколько заряда)
            if (!appVisible && System.currentTimeMillis() - lastSentAt > 9 * 60_000) send(lastFix, true);
            main.postDelayed(this, 10 * 60_000);
        }
    };

    /** Жёсткий таймаут аренды: сервер не продлил — гасим GPS, даже если ответ потерялся */
    private final Runnable watchExpire = new Runnable() {
        @Override
        public void run() {
            long now = System.currentTimeMillis();
            if (now < watchLeaseUntil) {
                main.postDelayed(this, Math.max(1000, watchLeaseUntil - now + 250));
                return;
            }
            watchLeaseUntil = 0;
            watchStill = false;
            main.removeCallbacks(watchKeepalive);
            applyMode(false);
        }
    };

    /** Пока друг смотрит, не даём аренде истечь: редкий POST с зарядом, если точка давно не уходила */
    private final Runnable watchKeepalive = new Runnable() {
        @Override
        public void run() {
            long now = System.currentTimeMillis();
            if (watchLeaseUntil <= now) return;
            if (!appVisible && now - lastSentAt > 20_000) send(lastFix, true);
            main.postDelayed(this, WATCH_KEEPALIVE_MS);
        }
    };

    // ---------- запуск ----------

    static boolean enabled(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, MODE_PRIVATE);
        return p.getBoolean("enabled", false) && SecureStore.serviceToken(c) != null;
    }

    static void start(Context c) {
        Intent i = new Intent(c, LocationService.class);
        ContextCompat.startForegroundService(c, i);
    }

    /** «Тихий» push от сервера: точка и заряд. leaseSec > 0 — друг смотрит карту, держим GPS не дольше аренды */
    static void locate(Context c, int leaseSec) {
        if (!enabled(c)) return;
        LocationService s = instance;
        if (s != null) {
            final int lease = Math.max(0, leaseSec);
            s.main.post(() -> s.startWatch(lease));
            return;
        }
        try {
            Intent i = new Intent(c, LocationService.class)
                .setAction(ACTION_LOCATE)
                .putExtra(EXTRA_WATCH_LEASE_SEC, Math.max(0, leaseSec));
            ContextCompat.startForegroundService(c, i);
        } catch (Exception e) {
            // Android не дал запуститься из фона — отправим хотя бы заряд
            sendBatteryOnly(c);
        }
    }

    static void locate(Context c) {
        locate(c, 0);
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, LocationService.class));
    }

    static void setAppVisible(boolean visible) {
        appVisible = visible;
        LocationService s = instance;
        if (s != null) {
            s.main.post(() -> {
                if (visible) {
                    s.mapWarmupUntil = System.currentTimeMillis() + 10_000;
                    s.refreshBattery();
                }
                s.applyMode(false);
            });
        }
    }

    /** Открыта ли вкладка карты. Вкладки чатов/маркета/профиля переключают службу на экономные 45 секунд */
    static void setScreenMap(boolean map) {
        screenMap = map;
        LocationService s = instance;
        if (s != null) {
            s.main.post(() -> {
                boolean opened = map && !s.mapOpen;
                s.mapOpen = map;
                if (opened) {
                    s.mapWarmupUntil = System.currentTimeMillis() + 10_000;
                    s.lastUiAt = 0;
                }
                s.applyMode(false);
            });
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        fused = LocationServices.getFusedLocationProviderClient(this);
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        motionSensor = new MotionSensor(this);
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTE_ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTE_ID, notification());
            }
        } catch (Exception e) {
            // Нет разрешения на геопозицию или запуск из фона запрещён
            sendBatteryOnly(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!enabled(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        // Root/хуки/Frida проверяются в фоне, результат едет на сервер в X-Glow-Env
        SecurityGuard.refreshAsync(this);
        boolean first = instance == null;
        instance = this;
        mapOpen = screenMap;
        if (first) {
            Intent sticky = ContextCompat.registerReceiver(this, batteryReceiver, new IntentFilter(Intent.ACTION_BATTERY_CHANGED), ContextCompat.RECEIVER_NOT_EXPORTED);
            if (sticky != null) readBattery(sticky);
            refreshBattery();
            startPassive();
            main.postDelayed(heartbeat, 10 * 60_000);
        }
        applyMode(false);
        if (intent != null && ACTION_LOCATE.equals(intent.getAction())) {
            int lease = intent.getIntExtra(EXTRA_WATCH_LEASE_SEC, 0);
            startWatch(lease);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        instance = null;
        mode = null;
        watchLeaseUntil = 0;
        main.removeCallbacksAndMessages(null);
        stopActive();
        if (motionSensor != null) motionSensor.release();
        try {
            if (lm != null) lm.removeUpdates(passiveListener);
        } catch (Exception ignored) {
        }
        try {
            unregisterReceiver(batteryReceiver);
        } catch (Exception ignored) {
        }
        net.shutdown();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ---------- режимы ----------

    private boolean lowBattery() {
        return batteryLevel >= 0 && batteryLevel < 20 && !charging;
    }

    private Mode pickMode() {
        if (lowBattery()) return Mode.LOW;
        long now = System.currentTimeMillis();
        if (appVisible) {
            mapOpen = screenMap;
            if (!mapOpen) return Mode.SCREEN_OTHER;
            if (now < mapWarmupUntil) return Mode.SCREEN_MAP_START;
            if (lastSpeed >= 1.2f && now - lastFixAt < 45_000) return Mode.SCREEN_MAP_MOVING;
            return Mode.SCREEN_MAP_STILL;
        }
        if (watchLeaseUntil > now) return watchStill ? Mode.BG_WATCH_STILL : Mode.BG_WATCH_MOVING;
        return Mode.BG_IDLE;
    }

    private void applyMode(boolean force) {
        if (instance != this) return;
        Mode next = pickMode();
        if (!force && next == mode) return;
        mode = next;
        switch (next) {
            case SCREEN_MAP_START:
                // Быстрый первый точный замер после открытия карты
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 3000)
                    .setMinUpdateIntervalMillis(2000)
                    .build());
                break;
            case SCREEN_MAP_MOVING:
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 3500)
                    .setMinUpdateIntervalMillis(3000)
                    .build());
                break;
            case SCREEN_MAP_STILL:
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 20_000)
                    .setMinUpdateIntervalMillis(15_000)
                    .setMinUpdateDistanceMeters(10)
                    .setMaxUpdateDelayMillis(30_000)
                    .build());
                break;
            case SCREEN_OTHER:
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 45_000)
                    .setMinUpdateDistanceMeters(0)
                    .setMaxUpdateDelayMillis(60_000)
                    .build());
                break;
            case BG_WATCH_MOVING:
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 8000)
                    .setMinUpdateIntervalMillis(6000)
                    .build());
                break;
            case BG_WATCH_STILL:
                // Человек стоит: точный GPS погашен. Wi-Fi/вышки раз в 2 минуты — чтобы заметить сдвиг > 75 м
                // и снова включить GPS, если он пошёл/поехал. Это не GPS-провайдер.
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 120_000)
                    .setMinUpdateDistanceMeters(75)
                    .setMaxUpdateDelayMillis(180_000)
                    .build());
                break;
            case LOW:
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 300_000)
                    .setMinUpdateDistanceMeters(100)
                    .setMaxUpdateDelayMillis(360_000)
                    .build());
                break;
            default: // BG_IDLE
                requestActive(new LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 240_000)
                    .setMinUpdateDistanceMeters(100)
                    .setMaxUpdateDelayMillis(300_000)
                    .build());
        }
        updateMotion(next);
    }

    /**
     * Акселерометр включаем только там, где и так работает точный GPS (карта, друг смотрит): его расход на фоне
     * GPS незаметен. В экономных режимах остаётся один «беспроводной» датчик значимого движения.
     */
    private void updateMotion(Mode m) {
        if (motionSensor == null) return;
        // BG_WATCH_STILL сюда не входит: телефон в кармане и лежит, GPS погашен — хватает бесплатного датчика значимого движения
        boolean active = m == Mode.SCREEN_MAP_START || m == Mode.SCREEN_MAP_STILL || m == Mode.SCREEN_MAP_MOVING
            || m == Mode.BG_WATCH_MOVING;
        if (active) motionSensor.startSampling();
        else motionSensor.stopSampling();
    }

    /** Движение телефона по датчикам: TRUE/FALSE, null — датчика нет или данных ещё нет */
    static Boolean motionNow() {
        LocationService s = instance;
        return s == null || s.motionSensor == null ? null : s.motionSensor.hasPhysicalMotion();
    }

    /** Подставная ли точка; запоминаем момент, чтобы сообщить серверу */
    static boolean mockFix(Location l) {
        boolean mock = isMock(l);
        if (mock) lastMockAt = System.currentTimeMillis();
        return mock;
    }

    static boolean mockRecent() {
        return System.currentTimeMillis() - lastMockAt < 10 * 60_000L;
    }

    private void requestActive(LocationRequest req) {
        try {
            if (activeRequests) fused.removeLocationUpdates(callback);
            fused.requestLocationUpdates(req, callback, Looper.getMainLooper());
            activeRequests = true;
        } catch (SecurityException e) {
            stopSelf();
        }
    }

    private void stopActive() {
        if (!activeRequests) return;
        activeRequests = false;
        try {
            fused.removeLocationUpdates(callback);
        } catch (Exception ignored) {
        }
    }

    private void startPassive() {
        if (passiveStarted || lm == null) return;
        boolean fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!fine && !coarse) return;
        try {
            lm.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, PASSIVE_MIN_TIME_MS, PASSIVE_MIN_DISTANCE_M, passiveListener, Looper.getMainLooper());
            passiveStarted = true;
        } catch (Exception ignored) {
            // провайдер выключен в системе — активные режимы всё равно работают
        }
    }

    /** Подставная точка (приложение «фейковый GPS», режим разработчика) — не отправляем её друзьям */
    static boolean isMock(Location l) {
        if (l == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return l.isMock();
        return l.isFromMockProvider();
    }

    private void onPassiveFix(Location l) {
        if (l == null || mockFix(l)) return;
        // Пассивный провайдер может отдать точку из прошлого — старые координаты не нужны
        if (lastFix != null && l.getTime() + 2000 < lastFix.getTime()) return;
        onFix(l, false);
    }

    private void onFix(Location l, boolean active) {
        if (l == null || mockFix(l)) return;
        // Frida или хук-фреймворк в самом процессе: координаты не отдаём ни приложению, ни серверу
        if (SecurityGuard.blocksLocation()) return;
        refreshBattery();
        long now = System.currentTimeMillis();
        float moved = lastFix == null ? 0f : l.distanceTo(lastFix);
        float speed;
        if (l.hasSpeed()) speed = l.getSpeed();
        else if (lastFix != null && now - lastFixAt > 1500) speed = moved / ((now - lastFixAt) / 1000f);
        else speed = lastSpeed;

        // 75 метров по вышкам/Wi-Fi или реальная скорость — значит человек сдвинулся (это учтёт режим наблюдения)
        lastSpeed = speed;
        lastFix = l;
        lastFixAt = now;
        if (mapOpen && l.hasAccuracy() && l.getAccuracy() <= 50) mapWarmupUntil = 0;

        if (watchLeaseUntil > now) {
            // Друг смотрит: едем — держим GPS, стоим — одной свежей активной точки достаточно.
            // Пассивная точка может быть от чужого сетевого запроса, поэтому GPS ею не гасим.
            if (speed >= 1.2f || moved > 75f) watchStill = false;
            else if (active && l.hasSpeed() && speed < 1.0f && l.hasAccuracy() && l.getAccuracy() <= 50 && now - l.getTime() < 10_000) {
                watchStill = true;
            }
        }

        if (appVisible) {
            Sink s = sink;
            if (s != null && shouldForward(l)) s.onFix(l);
        } else {
            // Друг смотрит и человек едет — шлём каждую точку (раз в 8 секунд). На месте хватает
            // редких обновлений и пульса аренды; в остальных режимах — обычный троттлинг.
            send(l, watchLeaseUntil > now && !watchStill);
        }
        applyMode(false);
    }

    /** Не чаще разрешённого интервала отдаём точку в приложение; на карте на месте — ещё и фильтр 10 м */
    private boolean shouldForward(Location l) {
        long now = System.currentTimeMillis();
        long interval;
        float minDistance;
        if (mode == Mode.SCREEN_MAP_START) {
            interval = 1000;
            minDistance = 5f;
        } else if (mode == Mode.SCREEN_MAP_MOVING) {
            interval = 3000;
            minDistance = 0f;
        } else if (mode == Mode.SCREEN_MAP_STILL) {
            interval = 20_000;
            minDistance = 10f;
        } else {
            interval = 45_000;
            minDistance = 0f;
        }
        if (lastUiFix != null && now - lastUiAt < interval) {
            if (minDistance <= 0f || l.distanceTo(lastUiFix) < minDistance) return false;
        }
        lastUiAt = now;
        lastUiFix = l;
        return true;
    }

    private void startWatch(int leaseSec) {
        if (leaseSec > 0) setWatchLease(leaseSec, true);
        else oneShot();
    }

    /** Аренда от сервера: 60 секунд, продлевается ответом на каждый POST и пульсом раз в 30 секунд */
    private void setWatchLease(int leaseSec, boolean immediate) {
        long now = System.currentTimeMillis();
        long until = now + Math.max(1, leaseSec) * 1000L;
        if (until > watchLeaseUntil) watchLeaseUntil = until;
        main.removeCallbacks(watchExpire);
        main.postDelayed(watchExpire, Math.max(1000, watchLeaseUntil - now + 250));
        if (immediate) {
            watchStill = false;
            // Просыпаемся: сначала дешёвая последняя точка + свежий заряд, потом уже GPS
            sendLastKnown();
        }
        startWatchKeepalive();
        applyMode(false);
    }

    private void clearWatchLease() {
        watchLeaseUntil = 0;
        watchStill = false;
        main.removeCallbacks(watchExpire);
        main.removeCallbacks(watchKeepalive);
        applyMode(false);
    }

    private void startWatchKeepalive() {
        main.removeCallbacks(watchKeepalive);
        main.postDelayed(watchKeepalive, WATCH_KEEPALIVE_MS);
    }

    private void sendLastKnown() {
        refreshBattery();
        try {
            fused.getLastLocation()
                .addOnSuccessListener(l -> {
                    if (l != null && !mockFix(l) && !SecurityGuard.blocksLocation()) {
                        lastFix = l;
                        send(l, true);
                    } else {
                        send(null, true);
                    }
                })
                .addOnFailureListener(e -> send(lastFix, true));
        } catch (SecurityException e) {
            send(lastFix, true);
        }
    }

    /** Одна свежая точка по просьбе сервера (друг открыл карту) */
    private void oneShot() {
        sendLastKnown();
        CancellationTokenSource cts = new CancellationTokenSource();
        main.postDelayed(cts::cancel, 10_000);
        try {
            fused.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.getToken())
                .addOnSuccessListener(l -> {
                    if (l != null && !mockFix(l) && !SecurityGuard.blocksLocation()) {
                        lastFix = l;
                        lastFixAt = System.currentTimeMillis();
                        send(l, true);
                    }
                })
                .addOnFailureListener(e -> {
                    // последняя точка уже отправлена в sendLastKnown
                });
        } catch (SecurityException e) {
            // последняя точка уже отправлена в sendLastKnown
        }
    }

    // ---------- отправка ----------

    private void send(Location l, boolean force) {
        if (appVisible && sink != null) return; // приложение на экране шлёт само, по сокету
        long now = System.currentTimeMillis();
        refreshBattery();
        if (!force && l != null && lastSent != null) {
            boolean far = l.distanceTo(lastSent) > 15;
            if (!far && now - lastSentAt < 60_000) return;
        }
        lastSentAt = now;
        if (l != null) lastSent = l;
        final JSONObject body = payload(l, batteryLevel, charging);
        if (net.isShutdown()) return;
        net.execute(() -> {
            JSONObject res = post(this, body);
            if (res == null) return;
            boolean watched = res.optBoolean("watched", false);
            int lease = res.optInt("watchLeaseSec", 0);
            main.post(() -> {
                if (watched && lease > 0) setWatchLease(lease, false);
                else if (!watched) clearWatchLease();
            });
        });
    }

    private static JSONObject payload(Location l, int level, boolean charging) {
        JSONObject o = new JSONObject();
        try {
            if (l != null && !SecurityGuard.blocksLocation() && System.currentTimeMillis() - l.getTime() < 6 * 60 * 60_000) {
                o.put("lat", l.getLatitude());
                o.put("lng", l.getLongitude());
                o.put("accuracy", l.hasAccuracy() ? l.getAccuracy() : 50);
                o.put("speed", l.hasSpeed() ? l.getSpeed() : 0);
                o.put("heading", l.hasBearing() ? l.getBearing() : 0);
            }
            if (level >= 0) {
                o.put("battery", level);
                o.put("charging", charging);
            }
            // Датчики движения и признак подставной точки: сервер сверяет их со скоростью и отбрасывает «телепорты»
            Boolean motion = motionNow();
            if (motion != null) o.put("motion", motion.booleanValue());
            if (mockRecent()) o.put("mock", true);
        } catch (Exception ignored) {
        }
        return o;
    }

    private static void sendBatteryOnly(Context c) {
        int[] b = batteryNow(c);
        final JSONObject body = payload(null, b[0], b[1] == 1);
        final Context app = c.getApplicationContext();
        new Thread(() -> post(app, body)).start();
    }

    /** POST /api/location; null — не получилось. 401 — токен больше не действует, выключаемся */
    private static JSONObject post(Context c, JSONObject body) {
        SharedPreferences p = c.getSharedPreferences(PREFS, MODE_PRIVATE);
        String server = p.getString("server", null);
        String token = SecureStore.serviceToken(c);
        if (server == null || token == null) return null;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(server + "/api/location").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(10_000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + token);
            // Отпечаток подписи APK и признаки окружения: сервер понимает, наша ли это сборка
            String sig = SecurityGuard.signature(c);
            if (!sig.isEmpty()) {
                conn.setRequestProperty("X-Glow-Sig", sig);
                conn.setRequestProperty("X-Glow-Env", String.valueOf(SecurityGuard.env()));
            }
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(bytes);
            }
            int code = conn.getResponseCode();
            if (code == 401) {
                // Сессия закончилась — служба выключается; сам токен сотрёт приложение, когда тоже получит 401
                p.edit().putBoolean("enabled", false).apply();
                stop(c);
                return null;
            }
            if (code / 100 != 2) return null;
            try (InputStream in = conn.getInputStream()) {
                byte[] buf = new byte[2048];
                int n = in.read(buf);
                return new JSONObject(n > 0 ? new String(buf, 0, n, StandardCharsets.UTF_8) : "{}");
            }
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void readBattery(Intent b) {
        int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        int status = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        if (level >= 0 && scale > 0) batteryLevel = Math.round(level * 100f / scale);
        charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
        // BatteryManager — источник истины (на некоторых прошивках sticky-интент отстаёт)
        int[] now = batteryNow(this);
        if (now[0] >= 0) batteryLevel = now[0];
        charging = now[1] == 1;
    }

    private void refreshBattery() {
        int[] now = batteryNow(this);
        if (now[0] >= 0) batteryLevel = now[0];
        charging = now[1] == 1;
    }

    /**
     * Мгновенный заряд: BatteryManager.getIntProperty(BATTERY_PROPERTY_CAPACITY) + isCharging().
     * Возвращает {процент (-1, если неизвестно), 1/0 зарядка}.
     */
    static int[] batteryNow(Context c) {
        int level = -1;
        boolean charge = false;
        BatteryManager bm = (BatteryManager) c.getSystemService(Context.BATTERY_SERVICE);
        if (bm != null) {
            try {
                int cap = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
                if (cap >= 0 && cap <= 100) level = cap;
            } catch (Exception ignored) {
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    charge = bm.isCharging();
                } catch (Exception ignored) {
                }
            }
        }
        // Android 5: isCharging() нет — читаем sticky-интент
        if (level < 0 || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            try {
                Intent b = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (b != null) {
                    int l = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                    int status = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                    if (level < 0 && l >= 0 && scale > 0) level = Math.round(l * 100f / scale);
                    charge = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL;
                }
            } catch (Exception ignored) {
            }
        }
        return new int[] { level, charge ? 1 : 0 };
    }

    // ---------- уведомление ----------

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Геопозиция в фоне", NotificationManager.IMPORTANCE_MIN);
        ch.setDescription("Друзья видят тебя на карте, даже когда Glow закрыт");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private Notification notification() {
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = open == null ? null : PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_glow)
            .setColor(ContextCompat.getColor(this, R.color.glow_notification))
            .setContentTitle("Glow")
            .setContentText("друзья видят тебя на карте")
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(pi)
            .build();
    }
}
