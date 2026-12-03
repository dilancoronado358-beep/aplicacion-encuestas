/**
 * Determina si un punto [x=lng, y=lat] está dentro de un anillo de coordenadas
 */
function isPointInRing(point, ring) {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Determina si un punto está dentro de un Polígono GeoJSON (incluyendo verificación de agujeros)
 */
function isPointInPolygon(point, coordinates) {
  if (!coordinates || !coordinates.length) return false;
  if (!isPointInRing(point, coordinates[0])) return false;
  for (let i = 1; i < coordinates.length; i++) {
    if (isPointInRing(point, coordinates[i])) return false;
  }
  return true;
}

const extractZoneName = (props = {}, fallbackIdx = 1) => {
  return (
    props.zona ||
    props.sector ||
    props.nombre ||
    props.name ||
    props.codigo ||
    props.man ||
    props.id ||
    `Zona ${fallbackIdx}`
  );
};

/**
 * Carga la capa GeoJSON opcional guardada por el usuario (si existe).
 */
export function getStoredCustomGeoJSON() {
  try {
    const raw = localStorage.getItem('ensing_custom_geojson');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed?.features)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Busca automáticamente el polígono o zona correspondiente a coordenadas GPS [lat, lng]
 * únicamente si existe una capa GeoJSON personalizada cargada.
 */
export function findZoneByCoords(lat, lng, customGeoJSON = null) {
  const geojson = customGeoJSON || getStoredCustomGeoJSON();
  if (!lat || !lng || !geojson || !Array.isArray(geojson.features) || geojson.features.length === 0) {
    return null;
  }

  const latNum = parseFloat(lat);
  const lngNum = parseFloat(lng);
  if (isNaN(latNum) || isNaN(lngNum)) return null;

  const point = [lngNum, latNum];

  // 1. Inclusión exacta en polígono
  for (let idx = 0; idx < geojson.features.length; idx++) {
    const feature = geojson.features[idx];
    const geom = feature.geometry;
    if (!geom) continue;

    if (geom.type === 'Polygon' && isPointInPolygon(point, geom.coordinates)) {
      return {
        zona: String(extractZoneName(feature.properties, idx + 1)),
        properties: feature.properties || {},
        exactMatch: true,
      };
    }

    if (geom.type === 'MultiPolygon') {
      for (const polyCoords of geom.coordinates) {
        if (isPointInPolygon(point, polyCoords)) {
          return {
            zona: String(extractZoneName(feature.properties, idx + 1)),
            properties: feature.properties || {},
            exactMatch: true,
          };
        }
      }
    }
  }

  // 2. Proximidad inmediata (~130 metros)
  let closestFeature = null;
  let closestIdx = 0;
  let minDistanceSq = 0.0012 * 0.0012;

  for (let idx = 0; idx < geojson.features.length; idx++) {
    const feature = geojson.features[idx];
    const geom = feature.geometry;
    if (!geom) continue;

    const rings =
      geom.type === 'Polygon'
        ? geom.coordinates
        : geom.type === 'MultiPolygon'
        ? geom.coordinates.flat(1)
        : [];

    for (const ring of rings) {
      for (const pt of ring) {
        const dx = pt[0] - point[0];
        const dy = pt[1] - point[1];
        const distSq = dx * dx + dy * dy;
        if (distSq < minDistanceSq) {
          minDistanceSq = distSq;
          closestFeature = feature;
          closestIdx = idx;
        }
      }
    }
  }

  if (closestFeature) {
    return {
      zona: String(extractZoneName(closestFeature.properties, closestIdx + 1)),
      properties: closestFeature.properties || {},
      exactMatch: false,
    };
  }

  return null;
}
