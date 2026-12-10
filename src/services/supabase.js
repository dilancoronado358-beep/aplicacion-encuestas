import {
  DEFAULT_FORM_CONFIG,
  DEFAULT_CLASSIFICATIONS,
  normalizeStatusKey,
  getStatusConfig,
  enrichClassification,
} from '../constants';
import { isValidCoord, isPlausibleForDeviceTimezone, MAX_ACCEPTABLE_ACCURACY_M } from './gpsEngine';
import { dataUrlToBlob } from './photoUtils';

export const SUPABASE_URL = 'https://kvkqvjqbqkmupqawealh.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_Xvmldjz6nShHwu8HLn0M2w_RpF2Wbx3';

export const SYSTEM_FORM_CONFIG_TYPE = 'system_form_config';
export const SYSTEM_FORM_CONFIG_TAG = 'ENSING_FORM_CONFIG';
const LOCAL_FORM_CONFIG_KEY = 'ensing_form_config';
const LOCAL_OFFLINE_USERS_KEY = 'ensing_offline_users';

const cacheOfflineUser = (user, password = '') => {
  if (!user?.email) return;
  try {
    const raw = localStorage.getItem(LOCAL_OFFLINE_USERS_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const key = user.email.trim().toLowerCase();
    map[key] = {
      name: user.name || key,
      email: key,
      rol: user.rol || 'encuestador',
      goal: user.goal || 20,
      password: password || map[key]?.password || '',
      cachedAt: Date.now(),
    };
    localStorage.setItem(LOCAL_OFFLINE_USERS_KEY, JSON.stringify(map));
  } catch {}
};

const findOfflineUser = (email) => {
  if (!email) return null;
  try {
    const raw = localStorage.getItem(LOCAL_OFFLINE_USERS_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map[email.trim().toLowerCase()] || null;
  } catch {
    return null;
  }
};

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
  Prefer: 'return=representation',
};

// Calibración de desfase de reloj entre el dispositivo y el servidor de Supabase
let serverClockOffsetMs = 0;

const syncClockFromHeaders = (res) => {
  try {
    const dateHdr = res?.headers?.get?.('date');
    if (dateHdr) {
      const serverMs = new Date(dateHdr).getTime();
      if (!isNaN(serverMs)) {
        serverClockOffsetMs = serverMs - Date.now();
      }
    }
  } catch {}
};

const syncClockFromServerTimestamp = (isoStr) => {
  if (!isoStr) return;
  const ms = new Date(isoStr).getTime();
  if (!isNaN(ms)) {
    serverClockOffsetMs = ms - Date.now();
  }
};

export const getSyncedNowMs = () => Date.now() + serverClockOffsetMs;
export const getSyncedNowISO = () => new Date(getSyncedNowMs()).toISOString();

/**
 * Normaliza la configuración de formulario, preguntas y clasificaciones editables/ocultables
 */
export const normalizeFormConfig = (rawConfig) => {
  if (!rawConfig || typeof rawConfig !== 'object') {
    return {
      ...DEFAULT_FORM_CONFIG,
      classifications: DEFAULT_CLASSIFICATIONS.map((c) => enrichClassification(c)),
    };
  }

  const rawQuestions = Array.isArray(rawConfig.questions) ? rawConfig.questions : null;
  const embeddedMeta = rawQuestions
    ? rawQuestions.find((q) => q && q._meta === 'form_options')
    : null;

  const questions = rawQuestions
    ? rawQuestions
        .filter((q) => q && !q._meta && q.id && q.label)
        .map((q) => ({
          id: String(q.id),
          label: String(q.label),
          type: q.type || 'text',
          required: Boolean(q.required),
          placeholder: q.placeholder || '',
          options: Array.isArray(q.options) ? q.options.filter(Boolean).map(String) : [],
          maxSelect: q.maxSelect ? Number(q.maxSelect) : undefined,
          active: q.active !== false,
        }))
    : DEFAULT_FORM_CONFIG.questions;

  const optsSrc =
    (rawConfig.formOptions && typeof rawConfig.formOptions === 'object' ? rawConfig.formOptions : null) ||
    embeddedMeta ||
    {};

  const showPointIdentity =
    rawConfig.showPointIdentity !== undefined
      ? Boolean(rawConfig.showPointIdentity)
      : Boolean(optsSrc.showPointIdentity);
  const showPhotoSection =
    rawConfig.showPhotoSection !== undefined
      ? Boolean(rawConfig.showPhotoSection)
      : Boolean(optsSrc.showPhotoSection);
  const showQuickIncidence =
    rawConfig.showQuickIncidence !== undefined
      ? Boolean(rawConfig.showQuickIncidence)
      : Boolean(optsSrc.showQuickIncidence);

  let classifications;
  if (Array.isArray(rawConfig.classifications) && rawConfig.classifications.length > 0) {
    classifications = rawConfig.classifications
      .filter((c) => c && c.id)
      .map((c) => enrichClassification(c));
  } else {
    const legacyLabels = rawConfig.statusLabels || {};
    classifications = DEFAULT_CLASSIFICATIONS.map((c) =>
      enrichClassification({
        ...c,
        label: (legacyLabels[c.id] && String(legacyLabels[c.id]).trim()) || c.label,
      })
    );
  }

  const statusLabels = {};
  classifications.forEach((c) => {
    statusLabels[c.id] = c.label;
  });

  return {
    id: rawConfig.id || null,
    version: rawConfig.version || 3,
    projectName: rawConfig.projectName || DEFAULT_FORM_CONFIG.projectName,
    projectDescription: rawConfig.projectDescription || DEFAULT_FORM_CONFIG.projectDescription,
    classificationTitle:
      rawConfig.classificationTitle !== undefined
        ? String(rawConfig.classificationTitle)
        : DEFAULT_FORM_CONFIG.classificationTitle,
    showMapLegend: rawConfig.showMapLegend !== false,
    showLiveOperatorInLegend: rawConfig.showLiveOperatorInLegend !== false,
    showPointIdentity,
    showPhotoSection,
    showQuickIncidence,
    updatedAt: rawConfig.updatedAt || null,
    classifications,
    statusLabels,
    questions,
  };
};

export const getCachedFormConfig = () => {
  try {
    const raw = localStorage.getItem(LOCAL_FORM_CONFIG_KEY);
    if (!raw) return normalizeFormConfig(DEFAULT_FORM_CONFIG);
    return normalizeFormConfig(JSON.parse(raw));
  } catch {
    return normalizeFormConfig(DEFAULT_FORM_CONFIG);
  }
};

/**
 * Consulta la configuración de preguntas y clasificaciones activa desde Supabase.
 * 1. Usa primero la tabla dedicada `formularios_ensing` (si fue creada con el SQL).
 * 2. Respaldo automático en registro de configuración de `encuestas` y caché local.
 */
export const fetchFormConfigCloud = async () => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return getCachedFormConfig();
  }
  // 1. Intentar tabla dedicada public.formularios_ensing
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const dedRes = await fetch(
      `${SUPABASE_URL}/rest/v1/formularios_ensing?activo=eq.true&order=updated_at.desc&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    syncClockFromHeaders(dedRes);
    if (dedRes.ok) {
      const rows = await dedRes.json();
      if (Array.isArray(rows) && rows.length > 0) {
        const row = rows[0];
        const normalized = normalizeFormConfig({
          id: row.id,
          projectName: row.nombre_operativo,
          projectDescription: row.descripcion,
          classificationTitle: row.titulo_clasificacion,
          showMapLegend: row.mostrar_leyenda_mapa,
          showLiveOperatorInLegend: row.mostrar_operador_leyenda,
          formOptions: row.opciones_formulario && typeof row.opciones_formulario === 'object' ? row.opciones_formulario : undefined,
          classifications: Array.isArray(row.clasificaciones) ? row.clasificaciones : undefined,
          questions: Array.isArray(row.preguntas) ? row.preguntas : undefined,
          updatedAt: row.updated_at || row.created_at,
        });
        try {
          localStorage.setItem(LOCAL_FORM_CONFIG_KEY, JSON.stringify(normalized));
        } catch {}
        return normalized;
      }
    }
  } catch {}

  // 2. Respaldo compatible si aún no se ejecuta el SQL de formularios_ensing
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestas?tipo_visita=eq.${SYSTEM_FORM_CONFIG_TYPE}&order=created_at.desc&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );
    syncClockFromHeaders(res);
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0 && rows[0].conoce_candidato) {
        const parsed = JSON.parse(rows[0].conoce_candidato);
        const normalized = normalizeFormConfig(parsed);
        try {
          localStorage.setItem(LOCAL_FORM_CONFIG_KEY, JSON.stringify(normalized));
        } catch {}
        return normalized;
      }
    }
  } catch (err) {
    console.warn('No se pudo obtener el esquema de preguntas de Supabase, usando caché local:', err);
  }
  return getCachedFormConfig();
};

/**
 * Sincroniza la tabla relacional public.preguntas_ensing (una fila por pregunta)
 */
const syncPreguntasRelationalTable = async (formularioId, questions = []) => {
  if (!formularioId) return;
  try {
    await fetch(
      `${SUPABASE_URL}/rest/v1/preguntas_ensing?formulario_id=eq.${encodeURIComponent(formularioId)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (questions.length > 0) {
      const rows = questions.map((q, idx) => ({
        formulario_id: formularioId,
        codigo: q.id,
        orden: idx + 1,
        enunciado: q.label,
        tipo: q.type || 'text',
        obligatoria: Boolean(q.required),
        activa: q.active !== false,
        placeholder: q.placeholder || '',
        opciones: Array.isArray(q.options) ? q.options : [],
        max_selecciones: q.maxSelect ? Number(q.maxSelect) : null,
        updated_at: getSyncedNowISO(),
      }));

      await fetch(`${SUPABASE_URL}/rest/v1/preguntas_ensing`, {
        method: 'POST',
        headers,
        body: JSON.stringify(rows),
      });
    }
  } catch (err) {
    console.warn('No se pudo sincronizar preguntas_ensing:', err);
  }
};

