import React, { useState, useEffect, useRef, createContext } from 'react';
import {
  ChevronRight, User, CheckCircle2, Send,
  ArrowLeft, Settings, WifiOff, Download, RefreshCw,
  Navigation, Zap, FileText, Check,
  ClipboardList, Tag, MapPin, Crosshair, AlertTriangle,
  CloudUpload, HardDrive
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import {
  BRAND,
  TOTAL_STEPS,
  createBlankCapture,
  ENSING_THEME,
  getLocalDatetimeString,
  getStatusOptions,
  getStatusConfig,
  getRealQuestions,
  splitQuestionsIntoPages,
} from './constants';
import { StepDots, StarRating } from './components/UI';
import { AuthScreen } from './components/AuthScreen';
import { AdminPanel } from './components/AdminPanel';
import { AdminDashboard } from './components/AdminDashboard';
import { LocationPickerModal } from './components/LocationPickerModal';
import { PhotoCaptureField } from './components/PhotoCaptureField';
import { AndroidDownloadButton } from './components/AndroidDownloadButton';
import { notify } from './components/NotifyProvider';
import { isPhotoValue } from './services/photoUtils';
import {
  uploadSurvey,
  sendEncuestadorHeartbeat,
  fetchCloudSurveysLight,
  fetchFormConfigCloud,
  getCachedFormConfig,
} from './services/supabase';
import {
  generateClientId,
  savePendingSurvey,
  getAllPendingSurveys,
  removePendingSurvey,
  saveOfflineRecentCache,
  getOfflineRecentCache,
  clearOfflineRecentCache,
} from './services/offlineStore';
import {
  shouldAcceptPosition,
  acquireHighAccuracyGPS,
  calibrateGPSDetailed,
  getAccuracyQuality,
  isValidCoord,
  isPlausibleForDeviceTimezone,
  MAX_ACCEPTABLE_ACCURACY_M,
} from './services/gpsEngine';
import { findZoneByCoords } from './services/geoUtils';

const ThemeCtx = createContext(ENSING_THEME);

const todayKey = () => new Date().toISOString().slice(0, 10);
const countToday = (list) => list.filter((s) => (s.ts || s.created_at)?.startsWith(todayKey())).length;

const pageVar = {
  hidden: { opacity: 0, x: 24 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, x: -24, transition: { duration: 0.18, ease: 'easeIn' } },
};

const formatAnswerValue = (val) => {
  if (Array.isArray(val)) return val.join(', ');
  if (val === null || val === undefined || val === '') return '';
  const str = String(val);
  if (str.startsWith('data:image/')) return 'Fotografía adjunta';
  return str;
};

export default function App() {
  const [step, setStep] = useState(0);
  const [formPageIdx, setFormPageIdx] = useState(0);
  const questionsScrollRef = useRef(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [surveys, setSurveys] = useState([]);
  const [formConfig, setFormConfig] = useState(() => getCachedFormConfig());
  const formConfigRef = useRef(formConfig);
  const [syncingForm, setSyncingForm] = useState(false);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [syncProgress, setSyncProgress] = useState({ done: 0, total: 0 });
  const [offlineReady, setOfflineReady] = useState(() => {
    try {
      return Boolean(
        localStorage.getItem('ensing_pwa_cached') ||
          (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller)
      );
    } catch {
      return false;
    }
  });

  const [config, setConfig] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('ensing_session') || localStorage.getItem('campaign_config') || 'null');
    } catch {
      return null;
    }
  });
  const [formData, setFormData] = useState(() => createBlankCapture());
  const [lastSavedRecord, setLastSavedRecord] = useState(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adminInFieldMode, setAdminInFieldMode] = useState(false);

  const [geoPermission, setGeoPermission] = useState('prompt');
  const [geoError, setGeoError] = useState(null);
  const [liveTrackingActive, setLiveTrackingActive] = useState(false);
  const [showLocationPrompt, setShowLocationPrompt] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [calibratingGPS, setCalibratingGPS] = useState(false);
  const [userCoords, setUserCoords] = useState(null);
  const userCoordsRef = useRef(null);
  const hasSentInitialFixRef = useRef(false);

  const t = ENSING_THEME;
  const activeQuestions = getRealQuestions(formConfig?.questions);
  const formPages = splitQuestionsIntoPages(formConfig?.questions);
  const safePageIdx = Math.min(formPageIdx, Math.max(0, formPages.length - 1));
  const currentPage = formPages[safePageIdx] || { pageIndex: 0, pageNumber: 1, title: '', description: '', questions: [], startIndex: 0 };
  const hasMultiPages = formPages.length > 1;
  const isLastFormPage = safePageIdx >= formPages.length - 1;
  const totalFlowSteps = formPages.length + 1;
  const currentFlowStep = step === 1 ? safePageIdx + 1 : step === 2 ? totalFlowSteps : 0;
  const statusOptions = getStatusOptions(formConfig);
  const statusConfig = getStatusConfig(formConfig);
  const visibleStatusIds = new Set(statusOptions.map((o) => o.id));

  useEffect(() => {
    formConfigRef.current = formConfig;
  }, [formConfig]);

  useEffect(() => {
    const markReady = () => setOfflineReady(true);
    window.addEventListener('ensing-offline-ready', markReady);
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready.then(() => setOfflineReady(true)).catch(() => {});
    }
    return () => window.removeEventListener('ensing-offline-ready', markReady);
  }, []);

  const mergeSurveyLists = (pendingList = [], cloudList = []) => {
    const cloudClientIds = new Set(cloudList.filter((c) => c?.client_id).map((c) => c.client_id));
    const seen = new Set();
    const merged = [];

    // 1. Mantener primero registros pendientes aún no confirmados en la nube
    pendingList.forEach((p) => {
      if (!p) return;
      const cid = p.client_id || p.id;
      if (cid && cloudClientIds.has(cid)) return;
      const key = cid ? `cid_${cid}` : `${p.ts}_${p.referencia}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({ ...p, uploaded: false, _isUploading: false });
    });

    // 2. Añadir registros sincronizados / en caché
    cloudList.forEach((c) => {
      if (!c) return;
      const key = c.client_id
        ? `cid_${c.client_id}`
        : c.id
          ? `id_${c.id}`
          : `${c.ts}_${c.referencia}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({ ...c, uploaded: true, _isUploading: false });
    });

    return merged.sort(
      (a, b) => new Date(b.ts || b.created_at || 0).getTime() - new Date(a.ts || a.created_at || 0).getTime()
    );
  };

  const refreshFormSchema = async ({ silent = false } = {}) => {
    if (!navigator.onLine) {
      if (!silent) {
        notify.info(
          'Usando formulario guardado en el dispositivo',
          'Sin conexión a internet. Puede continuar registrando con las últimas preguntas descargadas.',
          { category: 'MODO OFFLINE' }
        );
      }
      return;
    }
    setSyncingForm(true);
    const cloudSchema = await fetchFormConfigCloud();
    if (cloudSchema) {
      setFormConfig(cloudSchema);
    }
    setSyncingForm(false);
  };

  const isSyncingRef = useRef(false);
  const activeUploadsRef = useRef(new Set());
  const syncPending = async ({ manual = false } = {}) => {
    if (isSyncingRef.current) return;
    if (!navigator.onLine) {
      if (manual) {
        notify.info(
          'Sin conexión a internet',
          'Sus registros y fotos permanecen protegidos en el dispositivo y se subirán automáticamente al recuperar señal.',
          { category: 'MODO OFFLINE' }
        );
      }
      return;
    }

    const allQueued = await getAllPendingSurveys();
    const queue = allQueued.filter((r) => !activeUploadsRef.current.has(r.client_id || r.id));
    if (!queue.length) {
      if (manual && allQueued.length === 0) {
        notify.success('Todo sincronizado', 'No hay registros pendientes por subir en este dispositivo.', {
          category: 'SINCRONIZACIÓN',
        });
      }
      return;
    }

    isSyncingRef.current = true;
    setSyncingQueue(true);
    setSyncProgress({ done: 0, total: queue.length });
    let uploadedNow = 0;

    try {
      for (let i = 0; i < queue.length; i++) {
        if (!navigator.onLine) break;
        const rec = queue[i];
        const cid = rec.client_id || rec.id;

        setSurveys((prev) =>
          prev.map((s) => ((s.client_id || s.id) === cid ? { ...s, _isUploading: true } : s))
        );

        const ok = await uploadSurvey(rec, formConfigRef.current, { checkDuplicate: true });
        if (ok) {
          await removePendingSurvey(cid);
          uploadedNow++;
          setSyncProgress({ done: uploadedNow, total: queue.length });
          setSurveys((prev) =>
            prev.map((s) => ((s.client_id || s.id) === cid ? { ...s, uploaded: true, _isUploading: false } : s))
          );
          setLastSavedRecord((prev) =>
            prev && (prev.client_id || prev.id) === cid
              ? { ...prev, uploaded: true, _isUploading: false }
              : prev
          );
        } else {
          setSurveys((prev) =>
            prev.map((s) => ((s.client_id || s.id) === cid ? { ...s, uploaded: false, _isUploading: false } : s))
          );
          break;
        }
      }
    } finally {
      isSyncingRef.current = false;
      setSyncingQueue(false);
    }

    if (uploadedNow > 0) {
      notify.success(
        'Sincronización completada',
        uploadedNow === 1
          ? 'Se subió 1 registro guardado sin conexión al centro de control ENSING.'
          : `Se subieron ${uploadedNow} registros guardados sin conexión al centro de control ENSING.`,
        { category: 'SINCRONIZACIÓN' }
      );
      fetchCloudSurveysLight({ maxRows: 120 }).then((cloud) => {
        if (Array.isArray(cloud)) {
          saveOfflineRecentCache(cloud);
        }
      });
    } else if (manual) {
      notify.warning(
        'Conexión inestable',
        'No se pudo completar la subida ahora. Los registros siguen seguros en el dispositivo y se reintentarán automáticamente.',
        { category: 'MODO OFFLINE' }
      );
    }
  };

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      const pendingLocal = await getAllPendingSurveys();
      const cachedRecent = getOfflineRecentCache();
      if (!active) return;

      setSurveys(mergeSurveyLists(pendingLocal, cachedRecent));

      if (navigator.onLine) {
        refreshFormSchema({ silent: true });
        const cloud = await fetchCloudSurveysLight({ maxRows: 120 });
        if (!active) return;

        if (Array.isArray(cloud)) {
          saveOfflineRecentCache(cloud);
          const cloudClientIds = new Set(cloud.filter((c) => c?.client_id).map((c) => c.client_id));
          const latestPending = await getAllPendingSurveys();
          const stillPending = [];
          for (const p of latestPending) {
            const cid = p.client_id || p.id;
            if (cid && cloudClientIds.has(cid)) {
              await removePendingSurvey(cid);
            } else {
              stillPending.push(p);
            }
          }
          if (!active) return;
          setSurveys(mergeSurveyLists(stillPending, cloud));
          if (stillPending.length > 0) {
            syncPending();
          }
        } else if (pendingLocal.length > 0) {
          syncPending();
        }
      }
    };

    hydrate();
    return () => {
      active = false;
    };
  }, []);

  const autoDetectZone = (lat, lng) => {
    if (!lat || !lng) return null;
    const match = findZoneByCoords(lat, lng);
    return match?.zona || null;
  };

  const applyAcceptedCoords = (candidate, { forceHeartbeat = false, forceAccept = false } = {}) => {
    if (!candidate || !isValidCoord(candidate.lat, candidate.lng)) return false;
    const prev = userCoordsRef.current;
    if (!forceAccept && !shouldAcceptPosition(prev, candidate)) {
      return false;
    }

    const improvedSignificantly =
      !hasSentInitialFixRef.current ||
      !prev ||
      candidate.source === 'manual_pin' ||
      (prev.accuracy && candidate.accuracy < prev.accuracy * 0.72);

    setUserCoords(candidate);
    userCoordsRef.current = candidate;

    const detectedZone = autoDetectZone(candidate.lat, candidate.lng);
    if (detectedZone) {
      setFormData((p) => (!p.zona ? { ...p, zona: detectedZone } : p));
    }

    // No sobrescribir la ubicación satelital del operador en Supabase con lecturas gruesas de red desde PC en panel admin
    const isDesktopAdminView = config?.rol === 'admin' && !adminInFieldMode;
    const isCoarseNetwork = candidate.source === 'network' && Number(candidate.accuracy || 999) > 120;
    if (config?.email && !(isDesktopAdminView && isCoarseNetwork)) {
      hasSentInitialFixRef.current = true;
      sendEncuestadorHeartbeat(
        config.email,
        config.name,
        candidate.lat,
        candidate.lng,
        candidate.accuracy,
        { force: (forceHeartbeat || improvedSignificantly) && !isCoarseNetwork }
      );
    }
    return true;
  };

  const requestLocationPermission = async ({ showFeedback = false } = {}) => {
    if (!navigator.geolocation) {
      setGeoError('Su dispositivo o navegador no soporta geolocalización GPS.');
      if (showFeedback) {
        notify.error('Geolocalización no soportada', 'Este navegador no dispone de acceso a GPS.', { category: 'GEOLOCALIZACIÓN' });
      }
      return;
    }

    setGeoError(null);
    setCalibratingGPS(true);
    // Si el usuario pide recalibrar manualmente el GPS, liberar cualquier pin manual previo
    const currentPrev = userCoordsRef.current;
    const prevWithoutManualLock =
      showFeedback && currentPrev?.source === 'manual_pin' ? null : currentPrev;

    const res = await calibrateGPSDetailed({
      targetAccuracyMeters: 12,
      maxWaitMs: 9000,
      existingCoords: prevWithoutManualLock,
      ignoreExisting: showFeedback,
    });
    setCalibratingGPS(false);

    if (res.coords && isValidCoord(res.coords.lat, res.coords.lng)) {
      setGeoPermission('granted');
      setLiveTrackingActive(true);
      setShowLocationPrompt(false);
      // Si el usuario calibró explícitamente, aceptar la nueva lectura GPS (excepto si una red >150m intenta dañar un GNSS reciente <=35m)
      const shouldForce =
        showFeedback &&
        !(
          prevWithoutManualLock?.source === 'gnss' &&
          Number(prevWithoutManualLock.accuracy || 999) <= 35 &&
          res.coords.source === 'network' &&
          Number(res.coords.accuracy || 999) > 150
        );
      applyAcceptedCoords(res.coords, { forceHeartbeat: !res.fallbackUsed, forceAccept: shouldForce });

      if (showFeedback) {
        if (res.reusedExisting) {
          notify.info(
            'Ubicación actual mantenida',
            'No llegó una lectura satelital más precisa. Puede utilizar "Ajustar en Mapa" para fijar el punto exacto.',
            { category: 'GEOLOCALIZACIÓN' }
          );
        } else if (res.fallbackUsed || res.coords.source === 'network') {
          notify.info(
            'Ubicación aproximada por red',
            `Precisión estimada: ±${Math.round(res.coords.accuracy)} m (Wi-Fi/red). Use "Ajustar en Mapa" para fijar el punto exacto.`,
            { category: 'GEOLOCALIZACIÓN' }
          );
        } else {
          notify.success(
            'GPS satelital calibrado',
            `Precisión registrada: ±${Math.round(res.coords.accuracy)} m.`,
            { category: 'GEOLOCALIZACIÓN' }
          );
        }
      }
    } else if (res.errorCode === 1) {
      setGeoPermission('denied');
      setGeoError('Permiso de ubicación denegado. Habilite el GPS en el navegador o ubique el punto manualmente en el mapa.');
      if (showFeedback) {
        notify.warning(
          'Permiso de ubicación denegado',
          'Habilite el acceso a ubicación en el navegador o utilice "Ajustar en Mapa".',
          { category: 'GEOLOCALIZACIÓN' }
        );
      }
    } else if (res.anomalyDetected) {
      setGeoError('Señal Wi-Fi/VPN inconsistente descartada (ubicación en otro continente). Desactive Wi-Fi/VPN o use "Ajustar en Mapa".');
      if (showFeedback) {
        notify.warning(
          'Ubicación falsa por Wi-Fi/VPN descartada',
          'El dispositivo reportó una ubicación en otro continente (router Wi-Fi mal indexado o VPN activa). Desactive Wi-Fi/VPN para usar GPS satelital o utilice "Ajustar en Mapa".',
          { category: 'GEOLOCALIZACIÓN' }
        );
      }
    } else {
      setGeoError('El dispositivo no devolvió coordenadas GPS activas. Puede utilizar "Ajustar en Mapa".');
      if (showFeedback) {
        notify.warning(
          'Señal GPS no disponible',
          'No se obtuvo respuesta del sensor de ubicación. Puede marcar su posición exacta en "Ajustar en Mapa".',
          { category: 'GEOLOCALIZACIÓN' }
        );
      }
    }
  };

  const handleManualCoordsConfirm = (manualCoords) => {
    setShowLocationPicker(false);
    setLiveTrackingActive(true);
    setShowLocationPrompt(false);
    applyAcceptedCoords(
      {
        ...manualCoords,
        source: manualCoords.source || 'manual_pin',
        accuracy: manualCoords.accuracy || 1,
        timestamp: Date.now(),
      },
      { forceHeartbeat: true, forceAccept: true }
    );
    notify.success(
      'Ubicación exacta confirmada',
      `Coordenadas fijadas en ${Number(manualCoords.lat).toFixed(5)}, ${Number(manualCoords.lng).toFixed(5)}.`,
      { category: 'GEOLOCALIZACIÓN' }
    );
  };

  useEffect(() => {
    if (!config || !config.loggedIn) {
      hasSentInitialFixRef.current = false;
      return;
    }
    if (!navigator.geolocation) return;

    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' }).then((status) => {
        setGeoPermission(status.state);
        if (status.state === 'granted') {
          setLiveTrackingActive(true);
          requestLocationPermission();
        } else {
          setShowLocationPrompt(true);
        }
        status.onchange = () => {
          setGeoPermission(status.state);
          if (status.state === 'granted') {
            setLiveTrackingActive(true);
            setShowLocationPrompt(false);
            requestLocationPermission();
          }
        };
      }).catch(() => {
        setShowLocationPrompt(true);
      });
    } else {
      setShowLocationPrompt(true);
    }
  }, [config?.loggedIn, config?.email]);

  useEffect(() => {
    if (!liveTrackingActive || !config?.loggedIn || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nowMs = Date.now();
        const fixTs = pos.timestamp && pos.timestamp > 0 ? pos.timestamp : nowMs;
        // Ignorar lecturas antiguas que algunos navegadores emiten desde caché al iniciar watchPosition
        if (nowMs - fixTs > 25000 && userCoordsRef.current) return;
        const acc = Number(pos.coords.accuracy || 100);
        // Bloquear routers Wi-Fi mal indexados en otro continente / VPN y estimaciones IP >500m
        if (!isPlausibleForDeviceTimezone(pos.coords.longitude) || acc > MAX_ACCEPTABLE_ACCURACY_M) return;
        const candidate = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: acc,
          source: acc <= 85 ? 'gnss' : 'network',
          timestamp: fixTs,
        };
        applyAcceptedCoords(candidate);
      },
      () => { },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );

    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const cur = userCoordsRef.current;
      const isDesktopAdminView = config?.rol === 'admin' && !adminInFieldMode;
      const isCoarseNetwork = cur?.source === 'network' && Number(cur?.accuracy || 999) > 120;
      if (cur && isValidCoord(cur.lat, cur.lng) && config?.email && !(isDesktopAdminView && isCoarseNetwork)) {
        sendEncuestadorHeartbeat(config.email, config.name, cur.lat, cur.lng, cur.accuracy);
      }
    }, 20000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(intervalId);
    };
  }, [liveTrackingActive, config?.loggedIn, config?.email, config?.name, config?.rol, adminInFieldMode]);

  useEffect(() => {
    const on = () => {
      setIsOnline(true);
      syncPending();
      refreshFormSchema({ silent: true });
    };
    const off = () => setIsOnline(false);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        syncPending();
      }
    };

    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    document.addEventListener('visibilitychange', onVisible);

    const retryInterval = setInterval(() => {
      if (navigator.onLine) {
        syncPending();
      }
    }, 20000);

    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(retryInterval);
    };
  }, []);

  const persistConfig = (cfg) => {
    localStorage.setItem('ensing_session', JSON.stringify(cfg));
    localStorage.removeItem('campaign_config');
    setConfig(cfg);
  };

  const getAccurateGPS = async () => {
    const cur = userCoordsRef.current || userCoords;
    // Si el operador verificó explícitamente el punto en el mapa para esta captura, respetarlo al 100%
    if (cur?.source === 'manual_pin' && isValidCoord(cur.lat, cur.lng)) {
      return {
        lat: Number(cur.lat).toFixed(6),
        lng: Number(cur.lng).toFixed(6),
        accuracy: Math.round(Number(cur.accuracy || 1)),
        source: 'manual_pin',
      };
    }

    const best = await acquireHighAccuracyGPS({
      targetAccuracyMeters: 12,
      maxWaitMs: 7500,
      existingCoords: cur,
    });
    if (best && isValidCoord(best.lat, best.lng)) {
      applyAcceptedCoords(best, { forceHeartbeat: best.source === 'gnss' });
      return {
        lat: Number(best.lat).toFixed(6),
        lng: Number(best.lng).toFixed(6),
        accuracy: Math.round(Number(best.accuracy || 10)),
        source: best.source || 'gnss',
      };
    }
    return { lat: '', lng: '', accuracy: null, source: 'none' };
  };

  const setField = (k, v) => setFormData((prev) => ({ ...prev, [k]: v }));

  const setAnswer = (questionId, value) => {
    setFormData((prev) => ({
      ...prev,
      answers: { ...(prev.answers || {}), [questionId]: value },
    }));
  };

  const toggleMultiOption = (question, option) => {
    setFormData((prev) => {
      const current = Array.isArray(prev.answers?.[question.id]) ? [...prev.answers[question.id]] : [];
      if (current.includes(option)) {
        return { ...prev, answers: { ...(prev.answers || {}), [question.id]: current.filter((x) => x !== option) } };
      }
      if (question.maxSelect && current.length >= question.maxSelect) return prev;
      return { ...prev, answers: { ...(prev.answers || {}), [question.id]: [...current, option] } };
    });
  };

  const missingRequiredOnPage = (currentPage.questions || []).filter((q) => {
    if (!q.required) return false;
    const val = formData.answers?.[q.id];
    if (Array.isArray(val)) return val.length === 0;
    return val === undefined || val === null || String(val).trim() === '';
  });

  const canContinuePage = missingRequiredOnPage.length === 0;

  const handleNextFormStep = () => {
    if (!canContinuePage) return;
    if (!isLastFormPage) {
      setFormPageIdx(safePageIdx + 1);
      setTimeout(() => questionsScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 30);
    } else {
      setStep(2);
    }
  };

  const handlePrevFormStep = () => {
    if (step === 2) {
      setFormPageIdx(Math.max(0, formPages.length - 1));
      setStep(1);
    } else if (step === 1 && safePageIdx > 0) {
      setFormPageIdx(safePageIdx - 1);
      setTimeout(() => questionsScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 30);
    } else {
      setStep(0);
    }
  };

  const buildQuestionLabelsMap = () => {
    const map = {};
    activeQuestions.forEach((q) => { map[q.id] = q.label; });
    return map;
  };

  const inferPointReference = () => {
    if (formData.referencia?.trim()) return formData.referencia.trim();
    const firstTextQ = activeQuestions.find((q) => q.type === 'text' && formData.answers?.[q.id]?.trim());
    if (firstTextQ) return String(formData.answers[firstTextQ.id]).trim();
    if (formData.zona?.trim()) return `Punto · ${formData.zona.trim()}`;
    return `Punto #${surveys.length + 1}`;
  };

  const submitCapture = async (forcedStatus = null) => {
    if (saving) return;
    setSaving(true);

    try {
      if (navigator.vibrate) {
        try { navigator.vibrate([50, 30, 80]); } catch { }
      }

      const coords = await getAccurateGPS();
      const statusKey = forcedStatus || formData.status || 'seguimiento';
      const detectedZone = formData.zona?.trim() || (coords.lat && coords.lng ? autoDetectZone(coords.lat, coords.lng) || '' : '');

      let timestamp;
      try {
        timestamp = formData.fecha ? new Date(formData.fecha).toISOString() : new Date().toISOString();
      } catch {
        timestamp = new Date().toISOString();
      }

      const refLabel = forcedStatus
        ? (formData.referencia?.trim() || statusConfig[statusKey]?.label || 'Incidencia en Campo')
        : inferPointReference();

      const clientId = generateClientId();
      const onlineNow = navigator.onLine;

      const newRecord = {
        id: clientId,
        client_id: clientId,
        project_name: formConfig?.projectName || 'ENSING',
        referencia: refLabel,
        nombre: refLabel,
        zona: detectedZone,
        status: statusKey,
        resultado_voto: statusKey,
        tipo_visita: statusKey === 'ausente' || statusKey === 'no_aplica' ? statusKey : 'efectiva',
        answers: forcedStatus ? {} : { ...(formData.answers || {}) },
        question_labels: buildQuestionLabelsMap(),
        photo_url: formData.photo_url || '',
        observaciones: formData.observaciones?.trim() || '',
        encuestador: config?.name || 'Operador ENSING',
        lat: coords.lat ? parseFloat(coords.lat) : null,
        lng: coords.lng ? parseFloat(coords.lng) : null,
        gps_accuracy: coords.accuracy,
        gps_source: coords.source || 'gnss',
        hasCoords: Boolean(coords.lat && coords.lng),
        ts: timestamp,
        uploaded: false,
        _isUploading: onlineNow,
      };

      // 1. Guardar inmediatamente en IndexedDB ANTES de intentar red (cero pérdida en zonas sin señal)
      await savePendingSurvey({ ...newRecord, _isUploading: false });

      setLastSavedRecord(newRecord);
      setSurveys((prev) => [newRecord, ...prev.filter((s) => (s.client_id || s.id) !== clientId)]);
      setStep(3);

      // 2. Si hay señal, transmitir en segundo plano y limpiar de IndexedDB solo al confirmar HTTP 200
      if (onlineNow) {
        activeUploadsRef.current.add(clientId);
        uploadSurvey(newRecord, formConfigRef.current)
          .then(async (ok) => {
            if (ok) {
              await removePendingSurvey(clientId);
            }
            setSurveys((prev) =>
              prev.map((s) =>
                (s.client_id || s.id) === clientId ? { ...s, uploaded: !!ok, _isUploading: false } : s
              )
            );
            setLastSavedRecord((prev) =>
              prev && (prev.client_id || prev.id) === clientId
                ? { ...prev, uploaded: !!ok, _isUploading: false }
                : prev
            );
          })
          .catch(() => {
            setSurveys((prev) =>
              prev.map((s) =>
                (s.client_id || s.id) === clientId ? { ...s, uploaded: false, _isUploading: false } : s
              )
            );
            setLastSavedRecord((prev) =>
              prev && (prev.client_id || prev.id) === clientId
                ? { ...prev, uploaded: false, _isUploading: false }
                : prev
            );
          })
          .finally(() => {
            activeUploadsRef.current.delete(clientId);
          });
      }
    } catch (err) {
      console.error('Error guardando registro:', err);
      setStep(3);
    } finally {
      setSaving(false);
    }
  };

  const handleStartCapture = async () => {
    if (navigator.onLine) {
      refreshFormSchema({ silent: true });
    }
    // Liberar cualquier pin manual de una encuesta anterior para que la nueva captura tome la ubicación GPS real actual
    if (userCoordsRef.current?.source === 'manual_pin') {
      userCoordsRef.current = null;
      setUserCoords(null);
      requestLocationPermission();
    }
    const detectedZone = userCoordsRef.current ? autoDetectZone(userCoordsRef.current.lat, userCoordsRef.current.lng) || '' : '';
    setFormData({
      ...createBlankCapture(),
      zona: detectedZone,
    });
    setFormPageIdx(0);
    setStep(1);
  };

  const goHome = () => {
    setFormData(createBlankCapture());
    setFormPageIdx(0);
    setStep(0);
  };

  const exportDataCSV = () => {
    if (!surveys.length) {
      notify.info('Sin registros para exportar', 'Aún no existen capturas registradas para generar el archivo CSV.', { category: 'EXPORTACIÓN' });
      return;
    }
    const qCols = activeQuestions.map((q) => q.label);
    const headers = ['Fecha', 'Operador', 'Estado', 'Referencia', 'Zona', 'Latitud', 'Longitud', ...qCols, 'Evidencia Fotográfica', 'Observaciones'];
    const rows = surveys.map((r) => {
      const stLabel = statusConfig[r.status || r.resultado_voto]?.label || r.status || '';
      const qVals = activeQuestions.map((q) => formatAnswerValue(r.answers?.[q.id]));
      const photoTxt = r.photo_url
        ? (r.photo_url.startsWith('data:image/') ? 'Fotografía adjunta' : r.photo_url)
        : '';
      return [
        r.ts || r.created_at || '',
        r.encuestador || '',
        stLabel,
        r.referencia || r.nombre || '',
        r.zona || '',
        r.lat ?? '',
        r.lng ?? '',
        ...qVals,
        photoTxt,
        r.observaciones || '',
      ];
    });
    const csv = [headers, ...rows].map((row) => row.map((v) => JSON.stringify(v ?? '')).join(',')).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ENSING_datos_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const total = surveys.length;
  const pendingCount = surveys.filter((s) => !s.uploaded).length;
  const todayCt = countToday(surveys);
  const pctGoal = config ? Math.min(100, Math.round((todayCt / (config.goal || 20)) * 100)) : 0;
  const isInSurvey = step > 0 && step < 3;

  if (!config || !config.loggedIn) {
    return (
      <ThemeCtx.Provider value={t}>
        <div style={{ ...S.app, background: '#ffffff' }}>
          <AuthScreen onLogin={(cfg) => persistConfig(cfg)} />
        </div>
      </ThemeCtx.Provider>
    );
  }

  if (config?.rol === 'admin' && !adminInFieldMode) {
    return (
      <AdminDashboard
        user={config}
        formConfig={formConfig}
        onFormConfigChange={(updated) => setFormConfig(updated)}
        onLogout={() => {
          persistConfig({ ...config, loggedIn: false });
          setAdminInFieldMode(false);
        }}
        onSwitchToFieldView={() => {
          setAdminInFieldMode(true);
          setStep(0);
        }}
      />
    );
  }

  const renderDynamicQuestion = (q, index) => {
    const val = formData.answers?.[q.id];

    return (
      <div
        key={q.id}
        style={{
          background: '#ffffff',
          border: '1px solid #e4e4e7',
          borderRadius: 2,
          padding: '13px 14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 9 }}>
          <label style={{ fontSize: '0.82rem', fontWeight: 600, color: '#09090b', lineHeight: 1.38 }}>
            <span style={{ color: '#71717a', marginRight: 6, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{index + 1}.</span>
            {q.label}
            {q.required && <span style={{ color: '#09090b', marginLeft: 4, fontWeight: 800 }}>*</span>}
          </label>
          {q.type === 'multi_choice' && q.maxSelect && (
            <span
              style={{
                fontSize: '0.64rem',
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: 2,
                background: '#fafafa',
                color: '#09090b',
                border: '1px solid #d4d4d8',
                whiteSpace: 'nowrap',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {(Array.isArray(val) ? val.length : 0)} / {q.maxSelect}
            </span>
          )}
        </div>

        {q.type === 'text' && (
          <input
            type="text"
            style={S.inputPlain}
            placeholder={q.placeholder || 'Ingrese la respuesta...'}
            value={val || ''}
            onChange={(e) => setAnswer(q.id, e.target.value)}
          />
        )}

        {q.type === 'textarea' && (
          <textarea
            rows={3}
            style={{ ...S.inputPlain, height: 'auto', padding: '9px 12px', resize: 'vertical', lineHeight: 1.45 }}
            placeholder={q.placeholder || 'Escriba observaciones o detalle...'}
            value={val || ''}
            onChange={(e) => setAnswer(q.id, e.target.value)}
          />
        )}

        {q.type === 'number' && (
          <input
            type="number"
            style={S.inputPlain}
            placeholder={q.placeholder || '0'}
            value={val ?? ''}
            onChange={(e) => setAnswer(q.id, e.target.value)}
          />
        )}

        {q.type === 'date' && (
          <input
            type="date"
            style={S.inputPlain}
            value={val || ''}
            onChange={(e) => setAnswer(q.id, e.target.value)}
          />
        )}

        {q.type === 'photo' && (
          <PhotoCaptureField
            value={val || ''}
            onChange={(img) => setAnswer(q.id, img)}
            disabled={saving}
            compact
          />
        )}

        {q.type === 'yes_no' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {['Sí', 'No'].map((opt) => {
              const selected = val === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setAnswer(q.id, opt)}
                  style={{
                    height: 38,
                    borderRadius: 2,
                    border: `1px solid ${selected ? '#09090b' : '#d4d4d8'}`,
                    background: selected ? '#09090b' : '#ffffff',
                    color: selected ? '#ffffff' : '#27272a',
                    fontWeight: 600,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  {selected && <Check size={13} strokeWidth={3} />}
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>
        )}

        {q.type === 'scale' && (
          <div style={{ padding: '4px 0 2px' }}>
            <StarRating value={Number(val || 0)} onChange={(n) => setAnswer(q.id, n)} />
          </div>
        )}

        {q.type === 'single_choice' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {(q.options || []).map((opt) => {
              const selected = val === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setAnswer(q.id, opt)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '9px 11px',
                    borderRadius: 2,
                    border: `1px solid ${selected ? '#09090b' : '#e4e4e7'}`,
                    background: selected ? '#fafafa' : '#ffffff',
                    color: '#09090b',
                    fontSize: '0.8rem',
                    fontWeight: selected ? 600 : 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>{opt}</span>
                  <div
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: '50%',
                      border: `1.5px solid ${selected ? '#09090b' : '#d4d4d8'}`,
                      background: selected ? '#09090b' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {selected && <Check size={9} color="#ffffff" strokeWidth={3.5} />}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {q.type === 'multi_choice' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(q.options || []).map((opt) => {
              const list = Array.isArray(val) ? val : [];
              const selected = list.includes(opt);
              const maxReached = q.maxSelect && list.length >= q.maxSelect && !selected;
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={maxReached}
                  onClick={() => toggleMultiOption(q, opt)}
                  style={{
                    padding: '7px 10px',
                    borderRadius: 2,
                    border: `1px solid ${selected ? '#09090b' : '#d4d4d8'}`,
                    background: selected ? '#09090b' : '#ffffff',
                    color: selected ? '#ffffff' : maxReached ? '#a1a1aa' : '#27272a',
                    fontSize: '0.74rem',
                    fontWeight: selected ? 600 : 500,
                    cursor: maxReached ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    opacity: maxReached ? 0.55 : 1,
                  }}
                >
                  <div
                    style={{
                      width: 13,
                      height: 13,
                      borderRadius: 1,
                      border: `1px solid ${selected ? '#ffffff' : '#a1a1aa'}`,
                      background: selected ? '#ffffff' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {selected && <Check size={9} color="#09090b" strokeWidth={3.5} />}
                  </div>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderStep = () => {
    switch (step) {
      /* PORTADA OPERADOR ENSING */
      case 0:
        return (
          <motion.div key="s0" variants={pageVar} initial="hidden" animate="visible" exit="exit" style={S.hero}>
            {/* Encabezado de Marca Corporativo Blanco */}
            <div
              style={{
                width: '100%',
                background: '#ffffff',
                border: '1px solid #eaecf0',
                borderRadius: 6,
                padding: '20px 18px 16px',
                marginBottom: 10,
                textAlign: 'center',
              }}
            >
              <img
                src={BRAND.logo}
                onError={(e) => { e.currentTarget.src = BRAND.logoFallback; }}
                alt="ENSING"
                style={{ height: 48, width: 'auto', objectFit: 'contain', display: 'block', margin: '0 auto 12px' }}
              />

              <h1 style={{ fontSize: '0.98rem', fontWeight: 700, color: '#09090b', margin: '0 0 4px' }}>
                {formConfig?.projectName || 'Toma de Datos en Tiempo Real · ENSING'}
              </h1>
              <p style={{ fontSize: '0.73rem', color: '#71717a', margin: 0, lineHeight: 1.45 }}>
                {formConfig?.projectDescription || BRAND.tagline}
              </p>

              <div style={{ display: 'flex', justifyContent: 'center', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: '0.65rem',
                    fontWeight: 700,
                    letterSpacing: '0.05em',
                    textTransform: 'uppercase',
                    color: '#09090b',
                    background: '#fafafa',
                    border: '1px solid #d4d4d8',
                    padding: '3px 8px',
                    borderRadius: 2,
                  }}
                >
                  <ClipboardList size={10} />
                  {activeQuestions.length} {activeQuestions.length === 1 ? 'pregunta activa' : 'preguntas activas'}
                </span>
                <button
                  type="button"
                  onClick={() => refreshFormSchema()}
                  className="btn-secondary-hover"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: '0.65rem',
                    fontWeight: 600,
                    color: '#3f3f46',
                    background: '#ffffff',
                    border: '1px solid #d4d4d8',
                    padding: '3px 8px',
                    borderRadius: 2,
                    cursor: 'pointer',
                  }}
                >
                  <RefreshCw size={10} className={syncingForm ? 'spin' : ''} />
                  {syncingForm ? 'Sincronizando…' : 'Actualizar formulario'}
                </button>
                {offlineReady && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: '0.63rem',
                      fontWeight: 600,
                      color: '#52525b',
                      background: '#f9fafb',
                      border: '1px solid #e4e4e7',
                      padding: '3px 8px',
                      borderRadius: 2,
                    }}
                  >
                    <HardDrive size={10} />
                    Listo sin internet
                  </span>
                )}
              </div>
            </div>

            {/* Tarjeta de Operador */}
            <div
              style={{
                width: '100%',
                background: '#ffffff',
                border: '1px solid #e4e4e7',
                borderRadius: 2,
                padding: '12px 14px',
                marginBottom: 10,
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <span style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.09em' }}>
                  Operador Acreditado
                </span>
                <span style={{ fontSize: '0.62rem', fontWeight: 700, color: '#09090b', letterSpacing: '0.08em' }}>
                  ENSING
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#09090b', fontWeight: 700, fontSize: '0.88rem' }}>
                <User size={14} color="#09090b" />
                <span>{config?.name || 'Operador ENSING'}</span>
              </div>
              <div style={{ fontSize: '0.71rem', color: '#71717a', marginTop: 2 }}>
                {config?.email || 'operador@ensing.com'}
              </div>
            </div>

            {/* Estado GPS con indicador de precisión y ajuste en mapa */}
            {(() => {
              const gpsQuality = getAccuracyQuality(userCoords?.accuracy, userCoords?.source);
              return (
                <div
                  style={{
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: '11px 14px',
                    borderRadius: 2,
                    background: '#ffffff',
                    border: '1px solid #e4e4e7',
                    marginBottom: 10,
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      <div style={{ width: 7, height: 7, borderRadius: '50%', background: userCoords ? gpsQuality.color : '#a1a1aa', flexShrink: 0 }} />
                      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#09090b', fontFamily: userCoords ? 'monospace' : 'inherit', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {userCoords
                          ? `${Number(userCoords.lat).toFixed(5)}, ${Number(userCoords.lng).toFixed(5)}`
                          : 'Geolocalización GPS: Sin señal'}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: '0.6rem',
                        fontWeight: 700,
                        letterSpacing: '0.05em',
                        color: '#09090b',
                        background: '#fafafa',
                        border: '1px solid #d4d4d8',
                        padding: '2px 7px',
                        borderRadius: 2,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {userCoords ? gpsQuality.short : 'INACTIVO'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      disabled={calibratingGPS}
                      onClick={() => requestLocationPermission({ showFeedback: true })}
                      className="btn-secondary-hover"
                      style={{
                        flex: 1,
                        height: 36,
                        borderRadius: 4,
                        border: '1px solid #d4d4d8',
                        background: '#ffffff',
                        color: '#09090b',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                      }}
                    >
                      <Crosshair size={12} className={calibratingGPS ? 'spin' : ''} />
                      <span>{calibratingGPS ? 'Calibrando…' : 'Calibrar GPS'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLocationPicker(true)}
                      className="btn-secondary-hover"
                      style={{
                        flex: 1,
                        height: 36,
                        borderRadius: 4,
                        border: '1px solid #d4d4d8',
                        background: '#ffffff',
                        color: '#18181b',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                      }}
                    >
                      <MapPin size={12} />
                      <span>Ajustar en Mapa</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Avance Diario */}
            <div
              style={{
                width: '100%',
                background: '#ffffff',
                border: '1px solid #e4e4e7',
                borderRadius: 2,
                padding: '11px 14px',
                marginBottom: pendingCount > 0 ? 10 : 14,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 600, marginBottom: 7 }}>
                <span style={{ color: '#71717a' }}>Registros de hoy</span>
                <span style={{ color: '#09090b', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{todayCt} / {config?.goal || 20} ({pctGoal}%)</span>
              </div>
              <div style={{ height: 4, background: '#f4f4f5', borderRadius: 1, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${pctGoal}%`, background: '#09090b', borderRadius: 1, transition: 'width 0.4s ease' }} />
              </div>
            </div>

            {pendingCount > 0 && (
              <div
                style={{
                  width: '100%',
                  background: '#ffffff',
                  border: '1px solid #e4e4e7',
                  borderLeft: '2px solid #18181b',
                  borderRadius: 4,
                  padding: '10px 13px',
                  marginBottom: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  textAlign: 'left',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 700, color: '#18181b' }}>
                    <HardDrive size={13} />
                    <span>
                      {pendingCount} {pendingCount === 1 ? 'registro guardado en el teléfono' : 'registros guardados en el teléfono'}
                    </span>
                  </div>
                  <p style={{ margin: '2px 0 0', fontSize: '0.67rem', color: '#71717a', lineHeight: 1.35 }}>
                    {syncingQueue
                      ? `Subiendo ${syncProgress.done} de ${Math.max(syncProgress.total, pendingCount)} registros…`
                      : isOnline
                        ? 'Señal recuperada · Listo para sincronizar con ENSING.'
                        : 'Se subirán automáticamente al recuperar conexión.'}
                  </p>
                </div>
                {isOnline && (
                  <button
                    type="button"
                    disabled={syncingQueue}
                    onClick={() => syncPending({ manual: true })}
                    className="btn-secondary-hover"
                    style={{
                      flexShrink: 0,
                      height: 30,
                      padding: '0 10px',
                      borderRadius: 4,
                      border: '1px solid #18181b',
                      background: syncingQueue ? '#f4f4f5' : '#18181b',
                      color: syncingQueue ? '#71717a' : '#ffffff',
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      cursor: syncingQueue ? 'default' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <RefreshCw size={11} className={syncingQueue ? 'spin' : ''} />
                    <span>{syncingQueue ? 'Subiendo…' : 'Subir ahora'}</span>
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleStartCapture}
              className="btn-primary-hover"
              style={{
                width: '100%',
                height: 46,
                borderRadius: 2,
                border: '1px solid #09090b',
                background: '#09090b',
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '0.82rem',
                letterSpacing: '0.06em',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <FileText size={15} />
              <span>INICIAR TOMA DE DATOS</span>
            </button>

            <AndroidDownloadButton variant="full" style={{ marginTop: 9 }} />
          </motion.div>
        );

      /* PASO 1 · FORMULARIO DINÁMICO (CON SOPORTE MULTIPÁGINA) */
      case 1:
        return (
          <motion.div key={`s1-p${safePageIdx}`} variants={pageVar} initial="hidden" animate="visible" exit="exit" style={S.page}>
            <div style={S.pageHeader}>
              <div style={S.stepIcon}>
                <ClipboardList size={15} color="#18181b" />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <h2 style={{ ...S.pageTitle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {hasMultiPages
                      ? (currentPage.title || `Página ${safePageIdx + 1}`)
                      : 'Paso 1 · Captura de Datos'}
                  </h2>
                  {hasMultiPages && (
                    <span
                      style={{
                        fontSize: '0.62rem',
                        fontWeight: 700,
                        letterSpacing: '0.06em',
                        color: '#18181b',
                        background: '#ffffff',
                        border: '1px solid #e4e4e7',
                        borderRadius: 4,
                        padding: '2px 7px',
                        whiteSpace: 'nowrap',
                        fontVariantNumeric: 'tabular-nums',
                        flexShrink: 0,
                      }}
                    >
                      PÁG. {safePageIdx + 1} / {formPages.length}
                    </span>
                  )}
                </div>
                <p style={{ margin: '1px 0 0', fontSize: '0.71rem', color: '#71717a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {(hasMultiPages && currentPage.description) || formConfig?.projectName || 'Formulario activo ENSING'}
                </p>
              </div>
            </div>

            {/* Barra GPS de precisión y ajuste manual */}
            {(() => {
              const gpsQuality = getAccuracyQuality(userCoords?.accuracy, userCoords?.source);
              return (
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e4e4e7',
                    borderRadius: 2,
                    padding: '8px 11px',
                    marginBottom: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.7rem', fontWeight: 600, color: '#09090b' }}>
                      <Navigation size={11} color="#09090b" />
                      <span style={{ fontFamily: userCoords ? 'monospace' : 'inherit' }}>
                        {userCoords
                          ? `${Number(userCoords.lat).toFixed(5)}, ${Number(userCoords.lng).toFixed(5)}`
                          : 'Buscando señal satelital…'}
                      </span>
                      {userCoords && (
                        <span style={{ fontSize: '0.62rem', color: '#52525b', fontWeight: 600 }}>
                          ({gpsQuality.short})
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        disabled={calibratingGPS}
                        onClick={() => requestLocationPermission({ showFeedback: true })}
                        className="btn-secondary-hover"
                        style={{
                          background: '#ffffff',
                          border: '1px solid #d4d4d8',
                          borderRadius: 2,
                          padding: '3px 7px',
                          fontSize: '0.64rem',
                          fontWeight: 600,
                          color: '#09090b',
                          cursor: 'pointer',
                        }}
                      >
                        {calibratingGPS ? 'Calibrando…' : 'Calibrar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowLocationPicker(true)}
                        className="btn-secondary-hover"
                        style={{
                          background: '#ffffff',
                          border: '1px solid #d4d4d8',
                          borderRadius: 3,
                          padding: '3px 7px',
                          fontSize: '0.64rem',
                          fontWeight: 600,
                          color: '#18181b',
                          cursor: 'pointer',
                        }}
                      >
                        Ajustar Mapa
                      </button>
                    </div>
                  </div>
                  {gpsQuality.level === 'poor' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, padding: '5px 8px', background: '#fafafa', borderLeft: '2px solid #09090b', fontSize: '0.67rem', color: '#3f3f46', fontWeight: 500 }}>
                      <AlertTriangle size={11} color="#09090b" style={{ flexShrink: 0 }} />
                      <span>Señal aproximada (±{Math.round(userCoords.accuracy)}m). Pulse "Ajustar Mapa" para precisión exacta.</span>
                    </div>
                  )}
                </div>
              );
            })()}

            <div ref={questionsScrollRef} style={{ flex: 1, overflowY: 'auto', paddingRight: 4, display: 'flex', flexDirection: 'column', gap: 9 }} className="custom-scrollbar">
              {/* Identificación del Punto (solo en página 1 si el administrador la activa) */}
              {safePageIdx === 0 && formConfig?.showPointIdentity === true && (
                <div style={{ background: '#ffffff', border: '1px solid #e4e4e7', borderRadius: 4, padding: '12px 13px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#52525b', textTransform: 'uppercase', letterSpacing: '0.09em' }}>
                    Identificación del Punto y Fecha
                  </div>
                  <div className="field-id-grid">
                    <div>
                      <label style={S.miniLabel}>Referencia / Punto</label>
                      <input
                        type="text"
                        style={S.inputPlain}
                        placeholder="Ej. Cliente / Código"
                        value={formData.referencia}
                        onChange={(e) => setField('referencia', e.target.value)}
                      />
                    </div>
                    <div>
                      <label style={S.miniLabel}>Zona / Sector (Opcional)</label>
                      <input
                        type="text"
                        style={S.inputPlain}
                        placeholder="Ej. Zona Norte"
                        value={formData.zona}
                        onChange={(e) => setField('zona', e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label style={S.miniLabel}>Fecha y Hora</label>
                    <input
                      type="datetime-local"
                      style={S.inputPlain}
                      value={formData.fecha || getLocalDatetimeString()}
                      onChange={(e) => setField('fecha', e.target.value)}
                    />
                  </div>
                </div>
              )}

              {/* Preguntas dinámicas de la página actual */}
              {activeQuestions.length === 0 ? (
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px dashed #d4d4d8',
                    borderRadius: 4,
                    padding: '22px 16px',
                    textAlign: 'center',
                    color: '#71717a',
                    fontSize: '0.78rem',
                  }}
                >
                  Aún no hay preguntas configuradas. El administrador puede agregarlas desde el módulo <strong>Preguntas</strong>.
                </div>
              ) : (
                (currentPage.questions || []).map((q, idx) =>
                  renderDynamicQuestion(q, (currentPage.startIndex || 0) + idx)
                )
              )}

              {/* Evidencia Fotográfica (solo en última página si el administrador la activa) */}
              {isLastFormPage && formConfig?.showPhotoSection === true && (
                <div style={{ background: '#ffffff', border: '1px solid #e4e4e7', borderRadius: 4, padding: '12px 13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: '0.61rem', fontWeight: 700, color: '#52525b', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                      Evidencia Fotográfica (Opcional)
                    </span>
                    {formData.photo_url && (
                      <span style={{ fontSize: '0.62rem', fontWeight: 600, color: '#18181b' }}>Adjunta</span>
                    )}
                  </div>
                  <PhotoCaptureField
                    value={formData.photo_url || ''}
                    onChange={(img) => setField('photo_url', img)}
                    disabled={saving}
                    compact
                  />
                </div>
              )}

              {/* Incidencias rápidas (solo en página 1 si el administrador las activa) */}
              {safePageIdx === 0 && formConfig?.showQuickIncidence === true && (visibleStatusIds.has('ausente') || visibleStatusIds.has('no_aplica')) && (
                <div style={{ background: '#ffffff', border: '1px solid #e4e4e7', borderRadius: 2, padding: '11px 13px' }}>
                  <span style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.09em', display: 'block', marginBottom: 8, textAlign: 'center' }}>
                    Registro Rápido de Incidencia
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: visibleStatusIds.has('ausente') && visibleStatusIds.has('no_aplica') ? '1fr 1fr' : '1fr', gap: 8 }}>
                    {visibleStatusIds.has('ausente') && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => submitCapture('ausente')}
                        className="btn-secondary-hover"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 7,
                          height: 36,
                          borderRadius: 2,
                          border: '1px solid #d4d4d8',
                          background: '#ffffff',
                          color: '#09090b',
                          fontWeight: 600,
                          fontSize: '0.71rem',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: statusConfig.ausente?.color || '#ffffff', border: `1.5px solid ${statusConfig.ausente?.border || '#09090b'}`, flexShrink: 0 }} />
                        <span>{statusConfig.ausente?.label}</span>
                      </button>
                    )}
                    {visibleStatusIds.has('no_aplica') && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => submitCapture('no_aplica')}
                        className="btn-secondary-hover"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 7,
                          height: 36,
                          borderRadius: 4,
                          border: '1px solid #d4d4d8',
                          background: '#f9fafb',
                          color: '#18181b',
                          fontWeight: 600,
                          fontSize: '0.71rem',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: statusConfig.no_aplica?.color || '#71717a', border: '1.5px solid #52525b', flexShrink: 0 }} />
                        <span>{statusConfig.no_aplica?.label}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!canContinuePage}
              onClick={handleNextFormStep}
              className="btn-primary-hover"
              style={{
                width: '100%',
                height: 44,
                borderRadius: 4,
                border: `1px solid ${canContinuePage ? '#18181b' : '#e4e4e7'}`,
                background: canContinuePage ? '#18181b' : '#e4e4e7',
                color: canContinuePage ? '#ffffff' : '#a1a1aa',
                fontWeight: 600,
                fontSize: '0.8rem',
                letterSpacing: '0.04em',
                cursor: canContinuePage ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                marginTop: 10,
              }}
            >
              <span>
                {!isLastFormPage
                  ? `SIGUIENTE PÁGINA (${safePageIdx + 2} / ${formPages.length})`
                  : 'CONTINUAR A CLASIFICACIÓN'}
              </span>
              <ChevronRight size={15} strokeWidth={2.4} />
            </button>
            {!canContinuePage && (
              <p style={{ margin: '5px 0 0', fontSize: '0.69rem', color: '#52525b', textAlign: 'center', fontWeight: 500 }}>
                Complete {missingRequiredOnPage.length} {missingRequiredOnPage.length === 1 ? 'pregunta obligatoria' : 'preguntas obligatorias'} (*) en esta página para continuar.
              </p>
            )}
          </motion.div>
        );

      /* PASO FINAL · CLASIFICACIÓN Y ENVÍO */
      case 2:
        return (
          <motion.div key="s2" variants={pageVar} initial="hidden" animate="visible" exit="exit" style={S.page}>
            <div style={S.pageHeader}>
              <div style={S.stepIcon}>
                <Tag size={15} color="#18181b" />
              </div>
              <div>
                <h2 style={S.pageTitle}>Paso {totalFlowSteps} · Clasificación y Envío</h2>
                <p style={{ margin: 0, fontSize: '0.71rem', color: '#71717a' }}>
                  Seleccione el estado del punto para el registro en mapa
                </p>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }} className="custom-scrollbar">
              <div style={{ background: '#ffffff', border: '1px solid #e4e4e7', borderRadius: 2, padding: '13px 14px' }}>
                <span style={{ fontSize: '0.6rem', fontWeight: 700, color: '#52525b', textTransform: 'uppercase', letterSpacing: '0.09em', display: 'block', marginBottom: 10 }}>
                  Clasificación del Registro *
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {statusOptions.map((op) => {
                    const isSelected = formData.status === op.id;
                    return (
                      <div
                        key={op.id}
                        onClick={() => setField('status', op.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 11,
                          padding: '10px 12px',
                          borderRadius: 2,
                          background: isSelected ? '#fafafa' : '#ffffff',
                          border: `1px solid ${isSelected ? '#09090b' : '#e4e4e7'}`,
                          borderLeft: isSelected ? '2px solid #09090b' : '1px solid #e4e4e7',
                          cursor: 'pointer',
                        }}
                      >
                        <div
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            background: op.color,
                            border: `1.5px solid ${op.border}`,
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 600, fontSize: '0.82rem', color: '#09090b' }}>{op.label}</span>
                            <span
                              style={{
                                fontSize: '0.57rem',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: 2,
                                background: isSelected ? '#09090b' : '#f4f4f5',
                                color: isSelected ? '#ffffff' : '#71717a',
                                letterSpacing: '0.06em',
                              }}
                            >
                              {op.badgeText}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.69rem', color: '#71717a', display: 'block', marginTop: 2 }}>
                            {op.sublabel}
                          </span>
                        </div>
                        <div
                          style={{
                            width: 16,
                            height: 16,
                            borderRadius: '50%',
                            border: `1.5px solid ${isSelected ? '#09090b' : '#d4d4d8'}`,
                            background: isSelected ? '#09090b' : 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {isSelected && <Check size={9} color="#ffffff" strokeWidth={3.5} />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ background: '#ffffff', border: '1px solid #e4e4e7', borderRadius: 2, padding: '12px 14px' }}>
                <label style={S.miniLabel}>Observaciones de cierre (Opcional)</label>
                <input
                  style={S.inputPlain}
                  placeholder="Nota adicional o contexto relevante..."
                  value={formData.observaciones || ''}
                  onChange={(e) => setField('observaciones', e.target.value)}
                />
              </div>

              {(() => {
                const gpsQuality = getAccuracyQuality(userCoords?.accuracy, userCoords?.source);
                return (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                      padding: '9px 12px',
                      background: '#ffffff',
                      border: '1px solid #e4e4e7',
                      borderRadius: 4,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: userCoords ? gpsQuality.color : '#a1a1aa', flexShrink: 0 }} />
                        <span style={{ fontSize: '0.71rem', color: '#18181b', fontWeight: 600, fontFamily: userCoords ? 'monospace' : 'inherit' }}>
                          {userCoords
                            ? `${Number(userCoords.lat).toFixed(5)}, ${Number(userCoords.lng).toFixed(5)}`
                            : 'Obteniendo señal GPS…'}
                        </span>
                        {userCoords && (
                          <span style={{ fontSize: '0.62rem', color: '#52525b', fontWeight: 600 }}>
                            ({gpsQuality.short})
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button
                          type="button"
                          disabled={calibratingGPS}
                          onClick={() => requestLocationPermission({ showFeedback: true })}
                          className="btn-secondary-hover"
                          style={{
                            background: '#ffffff',
                            border: '1px solid #d4d4d8',
                            borderRadius: 3,
                            padding: '3px 7px',
                            fontSize: '0.64rem',
                            fontWeight: 600,
                            color: '#18181b',
                            cursor: 'pointer',
                          }}
                        >
                          {calibratingGPS ? 'Calibrando…' : 'Calibrar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowLocationPicker(true)}
                          className="btn-secondary-hover"
                          style={{
                            background: '#ffffff',
                            border: '1px solid #d4d4d8',
                            borderRadius: 3,
                            padding: '3px 7px',
                            fontSize: '0.64rem',
                            fontWeight: 600,
                            color: '#18181b',
                            cursor: 'pointer',
                          }}
                        >
                          Ajustar Mapa
                        </button>
                      </div>
                    </div>
                    {userCoords && gpsQuality.level === 'poor' && (
                      <div style={{ fontSize: '0.66rem', color: '#52525b', borderLeft: '2px solid #18181b', paddingLeft: 7 }}>
                        Lectura aproximada por red (±{Math.round(userCoords.accuracy)} m). Pulse <strong>Ajustar Mapa</strong> para fijar el punto exacto.
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <button
              type="button"
              onClick={() => submitCapture()}
              disabled={!formData.status || saving}
              className="btn-primary-hover"
              style={{
                width: '100%',
                height: 44,
                borderRadius: 2,
                border: `1px solid ${formData.status ? '#09090b' : '#e4e4e7'}`,
                background: formData.status ? '#09090b' : '#e4e4e7',
                color: formData.status ? '#ffffff' : '#a1a1aa',
                fontWeight: 600,
                fontSize: '0.81rem',
                letterSpacing: '0.05em',
                cursor: formData.status && !saving ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginTop: 10,
              }}
            >
              {saving ? (
                <>
                  <Zap size={14} /> {isOnline ? 'TRANSMITIENDO A ENSING…' : 'GUARDANDO EN DISPOSITIVO…'}
                </>
              ) : isOnline ? (
                <>
                  <Send size={14} strokeWidth={2.2} /> ENVIAR REGISTRO EN TIEMPO REAL
                </>
              ) : (
                <>
                  <HardDrive size={14} strokeWidth={2.2} /> GUARDAR EN DISPOSITIVO (SIN INTERNET)
                </>
              )}
            </button>
          </motion.div>
        );

      /* PASO 3 · CONFIRMACIÓN */
      case 3: {
        const rec =
          (lastSavedRecord &&
            surveys.find((s) => (s.client_id || s.id) === (lastSavedRecord.client_id || lastSavedRecord.id))) ||
          lastSavedRecord;
        const isUploaded = Boolean(rec?.uploaded);
        const isSendingNow = Boolean(rec?._isUploading) && isOnline;
        const stConf = statusConfig[rec?.status || 'seguimiento'];
        const answeredCount = Object.values(rec?.answers || {}).filter((v) =>
          Array.isArray(v) ? v.length > 0 : v !== '' && v !== null && v !== undefined
        ).length;

        return (
          <motion.div key="s3" variants={pageVar} initial="hidden" animate="visible" exit="exit" style={S.hero}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 6,
                background: '#ffffff',
                border: '1px solid #e4e4e7',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '10px auto 12px',
              }}
            >
              {isUploaded ? (
                <CheckCircle2 size={24} color="#18181b" strokeWidth={2} />
              ) : isSendingNow ? (
                <RefreshCw size={22} color="#18181b" className="spin" />
              ) : (
                <HardDrive size={22} color="#18181b" strokeWidth={2} />
              )}
            </div>

            <h1 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#09090b', margin: '0 0 4px' }}>
              {isUploaded
                ? 'Registro Sincronizado'
                : isSendingNow
                  ? 'Transmitiendo a ENSING…'
                  : 'Guardado en el Dispositivo'}
            </h1>
            <p style={{ fontSize: '0.74rem', color: '#71717a', margin: '0 0 16px', maxWidth: 330, textAlign: 'center', lineHeight: 1.45 }}>
              {isUploaded
                ? 'Los datos fueron transmitidos en tiempo real al centro de control ENSING.'
                : isSendingNow
                  ? 'Respaldado de forma segura en el teléfono mientras se confirma la recepción.'
                  : 'Sin señal de internet. Sus respuestas, fotos y GPS quedaron protegidos en el teléfono y se subirán automáticamente al recuperar conexión.'}
            </p>

            <div
              style={{
                width: '100%',
                background: '#ffffff',
                border: '1px solid #eaecf0',
                borderRadius: 6,
                padding: '14px 16px',
                marginBottom: 16,
                textAlign: 'left',
              }}
            >
              <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10, paddingBottom: 7, borderBottom: '1px solid #e4e4e7' }}>
                Comprobante de Captura · ENSING
              </div>

              <div style={S.receiptRow}>
                <span style={{ color: '#71717a' }}>Referencia</span>
                <strong style={{ color: '#09090b' }}>{rec?.referencia || 'Punto Registrado'}</strong>
              </div>

              {rec?.zona && (
                <div style={S.receiptRow}>
                  <span style={{ color: '#71717a' }}>Zona / Sector</span>
                  <strong style={{ color: '#27272a' }}>{rec.zona}</strong>
                </div>
              )}

              <div style={S.receiptRow}>
                <span style={{ color: '#71717a' }}>Clasificación</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, color: '#09090b' }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: stConf?.color, border: `1.5px solid ${stConf?.border}` }} />
                  {stConf?.label || rec?.status}
                </span>
              </div>

              <div style={S.receiptRow}>
                <span style={{ color: '#71717a' }}>Preguntas respondidas</span>
                <strong style={{ color: '#09090b', fontVariantNumeric: 'tabular-nums' }}>{answeredCount} / {activeQuestions.length}</strong>
              </div>

              <div style={S.receiptRow}>
                <span style={{ color: '#71717a' }}>Coordenadas GPS</span>
                <span style={{ fontFamily: 'monospace', fontSize: '0.72rem', color: '#3f3f46' }}>
                  {rec?.hasCoords ? `${Number(rec.lat).toFixed(5)}, ${Number(rec.lng).toFixed(5)}` : 'Sin señal GPS'}
                </span>
              </div>

              <div style={S.receiptRow}>
                <span style={{ color: '#71717a' }}>Estado de envío</span>
                <strong style={{ color: '#18181b', fontSize: '0.72rem' }}>
                  {isUploaded
                    ? 'Sincronizado en la nube'
                    : isSendingNow
                      ? 'Enviando…'
                      : 'Guardado local (pendiente de señal)'}
                </strong>
              </div>

              <div style={{ ...S.receiptRow, marginBottom: 0, paddingBottom: 0, borderBottom: 'none' }}>
                <span style={{ color: '#71717a' }}>Operador</span>
                <span style={{ color: '#09090b', fontWeight: 600 }}>{config?.name || 'Operador ENSING'}</span>
              </div>

              {(() => {
                const firstPhoto =
                  rec?.photo_url ||
                  Object.values(rec?.answers || {}).find((v) => isPhotoValue(v)) ||
                  '';
                if (!firstPhoto) return null;
                return (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #f4f4f5' }}>
                    <span style={{ display: 'block', fontSize: '0.62rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>
                      Fotografía registrada
                    </span>
                    <img
                      src={firstPhoto}
                      alt="Evidencia capturada"
                      style={{ width: '100%', maxHeight: 140, objectFit: 'cover', borderRadius: 4, border: '1px solid #e4e4e7', display: 'block' }}
                    />
                  </div>
                );
              })()}
            </div>

            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                onClick={handleStartCapture}
                className="btn-primary-hover"
                style={{
                  width: '100%',
                  height: 44,
                  borderRadius: 2,
                  border: '1px solid #09090b',
                  background: '#09090b',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: '0.81rem',
                  letterSpacing: '0.05em',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <FileText size={14} />
                <span>REGISTRAR NUEVO PUNTO</span>
              </button>

              <button
                type="button"
                onClick={goHome}
                className="btn-secondary-hover"
                style={{
                  width: '100%',
                  height: 38,
                  borderRadius: 2,
                  border: '1px solid #d4d4d8',
                  background: '#ffffff',
                  color: '#09090b',
                  fontWeight: 600,
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <RefreshCw size={12} />
                <span>Volver al Inicio</span>
              </button>

              <button
                type="button"
                onClick={exportDataCSV}
                className="btn-secondary-hover"
                style={{
                  width: '100%',
                  height: 36,
                  borderRadius: 2,
                  border: '1px solid #e4e4e7',
                  background: '#fafafa',
                  color: '#52525b',
                  fontWeight: 600,
                  fontSize: '0.73rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Download size={12} />
                <span>Exportar CSV ({total})</span>
              </button>
            </div>
          </motion.div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <ThemeCtx.Provider value={t}>
      <div style={{ ...S.app, background: '#f9fafb' }}>
        {adminInFieldMode && (
          <div
            style={{
              background: '#f9fafb',
              color: '#18181b',
              padding: '7px 14px',
              borderBottom: '1px solid #eaecf0',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.71rem',
              fontWeight: 600,
              zIndex: 1000,
              flexShrink: 0,
            }}
          >
            <span style={{ letterSpacing: '0.04em', textTransform: 'uppercase', color: '#52525b' }}>Modo Prueba · Operador</span>
            <button
              type="button"
              onClick={() => setAdminInFieldMode(false)}
              className="btn-secondary-hover"
              style={{
                background: '#ffffff',
                color: '#18181b',
                border: '1px solid #d4d4d8',
                borderRadius: 4,
                padding: '4px 10px',
                fontWeight: 600,
                fontSize: '0.68rem',
                cursor: 'pointer',
              }}
            >
              Volver al Centro de Control
            </button>
          </div>
        )}

        {/* Barra Institucional Superior Blanca (Móvil / Operador) */}
        <header
          style={{
            minHeight: 46,
            padding: 'calc(6px + env(safe-area-inset-top, 0px)) 14px 6px',
            background: '#ffffff',
            color: '#18181b',
            borderBottom: '1px solid #eaecf0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
            zIndex: 100,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img
              src={BRAND.symbol}
              onError={(e) => { e.currentTarget.src = BRAND.symbolFallback; }}
              alt="ENSING"
              style={{ width: 18, height: 18, objectFit: 'contain' }}
            />
            <span style={{ fontSize: '0.71rem', fontWeight: 700, letterSpacing: '0.13em', color: '#18181b' }}>
              ENSING · CAMPO
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: '0.62rem',
                fontWeight: 600,
                letterSpacing: '0.07em',
                color: '#52525b',
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: isOnline ? '#16a34a' : '#a1a1aa' }} />
              <span>{isOnline ? 'EN LÍNEA' : 'SIN SEÑAL'}</span>
              {pendingCount > 0 ? (
                <span style={{ color: '#18181b', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>· {pendingCount} pend.</span>
              ) : (
                total > 0 && <span style={{ color: '#71717a', fontVariantNumeric: 'tabular-nums' }}>· {total}</span>
              )}
            </span>

            <AndroidDownloadButton variant="header" compactMobile style={{ height: 28, padding: '0 8px', fontSize: '0.67rem' }} />

            <button
              type="button"
              onClick={() => setShowAdmin(true)}
              className="btn-secondary-hover"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 28,
                padding: '0 9px',
                borderRadius: 4,
                border: '1px solid #e4e4e7',
                background: '#ffffff',
                color: '#18181b',
                fontSize: '0.68rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Settings size={12} color="#52525b" />
              <span>Ajustes</span>
            </button>
          </div>
        </header>

        <AnimatePresence>
          {!isOnline && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              style={S.offlineBanner}
            >
              <WifiOff size={13} style={{ flexShrink: 0 }} />
              <span>
                Modo sin internet · Los registros y fotos se guardan en el dispositivo
                {pendingCount > 0 ? ` (${pendingCount} ${pendingCount === 1 ? 'pendiente' : 'pendientes'})` : ''}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {isOnline && (pendingCount > 0 || syncingQueue) && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              style={S.syncBanner}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                {syncingQueue ? (
                  <RefreshCw size={12} className="spin" style={{ flexShrink: 0 }} />
                ) : (
                  <CloudUpload size={13} style={{ flexShrink: 0 }} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {syncingQueue
                    ? `Sincronizando ${syncProgress.done}/${Math.max(syncProgress.total, pendingCount)} registros guardados…`
                    : `${pendingCount} ${pendingCount === 1 ? 'registro pendiente' : 'registros pendientes'} por subir`}
                </span>
              </div>
              {!syncingQueue && (
                <button
                  type="button"
                  onClick={() => syncPending({ manual: true })}
                  style={{
                    flexShrink: 0,
                    height: 24,
                    padding: '0 9px',
                    borderRadius: 4,
                    border: '1px solid #d4d4d8',
                    background: '#ffffff',
                    color: '#18181b',
                    fontSize: '0.66rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Sincronizar ahora
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Modal permiso GPS (estándar editorial monocromático) */}
        <AnimatePresence>
          {showLocationPrompt && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 9999,
                background: 'rgba(24, 24, 27, 0.34)',
                backdropFilter: 'blur(2px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20,
              }}
            >
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.14 }}
                style={{
                  background: '#ffffff',
                  border: '1px solid #e4e4e7',
                  borderRadius: 6,
                  padding: '22px 22px 20px',
                  maxWidth: 380,
                  width: '100%',
                  maxHeight: '90dvh',
                  overflowY: 'auto',
                  boxShadow: '0 18px 40px rgba(0, 0, 0, 0.12)',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontSize: '0.59rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 6 }}>
                  ENSING · Geolocalización
                </div>

                <h3 style={{ fontSize: '1.02rem', fontWeight: 700, color: '#09090b', margin: '0 0 8px' }}>
                  Activar Ubicación GPS
                </h3>

                <p style={{ fontSize: '0.78rem', color: '#52525b', lineHeight: 1.55, margin: '0 0 16px' }}>
                  El sistema corporativo de <strong style={{ color: '#09090b' }}>ENSING</strong> requiere señal de geolocalización para registrar cada captura con exactitud en el mapa en tiempo real.
                </p>

                {geoError && (
                  <div
                    style={{
                      background: '#fafafa',
                      border: '1px solid #e4e4e7',
                      borderLeft: '2px solid #09090b',
                      borderRadius: 2,
                      padding: '8px 11px',
                      fontSize: '0.73rem',
                      color: '#09090b',
                      marginBottom: 14,
                    }}
                  >
                    {geoError}
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <button
                    type="button"
                    onClick={() => requestLocationPermission({ showFeedback: true })}
                    className="btn-primary-hover"
                    style={{
                      height: 40,
                      borderRadius: 2,
                      border: '1px solid #09090b',
                      background: '#09090b',
                      color: '#ffffff',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      letterSpacing: '0.03em',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                    }}
                  >
                    <Navigation size={13} />
                    <span>Permitir y Activar GPS</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowLocationPrompt(false);
                      setShowLocationPicker(true);
                    }}
                    className="btn-secondary-hover"
                    style={{
                      height: 36,
                      borderRadius: 2,
                      border: '1px solid #d4d4d8',
                      background: '#ffffff',
                      color: '#09090b',
                      fontSize: '0.76rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    <MapPin size={13} />
                    <span>Ubicar manualmente en el mapa</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowLocationPrompt(false)}
                    style={{
                      height: 32,
                      borderRadius: 2,
                      border: 'none',
                      background: 'transparent',
                      color: '#71717a',
                      fontSize: '0.72rem',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Continuar sin GPS por ahora
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
          <AnimatePresence mode="wait">{renderStep()}</AnimatePresence>
        </div>

        {/* Footer durante captura */}
        <AnimatePresence>
          {isInSurvey && (
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ duration: 0.16 }}
              style={S.footer}
            >
              <div style={S.progressTrack}>
                <motion.div
                  animate={{ width: `${(currentFlowStep / Math.max(1, totalFlowSteps)) * 100}%` }}
                  transition={{ duration: 0.35 }}
                  style={S.progressFill}
                />
              </div>
              <div style={S.footerRow}>
                <button type="button" onClick={handlePrevFormStep} style={S.btnBack} className="btn-back-hover">
                  <ArrowLeft size={13} strokeWidth={2.4} /> {step === 1 && safePageIdx > 0 ? 'Página anterior' : 'Atrás'}
                </button>
                <StepDots current={currentFlowStep} total={totalFlowSteps} />
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', color: '#09090b' }}>
                  <img
                    src={BRAND.symbol}
                    onError={(e) => { e.currentTarget.src = BRAND.symbolFallback; }}
                    alt=""
                    style={{ width: 13, height: 13, objectFit: 'contain' }}
                  />
                  ENSING
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showAdmin && (
            <AdminPanel
              surveys={surveys}
              config={config}
              formConfig={formConfig}
              isOnline={isOnline}
              syncingQueue={syncingQueue}
              syncProgress={syncProgress}
              onClose={() => setShowAdmin(false)}
              onExport={exportDataCSV}
              onClearAll={() => {
                clearOfflineRecentCache();
                setSurveys((prev) => prev.filter((s) => !s.uploaded));
                notify.info(
                  'Historial local limpiado',
                  'Se limpió el historial ya sincronizado. Los registros pendientes sin subir permanecen protegidos.',
                  { category: 'ALMACENAMIENTO' }
                );
              }}
              onUpdateConfig={persistConfig}
              onSyncPending={() => syncPending({ manual: true })}
              onRefreshForm={() => refreshFormSchema()}
              onLogout={() => persistConfig({ ...config, loggedIn: false })}
              theme={t}
            />
          )}
        </AnimatePresence>

        {showLocationPicker && (
          <LocationPickerModal
            initialCoords={userCoords}
            onConfirm={handleManualCoordsConfirm}
            onClose={() => setShowLocationPicker(false)}
          />
        )}
      </div>
    </ThemeCtx.Provider>
  );
}

const S = {
  app: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    position: 'relative',
    height: '100%',
    overflow: 'hidden',
    background: '#f9fafb',
  },
  offlineBanner: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    fontSize: '0.7rem',
    fontWeight: 600,
    padding: '7px 14px',
    background: '#f4f4f5',
    borderBottom: '1px solid #e4e4e7',
    color: '#18181b',
    flexShrink: 0,
    textAlign: 'center',
  },
  syncBanner: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    fontSize: '0.7rem',
    fontWeight: 600,
    padding: '7px 14px',
    background: '#ffffff',
    borderBottom: '1px solid #e4e4e7',
    borderLeft: '2px solid #18181b',
    color: '#18181b',
    flexShrink: 0,
  },
  hero: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'flex-start',
    flex: 1,
    padding: '16px 14px calc(24px + env(safe-area-inset-bottom, 0px))',
    textAlign: 'center',
    position: 'relative',
    overflowY: 'auto',
    background: '#f9fafb',
  },
  page: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    padding: '12px 14px 12px',
    overflow: 'hidden',
    background: '#f9fafb',
  },
  pageHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    marginBottom: 11,
  },
  stepIcon: {
    width: 32,
    height: 32,
    borderRadius: 4,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    background: '#ffffff',
    border: '1px solid #e4e4e7',
  },
  pageTitle: {
    fontWeight: 700,
    fontSize: '0.98rem',
    margin: 0,
    color: '#09090b',
  },
  miniLabel: {
    display: 'block',
    fontSize: '0.61rem',
    fontWeight: 700,
    color: '#52525b',
    marginBottom: 5,
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
  },
  inputPlain: {
    width: '100%',
    height: 38,
    padding: '0 11px',
    borderRadius: 2,
    fontSize: '0.82rem',
    outline: 'none',
    fontFamily: 'inherit',
    boxSizing: 'border-box',
    display: 'block',
    border: '1px solid #d4d4d8',
    background: '#ffffff',
    color: '#09090b',
  },
  receiptRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    fontSize: '0.76rem',
    marginBottom: 7,
    paddingBottom: 7,
    borderBottom: '1px solid #f4f4f5',
  },
  footer: {
    padding: '10px 16px calc(12px + env(safe-area-inset-bottom, 0px))',
    background: '#ffffff',
    borderTop: '1px solid #e4e4e7',
  },
  progressTrack: {
    height: 2,
    borderRadius: 1,
    overflow: 'hidden',
    marginBottom: 9,
    background: '#e4e4e7',
  },
  progressFill: {
    height: '100%',
    background: '#09090b',
    borderRadius: 1,
  },
  footerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  btnBack: {
    display: 'flex',
    alignItems: 'center',
    gap: 5,
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: '0.07em',
    textTransform: 'uppercase',
    padding: '5px 0',
    color: '#52525b',
  },
};
