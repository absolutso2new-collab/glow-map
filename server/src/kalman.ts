// Фильтр Калмана для координат (широта/долгота) и проверка «подставных» точек.
// Чистые функции без обращений к базе и сети: их можно гонять в тестах и на горячем пути (< 0,05 мс на точку).

const EARTH_M = 6371e3;
const RAD = Math.PI / 180;

export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const x = (b.lng - a.lng) * RAD * Math.cos(((a.lat + b.lat) / 2) * RAD);
  const y = (b.lat - a.lat) * RAD;
  return Math.sqrt(x * x + y * y) * EARTH_M;
}

/**
 * Одномерный по смыслу фильтр Калмана на плоскости (отдельно широта и долгота, одна дисперсия на обе оси).
 * Каждая точка тянет оценку тем сильнее, чем она точнее (accuracy, метры) и чем дольше мы её не слышали:
 * между точками неопределённость растёт на dt * Q², где Q — скорость в метрах в секунду.
 * Пока человек стоит, Q маленькое, и дрожание GPS в помещении гасится; едет — Q большое, и оценка не отстаёт.
 */
export class KalmanLatLong {
  private lat = 0;
  private lng = 0;
  /** Дисперсия оценки, м²; < 0 — оценки ещё нет */
  private variance = -1;
  private time = 0;

  constructor(
    /** Q: насколько быстро растёт неопределённость, м/с (минимум — медленная ходьба) */
    private readonly minQ = 1
  ) {}

  get ready() {
    return this.variance >= 0;
  }

  reset() {
    this.variance = -1;
  }

  /** Принять точку; возвращает сглаженную оценку и её погрешность в метрах */
  push(lat: number, lng: number, accuracy: number, timeMs: number, qMetresPerSecond = this.minQ) {
    const acc = Math.max(1, accuracy || 1);
    if (this.variance < 0) {
      this.lat = lat;
      this.lng = lng;
      this.variance = acc * acc;
      this.time = timeMs;
    } else {
      const dt = Math.max(0, timeMs - this.time) / 1000;
      if (dt > 0) {
        const q = Math.max(this.minQ, qMetresPerSecond);
        this.variance += dt * q * q;
        this.time = timeMs;
      }
      const k = this.variance / (this.variance + acc * acc);
      this.lat += k * (lat - this.lat);
      this.lng += k * (lng - this.lng);
      this.variance = (1 - k) * this.variance;
    }
    return { lat: this.lat, lng: this.lng, accuracy: Math.sqrt(this.variance) };
  }
}

/**
 * Серверное сглаживание траектории одного человека.
 * Клиент уже сгладил точку, поэтому здесь фильтр работает мягко и только против дрожания «на месте»:
 *  - реальное движение (скорость от GPS или сдвиг заметно больше погрешности) проходит без отставания;
 *  - стоим (скорость ~0, сдвиг меньше погрешности) — оценка почти не двигается.
 */
export class TrackFilter {
  private readonly kf = new KalmanLatLong(0.5);
  private last: { lat: number; lng: number; at: number } | null = null;

  reset() {
    this.kf.reset();
    this.last = null;
  }

  smooth(fix: { lat: number; lng: number; accuracy: number; speed: number }, at: number) {
    // Телепорт (прошлая оценка была ошибкой) или долгая тишина: начинаем заново, а не тащим оценку за собой
    if (this.last) {
      const jump = metersBetween(this.last, fix);
      const gap = (at - this.last.at) / 1000;
      const reach = Math.max(fix.accuracy, 20) * 3 + Math.max(fix.speed, 3) * Math.min(gap, 60);
      if (gap > 120 || jump > reach) this.kf.reset();
    }
    // Движение: либо GPS сам сказал про скорость, либо точка ушла от прошлой оценки заметно дальше своей погрешности.
    // Иначе это дрожание «на месте»: доверяем новой точке слабо, и метка не гуляет
    const dt = this.last ? Math.max(1, (at - this.last.at) / 1000) : 1;
    const disp = this.last ? metersBetween(this.last, fix) : 0;
    const moving = fix.speed >= 0.6 || disp > Math.max(fix.accuracy, 15) * 1.5;
    const q = moving ? Math.max(3, fix.speed, disp / dt) : 0.5;
    const out = this.kf.push(fix.lat, fix.lng, fix.accuracy, at, q);
    this.last = { lat: out.lat, lng: out.lng, at };
    return out;
  }
}

// ---------- anti-spoof ----------

/** Дальше 15 км/ч «не двигаясь» — подозрительно: так выглядит телепорт или подставной маршрут */
export const SPOOF_SPEED_MS = 15 / 3.6;
/** Сдвиг меньше этого — шум GPS, а не телепорт */
export const SPOOF_MIN_JUMP_M = 150;

export interface SpoofInput {
  /** Прошлая принятая точка (если есть) */
  prev: { lat: number; lng: number; at: number } | null;
  fix: { lat: number; lng: number; accuracy: number; speed: number };
  now: number;
  /** Android сообщил, что точка подставная (Location.isMock) */
  mock?: boolean;
  /** Датчики движения: false — телефон лежит неподвижно; undefined — датчика нет (веб, ПК, фон) */
  motion?: boolean;
  /** Приложение не прошло проверку подписи / обнаружен хук-фреймворк */
  tampered?: boolean;
}

/**
 * Причина, по которой точку нельзя верить, либо null.
 *  - mock: система сама сказала, что точка подставная;
 *  - tampered: сборка пересобрана или под хуком, координаты от неё не принимаем;
 *  - телепорт: быстрее 15 км/ч, сдвиг в сотни метров и при этом акселерометр молчит, а погрешность
 *    «идеальная» (<= 1 м) — у настоящего GPS погрешность в метрах, у спуфера обычно 0 или 1.
 *    Поезд с ровным ходом тоже не трясёт акселерометр, но у него погрешность 3 м и больше, так что его это не задевает.
 */
export function spoofReason(i: SpoofInput): 'mock' | 'tampered' | 'teleport' | null {
  if (i.mock === true) return 'mock';
  if (i.tampered === true) return 'tampered';
  if (!i.prev || i.motion !== false) return null;
  const dt = Math.max(1, (i.now - i.prev.at) / 1000);
  const jump = metersBetween(i.prev, i.fix);
  if (jump >= SPOOF_MIN_JUMP_M && jump / dt > SPOOF_SPEED_MS && i.fix.accuracy <= 1) return 'teleport';
  return null;
}