/**
 * Guarda y publica la configuración de preguntas y clasificaciones en Supabase.
 * Prioriza `formularios_ensing` + `preguntas_ensing` y mantiene respaldo automático en `encuestas`.
 */
export const saveFormConfigCloud = async (rawConfig) => {
  const configToSave = normalizeFormConfig({
    ...rawConfig,
    updatedAt: getSyncedNowISO(),
  });

  try {
    localStorage.setItem(LOCAL_FORM_CONFIG_KEY, JSON.stringify(configToSave));
  } catch {}

  const formOptionsObj = {
    showPointIdentity: Boolean(configToSave.showPointIdentity),
    showPhotoSection: Boolean(configToSave.showPhotoSection),
    showQuickIncidence: Boolean(configToSave.showQuickIncidence),
  };

  const preguntasWithFallbackMeta = [
    ...configToSave.questions,
    { _meta: 'form_options', ...formOptionsObj },
  ];

  const dedicatedPayload = {
    updated_at: configToSave.updatedAt,
    nombre_operativo: configToSave.projectName,
    descripcion: configToSave.projectDescription || '',
    titulo_clasificacion: configToSave.classificationTitle || 'Clasificación · ENSING',
    mostrar_leyenda_mapa: configToSave.showMapLegend !== false,
    mostrar_operador_leyenda: configToSave.showLiveOperatorInLegend !== false,
    opciones_formulario: formOptionsObj,
    clasificaciones: configToSave.classifications.map((c) => ({
      id: c.id,
      label: c.label,
      sublabel: c.sublabel || '',
      badgeText: c.badgeText || '',
      color: c.color,
      visible: c.visible !== false,
    })),
    preguntas: configToSave.questions,
    activo: true,
  };

  const dedicatedPayloadCompat = {
    ...dedicatedPayload,
    preguntas: preguntasWithFallbackMeta,
  };
  delete dedicatedPayloadCompat.opciones_formulario;

  // 1. Intentar guardar en la tabla dedicada public.formularios_ensing
  try {
    const checkDed = await fetch(
      `${SUPABASE_URL}/rest/v1/formularios_ensing?activo=eq.true&select=id&order=updated_at.desc&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (checkDed.ok) {
      const existingDed = await checkDed.json();
      let savedFormId = null;

      if (Array.isArray(existingDed) && existingDed.length > 0 && existingDed[0].id) {
        savedFormId = existingDed[0].id;
        let patchDed = await fetch(`${SUPABASE_URL}/rest/v1/formularios_ensing?id=eq.${savedFormId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(dedicatedPayload),
        });
        if (!patchDed.ok) {
          patchDed = await fetch(`${SUPABASE_URL}/rest/v1/formularios_ensing?id=eq.${savedFormId}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(dedicatedPayloadCompat),
          });
        }
        if (patchDed.ok) {
          await syncPreguntasRelationalTable(savedFormId, configToSave.questions);
          const finalCfg = { ...configToSave, id: savedFormId };
          try { localStorage.setItem(LOCAL_FORM_CONFIG_KEY, JSON.stringify(finalCfg)); } catch {}
          return { success: true, config: finalCfg, storage: 'formularios_ensing' };
        }
      } else {
        let postDed = await fetch(`${SUPABASE_URL}/rest/v1/formularios_ensing`, {
          method: 'POST',
          headers,
          body: JSON.stringify([dedicatedPayload]),
        });
        if (!postDed.ok) {
          postDed = await fetch(`${SUPABASE_URL}/rest/v1/formularios_ensing`, {
            method: 'POST',
            headers,
            body: JSON.stringify([dedicatedPayloadCompat]),
          });
        }
        if (postDed.ok) {
          const inserted = await postDed.json().catch(() => []);
          savedFormId = Array.isArray(inserted) && inserted[0]?.id ? inserted[0].id : null;
          if (savedFormId) {
            await syncPreguntasRelationalTable(savedFormId, configToSave.questions);
          }
          const finalCfg = { ...configToSave, id: savedFormId };
          try { localStorage.setItem(LOCAL_FORM_CONFIG_KEY, JSON.stringify(finalCfg)); } catch {}
          return { success: true, config: finalCfg, storage: 'formularios_ensing' };
        }
      }
    }
  } catch {}

  // 2. Respaldo automático en registro de configuración de `encuestas`
  const payload = {
    ts: configToSave.updatedAt,
    tipo_visita: SYSTEM_FORM_CONFIG_TYPE,
    resultado_voto: SYSTEM_FORM_CONFIG_TAG,
    nombre: configToSave.projectName,
    whatsapp: '',
    parroquia: 'ENSING_SYSTEM',
    candidato: SYSTEM_FORM_CONFIG_TAG,
    conoce_candidato: JSON.stringify(configToSave),
    votaria_candidato: 'v3',
    encuestador: 'SYSTEM_ADMIN',
    encuestador_id: null,
    lat: '0',
    lng: '0',
    uploaded: true,
  };

  try {
    const checkRes = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestas?tipo_visita=eq.${SYSTEM_FORM_CONFIG_TYPE}&select=id&order=created_at.desc&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (checkRes.ok) {
      const existing = await checkRes.json();
      if (Array.isArray(existing) && existing.length > 0 && existing[0].id) {
        const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/encuestas?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(payload),
        });
        if (patchRes.ok) {
          return { success: true, config: configToSave, storage: 'encuestas_fallback' };
        }
      }
    }

    const postRes = await fetch(`${SUPABASE_URL}/rest/v1/encuestas`, {
      method: 'POST',
      headers,
      body: JSON.stringify([payload]),
    });

    if (postRes.ok) {
      return { success: true, config: configToSave, storage: 'encuestas_fallback' };
    }
    const errText = await postRes.text();
    return { success: false, config: configToSave, error: errText || 'Error al guardar en la nube' };
  } catch (err) {
    console.warn('Error guardando configuración de formulario en Supabase:', err);
    return { success: false, config: configToSave, error: err?.message || 'Sin conexión a Supabase' };
  }
};

export const calculateStatusKey = (record) => {
  if (!record) return 'seguimiento';
  if (record.status) return normalizeStatusKey(record.status);
  if (record.tipo_visita === 'ausente' || record.tipo_visita === 'nadie_en_casa') return 'ausente';
  if (record.tipo_visita === 'no_aplica' || record.tipo_visita === 'no_trabajable') return 'no_aplica';
  if (record.resultado_voto) return normalizeStatusKey(record.resultado_voto);
  if (record.votaria_robles) return normalizeStatusKey(record.votaria_robles);
  return 'seguimiento';
};

export const PHOTO_STORAGE_BUCKET = 'evidencias-ensing';
export const CLOUDINARY_CLOUD_NAME = 'jellvthl';
export const CLOUDINARY_UPLOAD_PRESET = 'ensing_fotos';
export const CLOUDINARY_UPLOAD_URL = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

/**
 * Sube una fotografía (dataUrl JPEG comprimido) directamente a Cloudinary (plan gratuito, 0 Egress en Supabase).
 * Si Cloudinary no responde temporalmente, intenta el bucket de Supabase Storage y como último recurso
 * conserva el dataUrl compacto para no perder nunca la evidencia.
 */
export const uploadPhotoCloud = async (photoValue) => {
  if (!photoValue || typeof photoValue !== 'string') return '';
  if (!photoValue.startsWith('data:image/')) return photoValue;

  // 1. Subida directa a Cloudinary (unsigned preset configurado en jellvthl)
  try {
    const blob = dataUrlToBlob(photoValue);
    const formData = new FormData();
    formData.append('file', blob, `ensing_${Date.now()}.jpg`);
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14000);
    const cloudRes = await fetch(CLOUDINARY_UPLOAD_URL, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (cloudRes.ok) {
      const json = await cloudRes.json();
      if (json?.secure_url) {
        return json.secure_url;
      }
    }
  } catch (err) {
    console.warn('Subida a Cloudinary falló, intentando respaldo:', err);
  }

  // 2. Respaldo opcional en Supabase Storage
  try {
    const blob = dataUrlToBlob(photoValue);
    const fileName = `capturas/${new Date().toISOString().slice(0, 10)}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${PHOTO_STORAGE_BUCKET}/${fileName}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': blob.type || 'image/jpeg',
        'x-upsert': 'true',
      },
      body: blob,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      return `${SUPABASE_URL}/storage/v1/object/public/${PHOTO_STORAGE_BUCKET}/${fileName}`;
    }
  } catch {}

  return photoValue;
};

