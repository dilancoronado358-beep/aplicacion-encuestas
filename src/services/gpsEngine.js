/**
 * Motor GNSS de Alta Precisión ENSING (Con Calibración Adaptativa de 2 Fases)
 * - Fase 1: Satélite GNSS real (enableHighAccuracy: true, maximumAge: 0)
 * - Fase 2: Respaldo automático a geolocalización estándar de red/Wi-Fi si el equipo
 *           está en interiores o no posee chip satelital físico (evita fallos silenciosos en PC/Windows)
 * - Filtro anti-saltos / anti-teletransportación para no degradar lecturas satelitales buenas
 */

const EARTH_RADIUS_M = 6371000;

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
  if (acc <= 18) {
    return {
      level: 'excellent',
      label: `Alta precisión GNSS (±${Math.round(acc)} m)`,
      color: '#166534',
      bg: '#f0fdf4',
      border: '#bbf7d0',
      short: `±${Math.round(acc)}m · Alta`,
    };
  }
  if (acc <= 45) {
    return {
      level: 'good',
      label: `Precisión de campo (±${Math.round(acc)} m)`,
      color: '#166534',
      bg: '#f0fdf4',
      border: '#bbf7d0',
      short: `±${Math.round(acc)}m · Buena`,
    };
  }
  if (acc <= 120) {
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

export function shouldAcceptPosition(prev, next) {
  if (!next || !isValidCoord(next.lat, next.lng)) return false;
  if (!prev || !isValidCoord(prev.lat, prev.lng)) return true;

  const ageSec = (next.timestamp - (prev.timestamp || 0)) / 1000;
  if (prev.source === 'manual_pin' && ageSec < 180 && next.source !== 'manual_pin') {
    return false;
  }
  if (next.source === 'manual_pin') return true;

  const prevAcc = Number(prev.accuracy || 9999);
  const nextAcc = Number(next.accuracy || 9999);
  const distM = haversineMeters(prev.lat, prev.lng, next.lat, next.lng);

  if (nextAcc <= prevAcc * 0.85) return true;
  if (ageSec < 90 && nextAcc > 45 && nextAcc > prevAcc * 2) return false;
  if (ageSec < 15 && distM > 400 && nextAcc > 50) return false;
  if (ageSec >= 45 && nextAcc <= 150) return true;
  if (nextAcc <= 65 && distM >= Math.max(4, nextAcc * 0.35)) return true;

  return nextAcc <= prevAcc;
}

/**
 * Lectura única de respaldo (red / Wi-Fi / caché reciente del navegador)
 */
function requestFallbackPosition(timeoutMs = 5500) {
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
          done({
            coords: {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy || 150,
              source: 'gnss',
              timestamp: Date.now(),
            },
            errorCode: 0,
          });
        },
        (err) => {
          clearTimeout(timer);
          done({ coords: null, errorCode: err?.code || 2 });
        },
        {
          enableHighAccuracy: false,
          maximumAge: 20000,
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
 * Calibración adaptativa de 2 fases:
 * 1. Intenta fijación satelital de alta precisión (enableHighAccuracy: true, maximumAge: 0)
 * 2. Si falla por POSITION_UNAVAILABLE/TIMEOUT o sin lecturas en 3.5s, recurre automáticamente
 *    a geolocalización estándar de red/Wi-Fi para evitar errores en equipos de escritorio o interiores.
 *
 * Devuelve { coords, errorCode, fallbackUsed } (y además mantiene compatibilidad con acquireHighAccuracyGPS).
 */
export async function calibrateGPSDetailed({
  targetAccuracyMeters = 18,
  maxWaitMs = 5500,
  existingCoords = null,
  ignoreExisting = false,
} = {}) {
  const now = Date.now();

  if (
    !ignoreExisting &&
    existingCoords &&
    isValidCoord(existingCoords.lat, existingCoords.lng) &&
    (existingCoords.source === 'manual_pin' ||
      (Number(existingCoords.accuracy || 9999) <= targetAccuracyMeters &&
        now - (existingCoords.timestamp || 0) < 20000))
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

  // Fase 1: Alta precisión satelital (GNSS)
  const stage1 = await new Promise((resolve) => {
    let best = null;
    let lastErrorCode = 0;
    let finished = false;
    let watchId = null;

    const finish = () => {
      if (finished) return;
      finished = true;
      if (watchId !== null) {
        try { navigator.geolocation.clearWatch(watchId); } catch {}
      }
      resolve({ coords: best, errorCode: lastErrorCode });
    };

    const timer = setTimeout(finish, maxWaitMs);

    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const candidate = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy || 100,
            source: 'gnss',
            timestamp: Date.now(),
          };
          if (!isValidCoord(candidate.lat, candidate.lng)) return;

          if (!best || candidate.accuracy < best.accuracy) {
            best = candidate;
          }
          if (best.accuracy <= targetAccuracyMeters) {
            clearTimeout(timer);
            finish();
          }
        },
        (err) => {
          lastErrorCode = err?.code || 2;
          // Si fue denegado (1) o no disponible inmediatamente (2) y no hay fix, cerrar fase 1 rápido para pasar a fase 2
          if (!best && (lastErrorCode === 1 || lastErrorCode === 2)) {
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
    return { coords: stage1.coords, errorCode: 0, fallbackUsed: false };
  }

  // Si el permiso fue explícitamente denegado por el usuario, no insistir
  if (stage1.errorCode === 1) {
    return { coords: existingCoords || null, errorCode: 1, fallbackUsed: false };
  }

  // Fase 2: Respaldo automático de red/Wi-Fi (para PC Windows, laptops o interiores sin señal satelital directa)
  const stage2 = await requestFallbackPosition(5000);
  if (stage2.coords) {
    return { coords: stage2.coords, errorCode: 0, fallbackUsed: true };
  }

  // Si ya teníamos una coordenada válida previa en memoria, devolverla en lugar de fallar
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

  return { coords: null, errorCode: stage2.errorCode || stage1.errorCode || 2, fallbackUsed: true };
}

export async function acquireHighAccuracyGPS(options = {}) {
  const res = await calibrateGPSDetailed(options);
  return res.coords;
}
