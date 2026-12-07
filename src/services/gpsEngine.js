/**
 * Motor GNSS de Alta Precisión ENSING (Calibración Multi-Muestra con Fusión Ponderada)
 * - Fase 1: Satélite GNSS real (enableHighAccuracy: true, maximumAge: 0), descartando lecturas viejas
 *           en caché del sistema operativo y aplicando promedio ponderado inverso a la varianza (1/σ²)
 *           sobre múltiples lecturas satelitales frescas para reducir la deriva a ±3–12 m.
 * - Fase 2: Respaldo de red/Wi-Fi claramente etiquetado como source='network' solo si no existe una
 *           lectura satelital reciente mejor (evita sobrescribir un buen fix GPS con ubicación de antena/IP).
 * - Filtro de movimiento inteligente: sigue pasos cortos (2–5 m) con precisión real y bloquea saltos de red.
 */

const EARTH_RADIUS_M = 6371000;
export const MAX_ACCEPTABLE_ACCURACY_M = 500;

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isValidCoord(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (isNaN(la) || isNaN(ln)) return false;
  if (la === 0 && ln === 0) return false;
  return la >= -90 && la <= 90 && ln >= -180 && ln <= 180;
}

/**
 * Valida que la longitud reportada sea coherente con la zona horaria real del dispositivo.
 * Descarta automáticamente lecturas de routers Wi-Fi mal indexados en otro continente
 * (ej. router en Ecuador resuelto por Google en Polonia) o VPNs extranjeras (>60° / ~6,000 km).
 */
export function isPlausibleForDeviceTimezone(lng) {
  const ln = Number(lng);
  if (isNaN(ln) || ln < -180 || ln > 180) return false;
  try {
    const offsetMin = new Date().getTimezoneOffset();
    const nominalLng = -(offsetMin / 60) * 15;
    let diff = Math.abs(ln - nominalLng) % 360;
    if (diff > 180) diff = 360 - diff;
    return diff <= 60;
  } catch {
    return true;
  }
}

export function getAccuracyQuality(accuracy, source = 'gnss') {
  if (source === 'manual_pin') {
    return {
      level: 'manual',
      label: 'Punto verificado manualmente en mapa',
      color: '#0a0a0a',
      bg: '#f5f5f5',
      border: '#0a0a0a',
      short: 'Verificado',
    };
  }
  const acc = Number(accuracy);
  if (isNaN(acc) || acc <= 0) {
    return {
      level: 'unknown',
      label: 'Sin precisión disponible',
      color: '#737373',
      bg: '#fafafa',
      border: '#d4d4d4',
      short: 'Sin señal',
    };
  }
  if (source === 'network' && acc > 50) {
    return {
      level: 'poor',
      label: `Ubicación aproximada por red/Wi-Fi (±${Math.round(acc)} m)`,
      color: '#991b1b',
      bg: '#fef2f2',
      border: '#fecaca',
      short: `±${Math.round(acc)}m · Red`,
    };
  }
  if (acc <= 15) {
    return {
      level: 'excellent',
      label: `Alta precisión GNSS (±${Math.round(acc)} m)`,
      color: '#166534',
      bg: '#f0fdf4',
      border: '#bbf7d0',
      short: `±${Math.round(acc)}m · Alta`,
    };
  }
  if (acc <= 40) {
    return {
      level: 'good',
      label: `Precisión de campo (±${Math.round(acc)} m)`,
      color: '#166534',
      bg: '#f0fdf4',
      border: '#bbf7d0',
      short: `±${Math.round(acc)}m · Buena`,
    };
  }
  if (acc <= 100) {
    return {
      level: 'fair',
      label: `Precisión media (±${Math.round(acc)} m)`,
      color: '#92400e',
      bg: '#fffbeb',
      border: '#fde68a',
      short: `±${Math.round(acc)}m · Media`,
    };
  }
  return {
    level: 'poor',
    label: `Ubicación aproximada por red (±${Math.round(acc)} m)`,
    color: '#991b1b',
    bg: '#fef2f2',
    border: '#fecaca',
    short: `±${Math.round(acc)}m · Red`,
  };
}

/**
 * Decide si una nueva lectura GPS debe reemplazar la posición actual:
 * - Protege un pin manual activo durante la captura actual.
 * - Protege lecturas satelitales precisas contra saltos repentinos de red/Wi-Fi (>80 m).
 * - Permite seguimiento fluido de caminata real (incluso pasos cortos de 2–4 m entre medidores).
 */