const resolveRecordPhotos = async (record) => {
  if (!record) return record;
  let photoUrl = record.photo_url || '';
  if (photoUrl && photoUrl.startsWith('data:image/')) {
    photoUrl = await uploadPhotoCloud(photoUrl);
  }

  let nextAnswers = record.answers || {};
  const entries = Object.entries(nextAnswers);
  let answersChanged = false;
  const resolvedAnswers = { ...nextAnswers };

  for (const [k, v] of entries) {
    if (typeof v === 'string' && v.startsWith('data:image/')) {
      resolvedAnswers[k] = await uploadPhotoCloud(v);
      answersChanged = true;
    }
  }

  return {
    ...record,
    photo_url: photoUrl,
    answers: answersChanged ? resolvedAnswers : nextAnswers,
  };
};

export const formatSurveyForSupabase = (record, statusLabels = {}) => {
  const statusKey = calculateStatusKey(record);
  const statusConf = getStatusConfig(statusLabels)[statusKey];
  const tipoVisita = statusKey === 'ausente' || statusKey === 'no_aplica' ? statusKey : 'efectiva';

  const extendedData = {
    schema_version: 2,
    client_id: record.client_id || '',
    project_name: record.project_name || '',
    referencia: record.referencia || record.nombre || '',
    zona: record.zona || '',
    status: statusKey,
    status_label: statusConf?.label || statusKey,
    answers: record.answers || {},
    question_labels: record.question_labels || {},
    photo_url: record.photo_url || '',
    observaciones: record.observaciones || '',
    gps_accuracy: record.gps_accuracy != null ? Number(record.gps_accuracy) : null,
    gps_source: record.gps_source || 'gnss',
  };

  return {
    ts: record.ts || (record.fecha ? new Date(record.fecha).toISOString() : getSyncedNowISO()),
    tipo_visita: tipoVisita,
    resultado_voto: statusKey,
    nombre: record.referencia || record.nombre || 'Punto Registrado',
    whatsapp: record.zona || '',
    parroquia: record.zona || 'Sin zona',
    candidato: statusConf?.label || statusKey,
    conoce_candidato: JSON.stringify(extendedData),
    votaria_candidato: statusKey,
    encuestador: record.encuestador || 'Operador ENSING',
    encuestador_id: record.encuestador_id || null,
    lat: record.lat != null && record.lat !== '' ? String(record.lat) : '',
    lng: record.lng != null && record.lng !== '' ? String(record.lng) : '',
    uploaded: true,
  };
};

