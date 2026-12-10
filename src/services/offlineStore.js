/**
 * Almacenamiento local persistente (IndexedDB + respaldo en localStorage)
 * Diseñado para guardar registros de campo y fotografías en zonas sin señal
 * sin límite estricto de 5 MB y sobreviviendo cierres de navegador o reinicios.
 */

const DB_NAME = 'ensing_offline_db';
const DB_VERSION = 2;
const STORE_PENDING = 'pending_surveys';
const STORE_ADMIN_CACHE = 'admin_surveys_cache';
const LOCAL_PENDING_FALLBACK_KEY = 'ensing_pending_surveys_fallback';
const LOCAL_RECENT_CACHE_KEY = 'ensing_recent_surveys_cache';

const openDB = () =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_PENDING)) {
        const store = db.createObjectStore(STORE_PENDING, { keyPath: 'client_id' });
        store.createIndex('ts', 'ts', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ADMIN_CACHE)) {
        db.createObjectStore(STORE_ADMIN_CACHE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
  });

const readFallbackPending = () => {
  try {
    const raw = localStorage.getItem(LOCAL_PENDING_FALLBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeFallbackPending = (list) => {
  try {
    localStorage.setItem(LOCAL_PENDING_FALLBACK_KEY, JSON.stringify(list));
  } catch {}
};

export const generateClientId = () =>
  `cli_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * Guarda o actualiza un registro pendiente en IndexedDB (incluye respuestas y fotos).
 */
export const savePendingSurvey = async (record) => {
  if (!record) return null;
  const item = {
    ...record,
    client_id: record.client_id || record.id || generateClientId(),
    uploaded: false,
    _isUploading: false,
  };

  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, 'readwrite');
      tx.objectStore(STORE_PENDING).put(item);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return item;
  } catch {
    const cur = readFallbackPending().filter((x) => x.client_id !== item.client_id);
    cur.push(item);
    writeFallbackPending(cur);
    return item;
  }
};

/**
 * Lee todos los registros pendientes guardados en el dispositivo (ordenados del más antiguo al más reciente).
 */
export const getAllPendingSurveys = async () => {
  try {
    const db = await openDB();
    const list = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, 'readonly');
      const req = tx.objectStore(STORE_PENDING).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    // Fusionar si existía algún respaldo previo en localStorage
    const fallback = readFallbackPending();
    if (fallback.length > 0) {
      const map = new Map();
      [...list, ...fallback].forEach((r) => {
        if (r?.client_id) map.set(r.client_id, r);
      });
      return Array.from(map.values()).sort(
        (a, b) => new Date(a.ts || 0).getTime() - new Date(b.ts || 0).getTime()
      );
    }

    return list.sort((a, b) => new Date(a.ts || 0).getTime() - new Date(b.ts || 0).getTime());
  } catch {
    return readFallbackPending().sort(
      (a, b) => new Date(a.ts || 0).getTime() - new Date(b.ts || 0).getTime()
    );
  }
};

/**
 * Elimina un registro de la cola pendiente una vez confirmada su subida a Supabase.
 */
export const removePendingSurvey = async (clientId) => {
  if (!clientId) return;
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, 'readwrite');
      tx.objectStore(STORE_PENDING).delete(clientId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}

  const fallback = readFallbackPending();
  if (fallback.some((x) => x.client_id === clientId)) {
    writeFallbackPending(fallback.filter((x) => x.client_id !== clientId));
  }
};

/**
 * Caché liviana de los últimos registros ya sincronizados (sin fotos base64 pesadas)
 * para que las métricas del día ("Hoy / Total") funcionen incluso sin conexión.
 */
export const saveOfflineRecentCache = (records = []) => {
  try {
    const lightweight = (records || []).slice(0, 120).map((r) => ({
      id: r.id,
      client_id: r.client_id || null,
      ts: r.ts || r.created_at,
      referencia: r.referencia || r.nombre || '',
      zona: r.zona || '',
      status: r.status || r.resultado_voto || 'seguimiento',
      encuestador: r.encuestador || '',
      lat: r.lat ?? null,
      lng: r.lng ?? null,
      hasCoords: Boolean(r.hasCoords),
      uploaded: true,
    }));
    localStorage.setItem(LOCAL_RECENT_CACHE_KEY, JSON.stringify(lightweight));
  } catch {}
};

export const getOfflineRecentCache = () => {
  try {
    const raw = localStorage.getItem(LOCAL_RECENT_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const clearOfflineRecentCache = () => {
  try {
    localStorage.removeItem(LOCAL_RECENT_CACHE_KEY);
  } catch {}
};

/**
 * Caché persistente del panel administrador en IndexedDB para evitar re-descargar
 * toda la tabla desde Supabase al recargar la página (ahorra >98% de Egress).
 */
export const saveAdminSurveysCache = async (records = []) => {
  if (!Array.isArray(records)) return;
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ADMIN_CACHE, 'readwrite');
      tx.objectStore(STORE_ADMIN_CACHE).put({
        id: 'latest_snapshot',
        savedAt: Date.now(),
        records,
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
};

export const getAdminSurveysCache = async () => {
  try {
    const db = await openDB();
    const res = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ADMIN_CACHE, 'readonly');
      const req = tx.objectStore(STORE_ADMIN_CACHE).get('latest_snapshot');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (res && Array.isArray(res.records)) {
      return res;
    }
    return null;
  } catch {
    return null;
  }
};

export const clearAdminSurveysCache = async () => {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_ADMIN_CACHE, 'readwrite');
      tx.objectStore(STORE_ADMIN_CACHE).delete('latest_snapshot');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
};