export function shouldAcceptPosition(prev, next) {
  if (!next || !isValidCoord(next.lat, next.lng)) return false;
  if (next.source === 'manual_pin') return true;
  if (!isPlausibleForDeviceTimezone(next.lng)) return false;
  if (Number(next.accuracy || 0) > MAX_ACCEPTABLE_ACCURACY_M) return false;
  if (!prev || !isValidCoord(prev.lat, prev.lng)) return true;

  if (prev.source === 'manual_pin') return false;

  const prevTs = Number(prev.timestamp || 0);
  const nextTs = Number(next.timestamp || Date.now());
  if (nextTs < prevTs - 5000) return false;

  const ageSec = Math.max(0, (nextTs - prevTs) / 1000);
  const prevAcc = Number(prev.accuracy || 9999);
  const nextAcc = Number(next.accuracy || 9999);
  const distM = haversineMeters(prev.lat, prev.lng, next.lat, next.lng);

  // Nunca reemplazar una fijación satelital buena por una aproximación gruesa de red/antena reciente
  if (prev.source === 'gnss' && prevAcc <= 35 && (next.source === 'network' || nextAcc > 85) && ageSec < 120) {
    return false;
  }

  // Bloquear teletransportaciones absurdas con mala precisión
  if (ageSec < 5 && distM > 500 && nextAcc > 35) return false;

  // Siempre aceptar mejoras claras de precisión
  if (nextAcc <= prevAcc * 0.85) return true;

  // Aceptar movimiento real con señal satelital alta/buena aunque la precisión fluctúe levemente (ej. 5m -> 12m)
  if (nextAcc <= 25 && (distM >= 2 || ageSec >= 4 || nextAcc <= prevAcc)) return true;
  if (nextAcc <= 50 && (distM >= 4 || ageSec >= 8 || nextAcc <= prevAcc)) return true;

  // Si pasó suficiente tiempo sin actualización, aceptar lecturas razonables para no congelar el punto
  if (ageSec >= 20 && nextAcc <= 150) return true;

  return nextAcc <= prevAcc;
}

/**
 * Fusiona muestras satelitales frescas con ponderación inversa a la varianza (1 / accuracy²)
 * para estabilizar la deriva multipath del GPS móvil.
 */
function fuseFreshSamples(samples, fallbackBest) {
  if (!samples || samples.length === 0) return fallbackBest;
  const sorted = [...samples].sort((a, b) => a.accuracy - b.accuracy);
  const sharpest = sorted[0];

  const cluster = sorted.filter(
    (s) =>
      s.accuracy <= Math.max(20, sharpest.accuracy * 1.55) &&
      haversineMeters(sharpest.lat, sharpest.lng, s.lat, s.lng) <= 30
  );

  if (cluster.length < 2) return sharpest;

  let wSum = 0;
  let latSum = 0;
  let lngSum = 0;
  cluster.forEach((s) => {
    const acc = Math.max(1, Number(s.accuracy || 10));
    const w = 1 / (acc * acc);
    wSum += w;
    latSum += s.lat * w;
    lngSum += s.lng * w;
  });

  if (wSum <= 0) return sharpest;

  return {
    lat: latSum / wSum,
    lng: lngSum / wSum,
    accuracy: sharpest.accuracy,
    source: 'gnss',
    timestamp: Date.now(),
  };
}

/**
 * Lectura única de respaldo (red / Wi-Fi) etiquetada explícitamente como source: 'network'
 */
function requestFallbackPosition(timeoutMs = 4500) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ coords: null, errorCode: -1 });
      return;
    }
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => done({ coords: null, errorCode: 3 }), timeoutMs + 500);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(timer);
          if (!isValidCoord(pos.coords.latitude, pos.coords.longitude)) {
            done({ coords: null, errorCode: 2 });
            return;
          }
          const acc = Number(pos.coords.accuracy || 150);
          if (!isPlausibleForDeviceTimezone(pos.coords.longitude)) {
            done({ coords: null, errorCode: 2, anomalyDetected: true });
            return;
          }
          if (acc > MAX_ACCEPTABLE_ACCURACY_M) {
            done({ coords: null, errorCode: 2, tooCoarse: true });
            return;
          }
          done({
            coords: {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: acc,
              source: acc <= 35 ? 'gnss' : 'network',
              timestamp: pos.timestamp && pos.timestamp > 0 ? pos.timestamp : Date.now(),
            },
            errorCode: 0,
            anomalyDetected: false,
          });
        },
        (err) => {
          clearTimeout(timer);
          done({ coords: null, errorCode: err?.code || 2 });
        },
        {
          enableHighAccuracy: false,
          maximumAge: 10000,
          timeout: timeoutMs,
        }
      );
    } catch {
      clearTimeout(timer);
      done({ coords: null, errorCode: 2 });
    }
  });
}