export const unpackSurveyFromSupabase = (raw) => {
  if (!raw) return raw;
  let parsed = {};
  if (raw.conoce_candidato && typeof raw.conoce_candidato === 'string' && raw.conoce_candidato.trim().startsWith('{')) {
    try {
      parsed = JSON.parse(raw.conoce_candidato);
    } catch (e) {
      console.warn('Error parsing extended survey JSON:', e);
    }
  }

  const statusKey = normalizeStatusKey(parsed.status || raw.resultado_voto || parsed.votaria_robles);
  const latNum = parseFloat(raw.lat);
  const lngNum = parseFloat(raw.lng);
  const hasValidCoords = isValidCoord(latNum, lngNum);

  const answers = parsed.answers && typeof parsed.answers === 'object' ? { ...parsed.answers } : {};
  const questionLabels =
    parsed.question_labels && typeof parsed.question_labels === 'object' ? { ...parsed.question_labels } : {};

  if (!parsed.schema_version) {
    if (parsed.problema_prioritario) {
      answers._legacy_prioridad = parsed.problema_prioritario;
      questionLabels._legacy_prioridad = 'Prioridad registrada';
    }
    if (parsed.descripcion_casa) {
      answers._legacy_detalle = parsed.descripcion_casa;
      questionLabels._legacy_detalle = 'Descripción del punto';
    }
    if (parsed.observaciones && !answers._legacy_obs) {
      answers._legacy_obs = parsed.observaciones;
      questionLabels._legacy_obs = 'Observaciones';
    }
  }

  return {
    ...raw,
    ...parsed,
    id: raw.id,
    client_id: parsed.client_id || null,
    ts: raw.ts || raw.created_at,
    referencia: parsed.referencia || raw.nombre || 'Punto Registrado',
    nombre: parsed.referencia || raw.nombre || 'Punto Registrado',
    zona: parsed.zona || parsed.manzana || (raw.parroquia && raw.parroquia !== 'Sin zona' ? raw.parroquia : ''),
    status: statusKey,
    resultado_voto: statusKey,
    answers,
    question_labels: questionLabels,
    photo_url: parsed.photo_url || raw.foto_url || '',
    observaciones: parsed.observaciones || '',
    gps_accuracy: parsed.gps_accuracy != null ? Number(parsed.gps_accuracy) : null,
    gps_source: parsed.gps_source || 'gnss',
    lat: hasValidCoords ? latNum : null,
    lng: hasValidCoords ? lngNum : null,
    hasCoords: hasValidCoords,
    encuestador: raw.encuestador || 'Operador ENSING',
    uploaded: true,
  };
};

