package app.glow.mobile;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.TriggerEvent;
import android.hardware.TriggerEventListener;

/**
 * Лёгкий датчик «телефон реально двигается» для сверки с GPS (против подмены координат и для сна).
 *
 *  - Пока включён активный GPS (карта открыта или друг смотрит): акселерометр на ~5 Гц с аппаратной очередью
 *    (события копятся в чипе и приходят пачкой раз в 5 секунд, процессор не будится на каждое);
 *  - в экономных режимах акселерометр выключен, висит только SIGNIFICANT_MOTION — «беспроводной» датчик
 *    с нулевым расходом, он срабатывает один раз, когда человек пошёл или поехал, и взводится заново.
 *
 * hasPhysicalMotion(): TRUE — движение видно, FALSE — акселерометр уверенно говорит «лежит неподвижно»,
 * null — датчика нет или данных ещё нет (тогда сервер ничего не выводит из отсутствия движения).
 */
final class MotionSensor implements SensorEventListener {
    /** Линейное ускорение (без гравитации) выше этого, м/с², считаем встряской/ходьбой/ездой */
    private static final float MOVE_THRESHOLD = 0.25f;
    private static final long STILL_AFTER_MS = 8_000L;
    private static final long NEED_SAMPLES_MS = 6_000L;
    private static final long SIGNIFICANT_TTL_MS = 60_000L;
    private static final float ALPHA = 0.9f;

    private final SensorManager sm;
    private final Sensor accel;
    private final Sensor significant;
    private boolean sampling;
    private boolean armed;
    private float gx, gy, gz;
    private boolean gravityReady;

    private volatile long sampleStartedAt;
    private volatile long lastSampleAt;
    private volatile long lastMoveAt;
    private volatile long significantAt;

    private final TriggerEventListener trigger = new TriggerEventListener() {
        @Override
        public void onTrigger(TriggerEvent event) {
            significantAt = System.currentTimeMillis();
            armed = false;
            // Датчик одноразовый: взводим снова, если акселерометр не снят
            if (!sampling) armSignificant();
        }
    };

    MotionSensor(Context c) {
        sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE);
        accel = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        significant = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION);
    }

    /** Активный режим: считаем ускорение. Значок «движение» заработает через 6 секунд после включения */
    synchronized void startSampling() {
        if (sampling || accel == null) return;
        cancelSignificant();
        gravityReady = false;
        long now = System.currentTimeMillis();
        sampleStartedAt = now;
        lastSampleAt = 0;
        lastMoveAt = now;
        try {
            sampling = sm.registerListener(this, accel, SensorManager.SENSOR_DELAY_NORMAL, 5_000_000);
        } catch (Exception e) {
            sampling = false;
        }
    }

    /** Экономный режим: акселерометр выключаем, оставляем только бесплатный датчик значимого движения */
    synchronized void stopSampling() {
        if (sampling) {
            try {
                sm.unregisterListener(this);
            } catch (Exception ignored) {
            }
            sampling = false;
        }
        armSignificant();
    }

    synchronized void release() {
        if (sampling) {
            try {
                sm.unregisterListener(this);
            } catch (Exception ignored) {
            }
            sampling = false;
        }
        cancelSignificant();
    }

    private synchronized void armSignificant() {
        if (armed || significant == null || sm == null) return;
        try {
            armed = sm.requestTriggerSensor(trigger, significant);
        } catch (Exception e) {
            armed = false;
        }
    }

    private synchronized void cancelSignificant() {
        if (!armed || significant == null || sm == null) return;
        try {
            sm.cancelTriggerSensor(trigger, significant);
        } catch (Exception ignored) {
        }
        armed = false;
    }

    /** TRUE — есть движение, FALSE — лежит, null — не знаем */
    Boolean hasPhysicalMotion() {
        long now = System.currentTimeMillis();
        if (sampling && lastSampleAt > 0 && now - lastSampleAt < 12_000L && now - sampleStartedAt >= NEED_SAMPLES_MS) {
            return now - lastMoveAt < STILL_AFTER_MS;
        }
        if (now - significantAt < SIGNIFICANT_TTL_MS) return Boolean.TRUE;
        return null;
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        float x = e.values[0], y = e.values[1], z = e.values[2];
        if (!gravityReady) {
            gx = x;
            gy = y;
            gz = z;
            gravityReady = true;
        }
        // Гравитация — медленная составляющая; остаток и есть движение
        gx = ALPHA * gx + (1 - ALPHA) * x;
        gy = ALPHA * gy + (1 - ALPHA) * y;
        gz = ALPHA * gz + (1 - ALPHA) * z;
        float lx = x - gx, ly = y - gy, lz = z - gz;
        long now = System.currentTimeMillis();
        lastSampleAt = now;
        if (lx * lx + ly * ly + lz * lz > MOVE_THRESHOLD * MOVE_THRESHOLD) lastMoveAt = now;
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }
}