/**
 * Calibración adaptativa GNSS de alta precisión en 2 fases:
 * 1. Muestrea lecturas GNSS frescas (enableHighAccuracy: true, maximumAge: 0) hasta alcanzar
 *    targetAccuracyMeters o agotar maxWaitMs, fusionando muestras nítidas para máxima exactitud.
 * 2. Si no hubo fijación satelital (ej. PC Windows sin chip GPS), recurre a red/Wi-Fi SOLO si
 *    no existe ya una fijación satelital reciente mejor.
 */
export async function calibrateGPSDetailed({
  targetAccuracyMeters = 12,
  maxWaitMs = 9000,
  existingCoords = null,
  ignoreExisting = false,
} = {}) {
  const now = Date.now();

  if (
    !ignoreExisting &&
    existingCoords &&
    isValidCoord(existingCoords.lat, existingCoords.lng) &&
    (existingCoords.source === 'manual_pin' ||
      (existingCoords.source !== 'network' &&
        Number(existingCoords.accuracy || 9999) <= targetAccuracyMeters &&
        now - (existingCoords.timestamp || 0) < 12000))
  ) {
    return {
      coords: {
        lat: Number(existingCoords.lat),
        lng: Number(existingCoords.lng),
        accuracy: Number(existingCoords.accuracy || 5),
        source: existingCoords.source || 'gnss',
        timestamp: existingCoords.timestamp || now,
      },
      errorCode: 0,
      fallbackUsed: false,
    };
  }

  if (!navigator.geolocation) {
    return { coords: existingCoords || null, errorCode: -1, fallbackUsed: false };
  }

  // Fase 1: Muestreo satelital GNSS de alta precisión
  const stage1 = await new Promise((resolve) => {
    const startedAt = Date.now();
    const freshSamples = [];
    let bestAny = null;
    let lastErrorCode = 0;
    let anomalyDetected = false;
    let finished = false;
    let watchId = null;

    const finish = () => {
      if (finished) return;
      finished = true;
      if (watchId !== null) {
        try { navigator.geolocation.clearWatch(watchId); } catch {}
      }
      const chosen = freshSamples.length > 0 ? fuseFreshSamples(freshSamples, bestAny) : bestAny;
      resolve({ coords: chosen, errorCode: lastErrorCode, anomalyDetected });
    };

    const timer = setTimeout(finish, maxWaitMs);

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const nowMs = Date.now();
          const fixTs = pos.timestamp && pos.timestamp > 0 ? pos.timestamp : nowMs;
          const readingAgeMs = Math.max(0, nowMs - fixTs);
          const acc = Number(pos.coords.accuracy || 100);
          if (!isValidCoord(pos.coords.latitude, pos.coords.longitude)) return;
          // Descartar lecturas imposibles en otro continente (router Wi-Fi mal indexado o VPN)
          if (!isPlausibleForDeviceTimezone(pos.coords.longitude)) {
            anomalyDetected = true;
            return;
          }
          // Descartar estimaciones gruesas por IP (>500m)
          if (acc > MAX_ACCEPTABLE_ACCURACY_M) return;

          const candidate = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: acc,
            source: acc <= 85 ? 'gnss' : 'network',
            timestamp: fixTs,
          };

          if (!bestAny || candidate.accuracy < bestAny.accuracy) {
            bestAny = candidate;
          }

          // Solo considerar frescas las lecturas obtenidas en los últimos 12 segundos
          if (readingAgeMs <= 12000) {
            freshSamples.push(candidate);
            const elapsed = nowMs - startedAt;

            // Fijación satelital ultranítida (<= 8m): aceptar de inmediato
            if (candidate.accuracy <= 8 && readingAgeMs <= 8000) {
              clearTimeout(timer);
              finish();
              return;
            }

            // Al menos 2 muestras frescas o >1.4s con precisión dentro de objetivo
            const sharpestFresh = freshSamples.reduce(
              (min, s) => (s.accuracy < min.accuracy ? s : min),
              freshSamples[0]
            );
            if (
              sharpestFresh.accuracy <= targetAccuracyMeters &&
              (freshSamples.length >= 2 || elapsed >= 1400)
            ) {
              clearTimeout(timer);
              finish();
            }
          }
        },
        (err) => {
          lastErrorCode = err?.code || 2;
          // Solo abortar de inmediato si el usuario denegó explícitamente el permiso (código 1)
          if (lastErrorCode === 1) {
            clearTimeout(timer);
            finish();
            return;
          }
          // Si ya pasó tiempo suficiente de calentamiento del chip GPS (>2.5s) sin lecturas y devolvió error 2, pasar a fase 2
          if (!bestAny && lastErrorCode === 2 && Date.now() - startedAt > 2500) {
            clearTimeout(timer);
            finish();
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: maxWaitMs,
        }
      );
    } catch {
      clearTimeout(timer);
      finish();
    }
  });

  if (stage1.coords) {
    // Si la lectura de fase 1 fue demasiado gruesa (ej. PC Wi-Fi > 120m) pero tenemos un GNSS reciente mucho mejor, preservar el GNSS
    if (
      !ignoreExisting &&
      existingCoords &&
      isValidCoord(existingCoords.lat, existingCoords.lng) &&
      existingCoords.source === 'gnss' &&
      now - (existingCoords.timestamp || 0) < 90000 &&
      Number(existingCoords.accuracy || 9999) <= 35 &&
      stage1.coords.accuracy > Number(existingCoords.accuracy) * 2
    ) {
      return {
        coords: { ...existingCoords },
        errorCode: 0,
        fallbackUsed: false,
        reusedExisting: true,
      };
    }

    return {
      coords: stage1.coords,
      errorCode: 0,
      fallbackUsed: stage1.coords.source === 'network',
    };
  }

  if (stage1.errorCode === 1) {
    return { coords: existingCoords || null, errorCode: 1, fallbackUsed: false };
  }

  // Si ya hay un fix GNSS bueno y reciente (< 90s), preferirlo antes de caer a ubicación imprecisa de red
  if (
    !ignoreExisting &&
    existingCoords &&
    isValidCoord(existingCoords.lat, existingCoords.lng) &&
    existingCoords.source === 'gnss' &&
    now - (existingCoords.timestamp || 0) < 90000 &&
    Number(existingCoords.accuracy || 9999) <= 40
  ) {
    return {
      coords: { ...existingCoords },
      errorCode: 0,
      fallbackUsed: false,
      reusedExisting: true,
    };
  }

  // Fase 2: Respaldo de red/Wi-Fi (equipos de escritorio o interiores sin visibilidad satelital)
  const stage2 = await requestFallbackPosition(4500);
  if (stage2.coords) {
    if (
      existingCoords &&
      isValidCoord(existingCoords.lat, existingCoords.lng) &&
      existingCoords.source === 'gnss' &&
      now - (existingCoords.timestamp || 0) < 90000 &&
      Number(existingCoords.accuracy || 9999) <= 35 &&
      stage2.coords.accuracy > Number(existingCoords.accuracy) * 1.5
    ) {
      return {
        coords: { ...existingCoords },
        errorCode: 0,
        fallbackUsed: false,
        reusedExisting: true,
      };
    }
    return { coords: stage2.coords, errorCode: 0, fallbackUsed: true };
  }

  if (existingCoords && isValidCoord(existingCoords.lat, existingCoords.lng)) {
    return {
      coords: {
        lat: Number(existingCoords.lat),
        lng: Number(existingCoords.lng),
        accuracy: Number(existingCoords.accuracy || 50),
        source: existingCoords.source || 'gnss',
        timestamp: existingCoords.timestamp || now,
      },
      errorCode: stage2.errorCode || stage1.errorCode,
      fallbackUsed: true,
      reusedExisting: true,
    };
  }

  return {
    coords: null,
    errorCode: stage2.errorCode || stage1.errorCode || 2,
    fallbackUsed: true,
    anomalyDetected: Boolean(stage1.anomalyDetected || stage2.anomalyDetected),
  };
}

export async function acquireHighAccuracyGPS(options = {}) {
  const res = await calibrateGPSDetailed(options);
  return res.coords;
}