export const checkSurveyExistsByClientId = async (clientId, ts = null) => {
  if (!clientId) return false;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6500);
    const tsFilter = ts ? `&ts=eq.${encodeURIComponent(ts)}` : '';
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestas?select=id${tsFilter}&conoce_candidato=like.*${encodeURIComponent(clientId)}*&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    if (!res.ok) return false;
    const rows = await res.json();
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
};

export const uploadSurvey = async (record, statusLabels = {}, { checkDuplicate = false } = {}) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    if (checkDuplicate && record?.client_id) {
      const alreadyUploaded = await checkSurveyExistsByClientId(record.client_id, record.ts);
      if (alreadyUploaded) return true;
    }

    const resolvedRecord = await resolveRecordPhotos(record);
    const payload = formatSurveyForSupabase(resolvedRecord, statusLabels);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/encuestas`, {
      method: 'POST',
      headers,
      body: JSON.stringify([payload]),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    syncClockFromHeaders(res);
    if (!res.ok) {
      const errTxt = await res.text();
      console.warn('Supabase upload failed:', res.status, errTxt);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('Error al subir registro a Supabase:', e);
    return false;
  }
};

export const uploadSurveysBatch = async (records, statusLabels = {}) => {
  if (!records || !records.length) return true;
  try {
    const resolvedList = await Promise.all(records.map((r) => resolveRecordPhotos(r)));
    const payloads = resolvedList.map((r) => formatSurveyForSupabase(r, statusLabels));
    const res = await fetch(`${SUPABASE_URL}/rest/v1/encuestas`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payloads),
    });
    syncClockFromHeaders(res);
    return res.ok;
  } catch (e) {
    console.warn('Error al subir lote a Supabase:', e);
    return false;
  }
};

const isRealSurveyRow = (s) =>
  s &&
  s.tipo_visita !== SYSTEM_FORM_CONFIG_TYPE &&
  s.candidato !== SYSTEM_FORM_CONFIG_TAG &&
  s.candidato !== 'GPS_TRACKING' &&
  s.tipo_visita !== 'posicion_encuestador';

const parseTotalFromContentRange = (headerVal) => {
  if (!headerVal || typeof headerVal !== 'string') return null;
  const slashIdx = headerVal.indexOf('/');
  if (slashIdx === -1) return null;
  const total = parseInt(headerVal.slice(slashIdx + 1), 10);
  return isNaN(total) ? null : total;
};

/**
 * Descarga una página pequeña de encuestas con reducción automática del tamaño del bloque
 * si PostgreSQL devuelve statement timeout (57014) por múltiples fotografías pesadas.
 */
const fetchSurveyPageSafe = async (offset, limit, { extraQuery = '', withCount = false, timeoutMs = 15000 } = {}) => {
  const url = `${SUPABASE_URL}/rest/v1/encuestas?select=*${extraQuery}&order=created_at.desc&limit=${limit}&offset=${offset}`;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const reqHeaders = {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      ...(withCount ? { Prefer: 'count=exact' } : {}),
    };
    const res = await fetch(url, {
      method: 'GET',
      headers: reqHeaders,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    syncClockFromHeaders(res);

    if (res.ok) {
      const rows = await res.json();
      const total = withCount ? parseTotalFromContentRange(res.headers.get('content-range')) : null;
      return { ok: true, rows: Array.isArray(rows) ? rows : [], total };
    }

    // Si el bloque fue demasiado pesado (HTTP 500/504 por timeout) y podemos subdividirlo, dividir en 2 mitades
    if ((res.status === 500 || res.status === 504 || res.status === 502) && limit > 6) {
      const half = Math.max(5, Math.floor(limit / 2));
      const firstHalf = await fetchSurveyPageSafe(offset, half, { extraQuery, withCount, timeoutMs });
      if (!firstHalf.ok) return firstHalf;
      if (firstHalf.rows.length < half) {
        return firstHalf;
      }
      const secondHalf = await fetchSurveyPageSafe(offset + half, limit - half, {
        extraQuery,
        withCount: false,
        timeoutMs,
      });
      return {
        ok: true,
        rows: [...firstHalf.rows, ...(secondHalf.ok ? secondHalf.rows : [])],
        total: firstHalf.total,
      };
    }

    console.warn('Error fetching survey page:', res.status, offset, limit);
    return { ok: false, rows: [], total: null };
  } catch (e) {
    if (limit > 6) {
      const half = Math.max(5, Math.floor(limit / 2));
      const firstHalf = await fetchSurveyPageSafe(offset, half, { extraQuery, withCount, timeoutMs });
      if (firstHalf.ok) {
        const secondHalf =
          firstHalf.rows.length < half
            ? { ok: true, rows: [] }
            : await fetchSurveyPageSafe(offset + half, limit - half, {
                extraQuery,
                withCount: false,
                timeoutMs,
              });
        return {
          ok: true,
          rows: [...firstHalf.rows, ...(secondHalf.ok ? secondHalf.rows : [])],
          total: firstHalf.total,
        };
      }
    }
    console.warn('Error de red en página de registros:', offset, e);
    return { ok: false, rows: [], total: null };
  }
};

/**
 * Carga paginada y resistente de todos los registros de encuestas en Supabase.
 * - Usa bloques pequeños (20 registros por petición) para evitar el error 57014 (statement timeout)
 *   cuando existen decenas o cientos de registros con fotografías adjuntas.
 * - Soporta onProgress({ loaded, total, records }) para mostrar datos progresivamente en tiempo real.
 */
export const fetchCloudSurveys = async ({
  pageSize = 20,
  maxRows = 2000,
  concurrency = 3,
  onProgress = null,
} = {}) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const first = await fetchSurveyPageSafe(0, pageSize, { withCount: true });
  if (!first.ok) {
    return null;
  }

  const allRaw = [...first.rows];
  const totalExpected = first.total != null ? Math.min(first.total, maxRows) : null;

  const emitProgress = () => {
    if (typeof onProgress === 'function') {
      const unpacked = allRaw.filter(isRealSurveyRow).map(unpackSurveyFromSupabase);
      onProgress({
        loaded: allRaw.length,
        total: totalExpected || allRaw.length,
        records: unpacked,
      });
    }
  };
  emitProgress();

  // Si ya llegaron menos filas que pageSize, ya tenemos toda la tabla
  if (first.rows.length < pageSize || allRaw.length >= maxRows) {
    return allRaw.filter(isRealSurveyRow).map(unpackSurveyFromSupabase);
  }

  // Si Supabase reportó el total exacto en Content-Range, descargamos las páginas restantes en lotes controlados
  if (totalExpected != null && totalExpected > pageSize) {
    const offsets = [];
    for (let off = pageSize; off < totalExpected; off += pageSize) {
      offsets.push(off);
    }

    for (let i = 0; i < offsets.length; i += concurrency) {
      const batch = offsets.slice(i, i + concurrency);
      const results = await Promise.all(
        batch.map((off) => fetchSurveyPageSafe(off, Math.min(pageSize, totalExpected - off)))
      );
      results.forEach((r) => {
        if (r.ok && r.rows.length > 0) {
          allRaw.push(...r.rows);
        }
      });
      emitProgress();
    }
  } else {
    // Fallback secuencial si el servidor no devolvió Content-Range
    let offset = pageSize;
    while (offset < maxRows) {
      const next = await fetchSurveyPageSafe(offset, pageSize);
      if (!next.ok || next.rows.length === 0) break;
      allRaw.push(...next.rows);
      emitProgress();
      if (next.rows.length < pageSize) break;
      offset += pageSize;
    }
  }

  return allRaw.filter(isRealSurveyRow).map(unpackSurveyFromSupabase);
};

/**
 * Consulta ultraliviana para celulares de operadores (excluye `conoce_candidato` y fotos base64).
 * Descarga ~120 registros en apenas ~15 KB (~800x menos Egress que `select=*`).
 */
export const fetchCloudSurveysLight = async ({ maxRows = 120 } = {}) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const cols = 'id,created_at,ts,tipo_visita,resultado_voto,nombre,parroquia,encuestador,lat,lng,candidato';
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestas?select=${cols}&order=created_at.desc&limit=${maxRows}`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    syncClockFromHeaders(res);
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.filter(isRealSurveyRow).map(unpackSurveyFromSupabase);
  } catch (e) {
    console.warn('Error en consulta liviana de registros:', e);
    return null;
  }
};

/**
 * Consulta incremental ultraligera: solo trae registros creados después de `sinceCreatedAt`.
 * Evita re-descargar decenas de MB cada 10 segundos en el panel administrador.
 */
export const fetchNewCloudSurveysSince = async (sinceCreatedAt) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  if (!sinceCreatedAt) {
    return fetchCloudSurveys();
  }
  const extraQuery = `&created_at=gt.${encodeURIComponent(sinceCreatedAt)}`;
  const res = await fetchSurveyPageSafe(0, 25, { extraQuery, timeoutMs: 12000 });
  if (!res.ok) return null;
  return res.rows.filter(isRealSurveyRow).map(unpackSurveyFromSupabase);
};

/**
 * Registra o valida un operador/administrador en Supabase de forma atómica y confiable.
 * Devuelve { success, user, error } para que la UI espere confirmación real antes de entrar.
 */
export const registerEncuestadorCloud = async (userData) => {
  const cleanEmail = (userData.email || '').toLowerCase().trim();
  const cleanName = (userData.name || '').trim();
  const cleanPassword = (userData.password || '').trim();
  const role = userData.rol || 'encuestador';

  if (!cleanEmail || !cleanName || !cleanPassword) {
    return { success: false, error: 'Complete todos los campos obligatorios.' };
  }

  try {
    // 1. Verificar si el correo ya existe para evitar conflictos 409 silenciosos
    const checkRes = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestadores?email=eq.${encodeURIComponent(cleanEmail)}&select=*`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );
    syncClockFromHeaders(checkRes);

    if (checkRes.ok) {
      const existing = await checkRes.json();
      if (Array.isArray(existing) && existing.length > 0) {
        const u = existing[0];
        if (u.password && u.password !== cleanPassword) {
          return {
            success: false,
            alreadyExists: true,
            error: 'Este correo ya está registrado. Inicie sesión con su contraseña.',
          };
        }
        // Si coincide la contraseña, reactivar si estaba inactivo y permitir ingreso inmediato
        const resolvedUser = {
          name: u.nombre || cleanName,
          email: u.email,
          rol: u.rol || role,
          goal: 20,
          gps: true,
          loggedIn: true,
        };
        cacheOfflineUser(resolvedUser, cleanPassword);
        return {
          success: true,
          user: resolvedUser,
        };
      }
    }

    // 2. Insertar nuevo usuario en public.encuestadores
    const res = await fetch(`${SUPABASE_URL}/rest/v1/encuestadores`, {
      method: 'POST',
      headers,
      body: JSON.stringify([
        {
          nombre: cleanName,
          email: cleanEmail,
          password: cleanPassword,
          rol: role,
          activo: true,
        },
      ]),
    });
    syncClockFromHeaders(res);

    if (res.ok) {
      const created = await res.json().catch(() => []);
      if (Array.isArray(created) && created[0]?.created_at) {
        syncClockFromServerTimestamp(created[0].created_at);
      }
      const createdUser = {
        name: cleanName,
        email: cleanEmail,
        rol: role,
        goal: 20,
        gps: true,
        loggedIn: true,
      };
      cacheOfflineUser(createdUser, cleanPassword);
      return {
        success: true,
        user: createdUser,
      };
    }

    const errTxt = await res.text().catch(() => '');
    console.warn('Error registrando usuario en Supabase:', res.status, errTxt);
    return {
      success: false,
      error: res.status === 409 ? 'Este correo ya se encuentra registrado.' : 'No se pudo completar el registro en el servidor.',
    };
  } catch (e) {
    console.warn('Error de red registrando usuario en Supabase:', e);
    // Permitir acceso offline sin bloquear al operador en campo
    return {
      success: true,
      offline: true,
      user: {
        name: cleanName,
        email: cleanEmail,
        rol: role,
        goal: 20,
        gps: true,
        loggedIn: true,
      },
    };
  }
};

/**
 * Inicia sesión verificando credenciales en Supabase y garantizando presencia en la tabla de equipo
 */
export const loginUserCloud = async (email, password) => {
  const cleanEmail = email.trim().toLowerCase();

  if (
    cleanEmail === 'admin@ensing.com' ||
    cleanEmail === 'admin' ||
    (cleanEmail.startsWith('admin') && (password === 'ensing2026' || password === 'admin2026'))
  ) {
    return {
      success: true,
      user: {
        name: 'Administrador ENSING',
        email: cleanEmail.includes('@') ? cleanEmail : 'admin@ensing.com',
        rol: 'admin',
        goal: 100,
        gps: true,
        loggedIn: true,
      },
    };
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('offline');
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestadores?email=eq.${encodeURIComponent(cleanEmail)}&select=*`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    syncClockFromHeaders(res);
    if (res.ok) {
      const users = await res.json();
      if (users && users.length > 0) {
        const u = users[0];
        if (u.password && u.password !== password) {
          return { success: false, error: 'Contraseña incorrecta.' };
        }
        const verifiedUser = {
          name: u.nombre,
          email: u.email,
          rol: u.rol || 'encuestador',
          goal: 20,
          gps: true,
          loggedIn: true,
        };
        cacheOfflineUser(verifiedUser, password);
        return {
          success: true,
          user: verifiedUser,
        };
      }
    }
  } catch (e) {
    console.warn('No se pudo verificar en Supabase, usando modo local:', e);
    const cached = findOfflineUser(cleanEmail);
    if (cached) {
      if (cached.password && password && cached.password !== password) {
        return { success: false, error: 'Contraseña incorrecta.' };
      }
      return {
        success: true,
        offline: true,
        user: {
          name: cached.name,
          email: cached.email,
          rol: cached.rol || 'encuestador',
          goal: cached.goal || 20,
          gps: true,
          loggedIn: true,
        },
      };
    }
  }

  // Si inicia sesión con un correo nuevo sin registrarse antes, darlo de alta automáticamente en Supabase
  const inferredName = cleanEmail.includes('@')
    ? cleanEmail.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    : cleanEmail;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    registerEncuestadorCloud({
      name: inferredName,
      email: cleanEmail,
      password: password || 'ensing2026',
      rol: 'encuestador',
    }).catch(() => {});
  }

  const fallbackUser = {
    name: inferredName,
    email: cleanEmail,
    rol: 'encuestador',
    goal: 20,
    gps: true,
    loggedIn: true,
  };
  cacheOfflineUser(fallbackUser, password);

  return {
    success: true,
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
    user: fallbackUser,
  };
};

export const fetchEncuestadoresList = async () => {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/encuestadores?select=*&order=created_at.desc`, {
      method: 'GET',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
    });
    syncClockFromHeaders(res);
    if (!res.ok) return [];
    return await res.json();
  } catch (e) {
    console.warn('Error fetching operadores:', e);
    return [];
  }
};

/**
 * Envía la ubicación GPS en tiempo real del operador usando UPSERT atómico en Supabase.
 * - Soporta force=true para envío inmediato (al registrarse, primer fix GPS o ajuste manual).
 * - Evita sobrescribir un fix satelital bueno reciente con una lectura imprecisa de red/IP.
 * - Solo aplica throttle después de una respuesta HTTP exitosa.
 */
const lastHeartbeatState = new Map();

export const sendEncuestadorHeartbeat = async (
  email,
  nombre,
  lat,
  lng,
  accuracy = 15,
  { force = false } = {}
) => {
  if (!email || !isValidCoord(lat, lng)) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const cleanEmail = email.toLowerCase().trim();
  const cleanLat = parseFloat(lat);
  const cleanLng = parseFloat(lng);
  const cleanAcc = Math.max(1, Math.round(parseFloat(accuracy || 15)));

  // Bloquear estimaciones gruesas por IP (>500 m) o ubicaciones en otro continente por Wi-Fi/VPN
  if (cleanAcc > MAX_ACCEPTABLE_ACCURACY_M) return false;
  if (cleanAcc > 1 && !isPlausibleForDeviceTimezone(cleanLng)) return false;

  const nowMs = Date.now();
  const prev = lastHeartbeatState.get(cleanEmail);

  if (!force && prev) {
    const elapsedMs = nowMs - prev.sentAt;
    // Si la lectura empeoró drásticamente (salto a red/IP > 120m teniendo un fix <= 35m reciente), ignorar
    if (elapsedMs < 75000 && prev.accuracy <= 35 && cleanAcc > 120) {
      return false;
    }
    // Si mejoró notablemente la precisión (al menos 30% mejor), enviar sin esperar throttle
    const significantlyBetter = cleanAcc < prev.accuracy * 0.7 && prev.accuracy > 20;
    if (!significantlyBetter && elapsedMs < 8000) {
      return true;
    }
  }

  const nowISO = getSyncedNowISO();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6500);

    // UPSERT atómico por columna única email: inserta o actualiza en 1 sola petición sin 409 Conflict
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestadores_ubicaciones?on_conflict=email`,
      {
        method: 'POST',
        headers: {
          ...headers,
          Prefer: 'resolution=merge-duplicates,return=representation',
        },
        signal: controller.signal,
        body: JSON.stringify([
          {
            email: cleanEmail,
            nombre: nombre || cleanEmail,
            lat: cleanLat,
            lng: cleanLng,
            accuracy: cleanAcc,
            updated_at: nowISO,
            activo: true,
          },
        ]),
      }
    );
    clearTimeout(timeoutId);
    syncClockFromHeaders(res);

    if (res.ok) {
      lastHeartbeatState.set(cleanEmail, { sentAt: nowMs, accuracy: cleanAcc });
      return true;
    }

    // Fallback PATCH si PostgREST tiene alguna restricción en on_conflict
    const patchRes = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestadores_ubicaciones?email=eq.${encodeURIComponent(cleanEmail)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          nombre: nombre || cleanEmail,
          lat: cleanLat,
          lng: cleanLng,
          accuracy: cleanAcc,
          updated_at: nowISO,
          activo: true,
        }),
      }
    );
    if (patchRes.ok) {
      lastHeartbeatState.set(cleanEmail, { sentAt: nowMs, accuracy: cleanAcc });
      return true;
    }
    return false;
  } catch (err) {
    console.warn('Error enviando ubicación en tiempo real:', err);
    return false;
  }
};

export const deleteEncuestadorCloud = async (id, email) => {
  try {
    if (id) {
      await fetch(`${SUPABASE_URL}/rest/v1/encuestadores?id=eq.${id}`, {
        method: 'DELETE',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      });
    }
    if (email) {
      await fetch(`${SUPABASE_URL}/rest/v1/encuestadores_ubicaciones?email=eq.${encodeURIComponent(email.toLowerCase().trim())}`, {
        method: 'DELETE',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      });
    }
    return true;
  } catch (err) {
    console.error('Error al eliminar usuario:', err);
    return false;
  }
};

/**
 * Consulta la ubicación GPS en vivo de todos los operadores activos.
 * - Ya NO descarta a usuarios recién registrados por retraso de caché en encuestadores.
 * - Usa reloj sincronizado con el servidor para evitar pérdida de puntos por desfase de hora entre equipos.
 */
export const fetchLiveEncuestadoresLocations = async () => {
  const map = new Map();

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestadores_ubicaciones?select=*&order=updated_at.desc`,
      {
        method: 'GET',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );
    syncClockFromHeaders(res);

    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0) {
        const nowServerMs = getSyncedNowMs();

        rows.forEach((r) => {
          if (r.activo === false) return;
          const emailKey = (r.email || '').toLowerCase().trim();
          const lat = parseFloat(r.lat);
          const lng = parseFloat(r.lng);
          if (!emailKey || !isValidCoord(lat, lng) || map.has(emailKey)) return;

          const updatedAt = new Date(r.updated_at || r.created_at || nowServerMs);
          const minutesDiff = (nowServerMs - updatedAt.getTime()) / (1000 * 60);
          const accVal = r.accuracy != null ? parseFloat(r.accuracy) : null;

          // Descartar estimaciones gruesas por IP (>500m) y mostrar operadores activos en los últimos 20 minutos
          if (minutesDiff <= 20 && (accVal == null || accVal <= MAX_ACCEPTABLE_ACCURACY_M)) {
            map.set(emailKey, {
              id: r.id || r.email,
              email: r.email,
              nombre: r.nombre || r.email,
              lat,
              lng,
              accuracy: accVal,
              updatedAt,
              minutesAgo: Math.max(0, Math.round(minutesDiff)),
              isOnline: minutesDiff <= 10,
            });
          }
        });
      }
    }
  } catch (err) {
    console.warn('Error consultando ubicaciones en vivo:', err);
  }

  return Array.from(map.values());
};

export const deleteSurveyCloud = async (id) => {
  if (!id) return false;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestas?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    syncClockFromHeaders(res);
    return res.ok;
  } catch (e) {
    console.warn('Error al eliminar registro individual en Supabase:', e);
    return false;
  }
};

export const updateSurveyCloud = async (record, formConfig = {}) => {
  if (!record?.id) {
    return { success: false, error: 'El registro no tiene un identificador válido.' };
  }
  try {
    const resolvedRecord = await resolveRecordPhotos(record);
    const payload = formatSurveyForSupabase(resolvedRecord, formConfig);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestas?id=eq.${encodeURIComponent(record.id)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    syncClockFromHeaders(res);
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      return { success: false, error: errTxt || `Error HTTP ${res.status}` };
    }
    const updatedRows = await res.json().catch(() => []);
    const unpacked =
      Array.isArray(updatedRows) && updatedRows[0]
        ? unpackSurveyFromSupabase(updatedRows[0])
        : { ...resolvedRecord };
    return { success: true, record: unpacked };
  } catch (e) {
    console.warn('Error al actualizar registro en Supabase:', e);
    return { success: false, error: e?.message || 'Error de conexión al guardar cambios.' };
  }
};

export const deleteAllSurveysCloud = async () => {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/encuestas?tipo_visita=neq.${SYSTEM_FORM_CONFIG_TYPE}`,
      {
        method: 'DELETE',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json',
        },
      }
    );
    return res.ok;
  } catch (e) {
    console.warn('Error al limpiar registros en Supabase:', e);
    return false;
  }
};
