import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  MapPin, Users, BarChart3, RefreshCw, LogOut, Filter,
  UserPlus, Eye, EyeOff, Clock, Navigation, Home, X, Search,
  Layers, Compass, Upload, FileSpreadsheet,
  Trash2, Sliders, Crosshair, Map as MapIcon, Menu, Camera, Download,
  PanelLeftClose, PanelLeftOpen, Calendar, RotateCcw, Tag, Pencil
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import L from 'leaflet';

import {
  BRAND,
  getStatusConfig,
  getClassificationsList,
  normalizeStatusKey,
  getRealQuestions,
} from '../constants';
import {
  fetchCloudSurveys,
  fetchNewCloudSurveysSince,
  fetchEncuestadoresList,
  registerEncuestadorCloud,
  fetchLiveEncuestadoresLocations,
  deleteSurveyCloud,
  updateSurveyCloud,
  deleteEncuestadorCloud,
  saveFormConfigCloud,
  fetchFormConfigCloud,
} from '../services/supabase';
import { getStoredCustomGeoJSON } from '../services/geoUtils';
import {
  getAccuracyQuality,
  calibrateGPSDetailed,
  haversineMeters,
  isPlausibleForDeviceTimezone,
  MAX_ACCEPTABLE_ACCURACY_M,
} from '../services/gpsEngine';
import { isPhotoValue } from '../services/photoUtils';
import { saveAdminSurveysCache, getAdminSurveysCache } from '../services/offlineStore';
import { exportSurveysToExcel } from '../services/excelExport';
import { FormBuilder } from './FormBuilder';
import { AndroidDownloadButton } from './AndroidDownloadButton';
import { EditSurveyModal } from './EditSurveyModal';
import { notify, confirmAction } from './NotifyProvider';

const DEFAULT_OPEN_CENTER = [-1.8312, -78.1834];
const DEFAULT_OPEN_ZOOM = 6;

const StatusDot = ({ conf, size = 8 }) => (
  <span
    aria-hidden="true"
    style={{
      display: 'inline-block',
      width: size,
      height: size,
      borderRadius: '50%',
      flexShrink: 0,
      background: conf?.color || '#737373',
      border: `1.5px solid ${conf?.border || '#404040'}`,
    }}
  />
);

const formatAnswerText = (val) => {
  if (Array.isArray(val)) return val.join(', ');
  if (val === null || val === undefined || val === '') return '';
  if (isPhotoValue(val)) return 'Fotografía adjunta';
  return String(val);
};

const toLocalYMD = (dateLike) => {
  if (!dateLike) return '';
  const str = String(dateLike).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getSurveyMapLabel = (survey, fieldKey, statusConfig) => {
  if (!survey || !fieldKey || fieldKey === 'none') return '';
  let raw = '';
  if (fieldKey === 'sys_referencia') {
    raw = survey.referencia || survey.nombre || '';
  } else if (fieldKey === 'sys_status') {
    const stKey = normalizeStatusKey(survey.status || survey.resultado_voto);
    raw = statusConfig?.[stKey]?.label || stKey || '';
  } else if (fieldKey === 'sys_operator') {
    raw = survey.encuestador || '';
  } else if (fieldKey === 'sys_zona') {
    raw = survey.zona || '';
  } else if (fieldKey.startsWith('q:')) {
    const qId = fieldKey.slice(2);
    const val = survey.answers?.[qId];
    if (isPhotoValue(val)) return '';
    raw = formatAnswerText(val);
  }
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return clean.length > 28 ? `${clean.slice(0, 27)}…` : clean;
};

export function AdminDashboard({ user, formConfig, onFormConfigChange, onLogout, onSwitchToFieldView }) {
  const [activeTab, setActiveTab] = useState('map'); // 'map' | 'builder' | 'stats' | 'users'
  const [surveys, setSurveys] = useState([]);
  const [encuestadores, setEncuestadores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const isFetchingRef = useRef(false);
  const latestCreatedAtRef = useRef(null);

  // Filtros mapa
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterEncuestador, setFilterEncuestador] = useState('all');
  const [mapLabelField, setMapLabelField] = useState(() => {
    try {
      return localStorage.getItem('ensing_map_label_field') || 'none';
    } catch {
      return 'none';
    }
  });
  const [selectedPoint, setSelectedPoint] = useState(null);

  // Filtros tabla (lista dinámica de todos los campos y preguntas)
  const [tableSearch, setTableSearch] = useState('');
  const [activeFilters, setActiveFilters] = useState({});
  const [selectedFilterField, setSelectedFilterField] = useState('');

  // Modal usuario
  const [showUserModal, setShowUserModal] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState('encuestador');
  const [userModalStatus, setUserModalStatus] = useState(null);

  // Referencias Leaflet
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);
  const encuestadoresLayerRef = useRef(null);
  const tileLayerRef = useRef(null);
  const geojsonLayerRef = useRef(null);
  const accuracyCircleRef = useRef(null);
  const adminLocationLayerRef = useRef(null);
  const fileInputRef = useRef(null);
  const initialFittedRef = useRef(false);

  const [liveEncuestadores, setLiveEncuestadores] = useState([]);
  const [showEncuestadores, setShowEncuestadores] = useState(true);
  const [mapStyle, setMapStyle] = useState('satellite'); // 'satellite' | 'google' | 'osm'
  const [customGeoJSON, setCustomGeoJSON] = useState(() => getStoredCustomGeoJSON());
  const [showGeoJSON, setShowGeoJSON] = useState(true);
  const [showLegendOverlay, setShowLegendOverlay] = useState(
    () => formConfig?.showMapLegend !== false && (typeof window === 'undefined' || window.innerWidth > 640)
  );
  const [openClassificationsInBuilder, setOpenClassificationsInBuilder] = useState(false);
  const [editingSurvey, setEditingSurvey] = useState(null);
  const [deletingSurveyId, setDeletingSurveyId] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('ensing_sidebar_open');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [previewPhoto, setPreviewPhoto] = useState(null);

  const toggleDesktopSidebar = () => {
    setDesktopSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ensing_sidebar_open', String(next));
      } catch { }
      return next;
    });
  };

  useEffect(() => {
    const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 640;
    setShowLegendOverlay(formConfig?.showMapLegend !== false && !isNarrow);
  }, [formConfig?.showMapLegend]);

  const statusConfig = useMemo(() => getStatusConfig(formConfig), [formConfig]);
  const visibleClassifications = useMemo(
    () => getClassificationsList(formConfig, { includeHidden: false }),
    [formConfig]
  );
  const allClassifications = useMemo(
    () => getClassificationsList(formConfig, { includeHidden: true }),
    [formConfig]
  );
  const activeQuestions = useMemo(
    () => getRealQuestions(formConfig?.questions),
    [formConfig?.questions]
  );

  const mapLabelableQuestions = useMemo(
    () => activeQuestions.filter((q) => q.type !== 'photo'),
    [activeQuestions]
  );

  const handleMapLabelFieldChange = (nextKey) => {
    setMapLabelField(nextKey);
    try {
      localStorage.setItem('ensing_map_label_field', nextKey);
    } catch { }
  };

  useEffect(() => {
    if (!mapLabelField || mapLabelField === 'none' || mapLabelField.startsWith('sys_')) return;
    if (mapLabelField.startsWith('q:')) {
      const qId = mapLabelField.slice(2);
      const exists = mapLabelableQuestions.some((q) => q.id === qId);
      if (!exists) {
        handleMapLabelFieldChange('none');
      }
    }
  }, [mapLabelableQuestions, mapLabelField]);

  const dedupAndSortSurveys = (list = []) => {
    const seen = new Set();
    const unique = [];
    list.forEach((s) => {
      if (!s) return;
      const key = s.client_id
        ? `cid_${s.client_id}`
        : s.id
          ? String(s.id)
          : `${s.encuestador}_${s.ts}_${s.referencia}`;
      if (seen.has(key)) return;
      seen.add(key);
      unique.push({
        ...s,
        status: normalizeStatusKey(s.status || s.resultado_voto),
      });
    });
    return unique.sort(
      (a, b) =>
        new Date(b.created_at || b.ts || 0).getTime() -
        new Date(a.created_at || a.ts || 0).getTime()
    );
  };

  const loadData = async ({ silent = false, includeMeta = false } = {}) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    if (!silent) {
      setLoading(true);
      setLoadProgress(null);
    }

    try {
      // Sondeo silencioso incremental: solo descarga registros nuevos creados después del más reciente (<5 KB)
      if (silent && latestCreatedAtRef.current) {
        const tasks = [fetchNewCloudSurveysSince(latestCreatedAtRef.current)];
        if (includeMeta) {
          tasks.push(fetchEncuestadoresList(), fetchFormConfigCloud());
        }
        const [newRows, encList, cloudForm] = await Promise.all(tasks);

        if (cloudForm && onFormConfigChange) {
          onFormConfigChange(cloudForm);
        }
        if (Array.isArray(newRows) && newRows.length > 0) {
          setSurveys((prev) => {
            const merged = dedupAndSortSurveys([...newRows, ...prev]);
            const newest = merged.find((r) => r.created_at)?.created_at;
            if (newest) latestCreatedAtRef.current = newest;
            saveAdminSurveysCache(merged);
            return merged;
          });
        }
        if (encList) setEncuestadores(encList);
        setLastUpdated(new Date());
        return;
      }

      // Carga completa paginada con entrega progresiva (evita timeout 57014 con cientos de fotos)
      const [cloudSurveys, encList, cloudForm] = await Promise.all([
        fetchCloudSurveys({
          pageSize: 20,
          concurrency: 3,
          onProgress: ({ loaded, total, records }) => {
            setLoadProgress({ loaded, total });
            if (Array.isArray(records) && records.length > 0) {
              setSurveys((prev) => dedupAndSortSurveys(prev.length > records.length ? [...records, ...prev] : records));
            }
          },
        }),
        fetchEncuestadoresList(),
        fetchFormConfigCloud(),
      ]);

      if (cloudForm && onFormConfigChange) {
        onFormConfigChange(cloudForm);
      }

      if (Array.isArray(cloudSurveys)) {
        const unique = dedupAndSortSurveys(cloudSurveys);
        setSurveys(unique);
        saveAdminSurveysCache(unique);
        const newest = unique.find((r) => r.created_at)?.created_at || null;
        latestCreatedAtRef.current = newest;
      } else if (!silent) {
        // Nunca borrar los registros ya cargados en pantalla ante un corte temporal de red
        notify.warning(
          'Conexión lenta con la base de datos',
          'No se pudieron actualizar todos los registros ahora. Pulse "Actualizar" nuevamente en unos segundos.',
          { category: 'BASE DE DATOS' }
        );
      }

      if (encList) setEncuestadores(encList);
      setLastUpdated(new Date());
    } finally {
      isFetchingRef.current = false;
      if (!silent) {
        setLoading(false);
        setLoadProgress(null);
      }
    }
  };

  useEffect(() => {
    let active = true;
    document.body.classList.add('admin-view');

    const initAdmin = async () => {
      // 1. Hidratar al instante desde caché local IndexedDB para evitar re-descargar toda la tabla en cada recarga
      const cached = await getAdminSurveysCache();
      if (!active) return;

      if (cached?.records?.length > 0) {
        const uniqueCached = dedupAndSortSurveys(cached.records);
        setSurveys(uniqueCached);
        const newest = uniqueCached.find((r) => r.created_at)?.created_at || null;
        latestCreatedAtRef.current = newest;
        setLoading(false);
        // 2. Traer solo registros nuevos desde el último guardado + metadatos de equipo/formulario
        loadData({ silent: true, includeMeta: true });
      } else {
        loadData();
      }
    };

    initAdmin();

    // Sondeo incremental liviano cada 25 s (pausado automáticamente si la pestaña no está visible)
    const bgSync = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadData({ silent: true, includeMeta: false });
    }, 25000);

    const onVisChange = () => {
      if (!document.hidden && latestCreatedAtRef.current) {
        loadData({ silent: true, includeMeta: false });
      }
    };
    document.addEventListener('visibilitychange', onVisChange);

    return () => {
      active = false;
      clearInterval(bgSync);
      document.removeEventListener('visibilitychange', onVisChange);
      document.body.classList.remove('admin-view');
    };
  }, []);

  const handleSaveFormConfig = async (nextConfig) => {
    const res = await saveFormConfigCloud(nextConfig);
    if (res?.config && onFormConfigChange) {
      onFormConfigChange(res.config);
    }
    return res;
  };

  const clearAccuracyCircle = () => {
    if (accuracyCircleRef.current && mapInstanceRef.current) {
      mapInstanceRef.current.removeLayer(accuracyCircleRef.current);
      accuracyCircleRef.current = null;
    }
  };

  const handleCloseDetail = () => {
    setSelectedPoint(null);
    clearAccuracyCircle();
  };

  // Capas 100% operativas sin API Key (Satélite Google HD, Mapa Google Corporativo y OpenStreetMap)
  const applyTileLayer = (map, style) => {
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    if (style === 'satellite') {
      tileLayerRef.current = L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
        attribution: '&copy; Google Satélite HD',
        maxZoom: 22,
        maxNativeZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      }).addTo(map);
    } else if (style === 'google') {
      tileLayerRef.current = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        attribution: '&copy; Google Maps',
        maxZoom: 22,
        maxNativeZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      }).addTo(map);
    } else {
      tileLayerRef.current = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);
    }
  };

  // Inicializar Leaflet Map
  useEffect(() => {
    if (mapContainerRef.current && !mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        zoomControl: false,
        maxZoom: 22,
      }).setView(DEFAULT_OPEN_CENTER, DEFAULT_OPEN_ZOOM);

      applyTileLayer(map, mapStyle);
      L.control.zoom({ position: 'bottomright' }).addTo(map);

      mapInstanceRef.current = map;
      markersLayerRef.current = L.layerGroup().addTo(map);
      encuestadoresLayerRef.current = L.layerGroup().addTo(map);
      adminLocationLayerRef.current = L.layerGroup().addTo(map);

      map.on('click', () => {
        setSelectedPoint(null);
        if (accuracyCircleRef.current) {
          map.removeLayer(accuracyCircleRef.current);
          accuracyCircleRef.current = null;
        }
      });

      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!initialFittedRef.current && mapInstanceRef.current) {
              const zoom = pos.coords.accuracy && pos.coords.accuracy <= 60 ? 17 : 15;
              mapInstanceRef.current.setView([pos.coords.latitude, pos.coords.longitude], zoom);
            }
          },
          () => { },
          { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
        );
      }
    }

    if (activeTab === 'map' && mapInstanceRef.current) {
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 60);
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 260);
    }
  }, [activeTab]);

  useEffect(() => {
    const onResize = () => {
      if (mapInstanceRef.current) {
        setTimeout(() => mapInstanceRef.current?.invalidateSize(), 80);
      }
      if (window.innerWidth > 900) {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const t1 = setTimeout(() => mapInstanceRef.current?.invalidateSize(), 60);
    const t2 = setTimeout(() => mapInstanceRef.current?.invalidateSize(), 260);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [desktopSidebarOpen]);

  useEffect(() => {
    if (mapInstanceRef.current) {
      applyTileLayer(mapInstanceRef.current, mapStyle);
    }
  }, [mapStyle]);

  // Capa GeoJSON opcional cargada por el usuario
  useEffect(() => {
    if (!mapInstanceRef.current) return;

    if (geojsonLayerRef.current) {
      mapInstanceRef.current.removeLayer(geojsonLayerRef.current);
      geojsonLayerRef.current = null;
    }

    if (showGeoJSON && customGeoJSON?.features?.length > 0) {
      const geoLayer = L.geoJSON(customGeoJSON, {
        style: () => ({
          color: '#0a0a0a',
          weight: 2,
          opacity: 0.9,
          fillColor: '#171717',
          fillOpacity: 0.08,
        }),
        onEachFeature: (feature, layer) => {
          const p = feature.properties || {};
          const zoneLabel = p.zona || p.sector || p.nombre || p.name || p.codigo || p.man || 'Zona GeoJSON';

          layer.bindTooltip(
            `<div style="font-size:11px;padding:2px 4px;"><strong style="color:#0a0a0a;">${zoneLabel}</strong></div>`,
            { sticky: true }
          );

          layer.on({
            mouseover: (e) => {
              e.target.setStyle({ color: '#000000', weight: 3, fillOpacity: 0.18 });
              e.target.bringToFront();
            },
            mouseout: (e) => geoLayer.resetStyle(e.target),
            click: (e) => {
              const bounds = e.target.getBounds();
              if (bounds.isValid()) {
                mapInstanceRef.current?.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
              }
            },
          });
        },
      }).addTo(mapInstanceRef.current);

      geojsonLayerRef.current = geoLayer;
    }
  }, [showGeoJSON, customGeoJSON, activeTab]);

  const handleGeoJSONUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target?.result);
        if (parsed?.type === 'FeatureCollection' && Array.isArray(parsed?.features)) {
          setCustomGeoJSON(parsed);
          setShowGeoJSON(true);
          try {
            localStorage.setItem('ensing_custom_geojson', JSON.stringify(parsed));
          } catch { }
          setTimeout(() => {
            if (geojsonLayerRef.current && mapInstanceRef.current) {
              const b = geojsonLayerRef.current.getBounds();
              if (b.isValid()) mapInstanceRef.current.fitBounds(b, { padding: [30, 30] });
            }
          }, 120);
          notify.success('Capa GeoJSON cargada', `Se incorporaron ${parsed.features.length} polígonos al mapa.`, { category: 'CARTOGRAFÍA' });
        } else {
          notify.error('Formato GeoJSON no válido', 'El archivo debe contener un objeto FeatureCollection con polígonos válidos.', { category: 'CARTOGRAFÍA' });
        }
      } catch (err) {
        notify.error('Error de lectura GeoJSON', err.message || 'No fue posible leer el archivo seleccionado.', { category: 'CARTOGRAFÍA' });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRemoveGeoJSON = () => {
    setCustomGeoJSON(null);
    localStorage.removeItem('ensing_custom_geojson');
    if (geojsonLayerRef.current && mapInstanceRef.current) {
      mapInstanceRef.current.removeLayer(geojsonLayerRef.current);
      geojsonLayerRef.current = null;
    }
  };

  const handleLocateAdmin = async () => {
    if (!mapInstanceRef.current) return;
    const res = await calibrateGPSDetailed({ targetAccuracyMeters: 15, maxWaitMs: 9000, ignoreExisting: true });
    if (res.coords) {
      const { lat, lng, accuracy, source } = res.coords;
      const isApproxNetwork = res.fallbackUsed || source === 'network' || Number(accuracy || 0) > 100;
      const zoom = Number(accuracy || 999) <= 35 ? 19 : Number(accuracy || 999) <= 100 ? 17 : 15;

      if (adminLocationLayerRef.current) {
        adminLocationLayerRef.current.clearLayers();
        if (accuracy && accuracy > 15) {
          L.circle([lat, lng], {
            radius: Math.min(accuracy, 1500),
            color: '#18181b',
            weight: 1.2,
            dashArray: '4 4',
            fillColor: '#18181b',
            fillOpacity: 0.08,
          }).addTo(adminLocationLayerRef.current);
        }
        const myPin = L.divIcon({
          className: 'custom-admin-loc-pin',
          html: `<div style="width:14px;height:14px;border-radius:50%;background:#18181b;border:2.5px solid #ffffff;box-shadow:0 0 0 2px rgba(24,24,27,0.35);"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        L.marker([lat, lng], { icon: myPin })
          .bindPopup(
            `<div style="font-size:11.5px;"><strong>Mi ubicación actual</strong><br/>${lat.toFixed(6)}, ${lng.toFixed(6)}<br/>Margen: ±${Math.round(accuracy)} m</div>`
          )
          .addTo(adminLocationLayerRef.current);
      }

      mapInstanceRef.current.flyTo([lat, lng], zoom, {
        animate: true,
        duration: 0.8,
      });

      if (isApproxNetwork) {
        notify.info(
          'Ubicación aproximada por red',
          `Margen estimado: ±${Math.round(accuracy)} m. En computadora sin GPS satelital la ubicación depende del Wi-Fi/proveedor; en celular con GPS activo la precisión es satelital (±5–15 m).`,
          { category: 'GEOLOCALIZACIÓN' }
        );
      } else {
        notify.success('Ubicación GNSS centrada', `Precisión satelital registrada: ±${Math.round(accuracy)} m.`, {
          category: 'GEOLOCALIZACIÓN',
        });
      }
    } else {
      notify.warning(
        'Ubicación no disponible',
        'El navegador no devolvió una ubicación activa. Verifique los permisos de geolocalización del equipo.',
        { category: 'GEOLOCALIZACIÓN' }
      );
    }
  };

  // Filtrar operadores en vivo con coordenadas imposibles en otro continente (router Wi-Fi mal indexado / VPN)
  const { visibleLiveEncuestadores, anomalousLiveEncuestadores } = useMemo(() => {
    const validSurveyCoords = surveys.filter((s) => s.hasCoords && s.lat != null && s.lng != null);
    let anchor = null;
    if (validSurveyCoords.length > 0) {
      const lats = validSurveyCoords.map((s) => Number(s.lat)).sort((a, b) => a - b);
      const lngs = validSurveyCoords.map((s) => Number(s.lng)).sort((a, b) => a - b);
      const mid = Math.floor(lats.length / 2);
      anchor = { lat: lats[mid], lng: lngs[mid] };
    }

    const visible = [];
    const anomalous = [];
    liveEncuestadores.forEach((enc) => {
      if (!enc.lat || !enc.lng) return;
      if (enc.accuracy != null && Number(enc.accuracy) > MAX_ACCEPTABLE_ACCURACY_M) {
        anomalous.push(enc);
        return;
      }
      if (anchor) {
        const distMeters = haversineMeters(enc.lat, enc.lng, anchor.lat, anchor.lng);
        if (distMeters > 1_500_000) {
          anomalous.push(enc);
          return;
        }
      } else if (!isPlausibleForDeviceTimezone(enc.lng)) {
        anomalous.push(enc);
        return;
      }
      visible.push(enc);
    });

    return { visibleLiveEncuestadores: visible, anomalousLiveEncuestadores: anomalous };
  }, [liveEncuestadores, surveys]);

  const handleFitAllData = () => {
    if (!mapInstanceRef.current) return;
    const pts = [];
    surveys.forEach((s) => {
      if (s.hasCoords && s.lat != null && s.lng != null) pts.push([s.lat, s.lng]);
    });
    visibleLiveEncuestadores.forEach((e) => {
      if (e.lat && e.lng) pts.push([e.lat, e.lng]);
    });
    if (pts.length > 0) {
      mapInstanceRef.current.fitBounds(pts, { padding: [45, 45], maxZoom: 17 });
      return;
    }
    if (geojsonLayerRef.current) {
      const b = geojsonLayerRef.current.getBounds();
      if (b.isValid()) {
        mapInstanceRef.current.fitBounds(b, { padding: [35, 35] });
        return;
      }
    }
    handleLocateAdmin();
  };

  // Marcadores nítidos y profesionales (sin halos borrosos)
  useEffect(() => {
    if (!mapInstanceRef.current || !markersLayerRef.current) return;
    markersLayerRef.current.clearLayers();

    const filtered = surveys.filter((s) => {
      const st = normalizeStatusKey(s.status || s.resultado_voto);
      const matchStatus = filterStatus === 'all' || st === filterStatus;
      const matchEnc = filterEncuestador === 'all' || s.encuestador === filterEncuestador;
      return matchStatus && matchEnc;
    });

    const bounds = [];

    filtered.forEach((s) => {
      if (!s.hasCoords || s.lat == null || s.lng == null) return;
      bounds.push([s.lat, s.lng]);

      const stKey = normalizeStatusKey(s.status || s.resultado_voto);
      const conf = statusConfig[stKey] || statusConfig.seguimiento;
      const isWhite = stKey === 'ausente';
      const labelText = getSurveyMapLabel(s, mapLabelField, statusConfig);

      const labelHtml = labelText
        ? `<div class="survey-pin-tag" title="${escapeHtml(labelText)}">
             <span style="width:6px;height:6px;border-radius:50%;background:${conf.color};border:1px solid ${conf.border};flex-shrink:0;"></span>
             <span class="survey-pin-tag-text">${escapeHtml(labelText)}</span>
           </div>`
        : '';

      const customIcon = L.divIcon({
        className: 'custom-map-pin',
        html: `
          <div class="survey-pin-wrapper">
            ${labelHtml}
            <div class="survey-pin-dot" style="
              background: ${conf.color};
              border: 2px solid ${isWhite ? '#0a0a0a' : '#ffffff'};
            "></div>
          </div>
        `,
        iconSize: [14, 14],
        iconAnchor: [7, 7],
        popupAnchor: labelText ? [0, -34] : [0, -10],
      });

      const marker = L.marker([s.lat, s.lng], { icon: customIcon });
      marker.on('click', () => {
        setSelectedPoint(s);
        if (accuracyCircleRef.current && mapInstanceRef.current) {
          mapInstanceRef.current.removeLayer(accuracyCircleRef.current);
          accuracyCircleRef.current = null;
        }
        if (s.gps_accuracy && s.gps_accuracy > 20 && s.gps_source !== 'manual_pin' && mapInstanceRef.current) {
          accuracyCircleRef.current = L.circle([s.lat, s.lng], {
            radius: Math.min(s.gps_accuracy, 1500),
            color: '#0a0a0a',
            weight: 1.2,
            dashArray: '4 4',
            fillColor: '#0a0a0a',
            fillOpacity: 0.08,
          }).addTo(mapInstanceRef.current);
        }
        mapInstanceRef.current?.flyTo([s.lat, s.lng], 18, { animate: true, duration: 0.7 });
      });

      const dateStr = s.ts || s.created_at || '';
      const timeStr = dateStr ? new Date(dateStr).toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      const accInfo = s.gps_accuracy != null || s.gps_source === 'manual_pin'
        ? getAccuracyQuality(s.gps_accuracy, s.gps_source)
        : null;

      const firstPhotoUrl =
        (isPhotoValue(s.photo_url) ? s.photo_url : '') ||
        Object.values(s.answers || {}).find((v) => isPhotoValue(v)) ||
        '';

      const answerPairs = Object.entries(s.answers || {})
        .filter(([, v]) => !isPhotoValue(v) && formatAnswerText(v) !== '')
        .slice(0, 2)
        .map(([qId, val]) => {
          const qDef = (formConfig?.questions || []).find((q) => q.id === qId);
          const lbl = qDef?.label || s.question_labels?.[qId] || qId;
          return `<div style="font-size:11.5px;color:#404040;margin-bottom:3px;"><strong style="color:#0a0a0a;">${lbl}:</strong> ${formatAnswerText(val)}</div>`;
        })
        .join('');

      const photoThumbHtml = firstPhotoUrl
        ? `<div style="margin:7px 0;"><img src="${firstPhotoUrl}" alt="Evidencia" style="width:100%;max-height:112px;object-fit:cover;border-radius:4px;border:1px solid #e4e4e7;display:block;" /></div>`
        : '';

      marker.bindPopup(`
        <div style="font-family:inherit;font-size:12px;min-width:224px;padding:4px 2px;">
          <div style="font-size:9.5px;font-weight:700;letter-spacing:0.09em;text-transform:uppercase;color:#71717a;margin-bottom:5px;">
            ENSING · REGISTRO DE CAMPO
          </div>
          <div style="display:flex;align-items:center;gap:7px;margin-bottom:7px;padding-bottom:6px;border-bottom:1px solid #e4e4e7;">
            <span style="width:8px;height:8px;border-radius:50%;background:${conf.color};border:1.5px solid ${conf.border};display:inline-block;flex-shrink:0;"></span>
            <strong style="color:#09090b;font-size:13px;">${s.referencia || 'Punto Registrado'}</strong>
          </div>
          ${photoThumbHtml}
          <div style="font-size:11.5px;color:#3f3f46;margin-bottom:3px;"><strong style="color:#09090b;">Operador:</strong> ${s.encuestador || 'N/A'}</div>
          ${s.zona ? `<div style="font-size:11.5px;color:#3f3f46;margin-bottom:3px;"><strong style="color:#09090b;">Zona:</strong> ${s.zona}</div>` : ''}
          ${accInfo ? `<div style="font-size:11px;color:#3f3f46;font-weight:600;margin-bottom:3px;"><strong style="color:#09090b;">Precisión:</strong> ${accInfo.label}</div>` : ''}
          ${answerPairs}
          <div style="font-size:10.5px;color:#71717a;margin-top:5px;">${timeStr}</div>
          <div style="color:#09090b;font-weight:700;font-size:11px;margin-top:6px;padding-top:6px;border-top:1px solid #e4e4e7;display:flex;align-items:center;gap:6px;text-transform:uppercase;letter-spacing:0.04em;">
            <span style="width:7px;height:7px;border-radius:50%;background:${conf.color};border:1px solid ${conf.border};display:inline-block;"></span>
            ${conf.label}
          </div>
        </div>
      `);

      marker.addTo(markersLayerRef.current);
    });

    if (bounds.length > 0 && mapInstanceRef.current && !initialFittedRef.current) {
      mapInstanceRef.current.fitBounds(bounds, { padding: [45, 45], maxZoom: 17 });
      initialFittedRef.current = true;
    }
  }, [surveys, filterStatus, filterEncuestador, statusConfig, formConfig, mapLabelField]);

  // Sondeo de operadores en vivo cada 15 segundos (pausado en segundo plano para ahorrar Egress)
  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const locs = await fetchLiveEncuestadoresLocations();
      if (mounted && locs) setLiveEncuestadores(locs);
    };
    poll();
    const timer = setInterval(poll, 15000);
    const onVis = () => {
      if (!document.hidden) poll();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      mounted = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Marcadores ejecutivos negro y blanco de operadores en vivo (excluye lecturas anómalas Wi-Fi/VPN en otro continente)
  useEffect(() => {
    if (!mapInstanceRef.current || !encuestadoresLayerRef.current) return;
    encuestadoresLayerRef.current.clearLayers();
    if (!showEncuestadores) return;

    visibleLiveEncuestadores.forEach((enc) => {
      if (!enc.lat || !enc.lng) return;

      const dotStatusColor = enc.isOnline ? '#22c55e' : '#f59e0b';
      const accQuality = getAccuracyQuality(enc.accuracy, enc.accuracy === 1 ? 'manual_pin' : 'gnss');

      const encIcon = L.divIcon({
        className: 'custom-enc-pin-wrapper',
        html: `
          <div class="operator-dot-marker">
            ${enc.isOnline ? '<div class="operator-radar-ring"></div>' : ''}
            <div class="operator-dot-tag">
              <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:${dotStatusColor};"></span>
              <span>${enc.nombre.split(' ')[0]}</span>
            </div>
            <div class="operator-dot-core">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
            </div>
          </div>
        `,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        popupAnchor: [0, -18],
      });

      const marker = L.marker([enc.lat, enc.lng], { icon: encIcon });
      marker.on('click', () => {
        if (accuracyCircleRef.current && mapInstanceRef.current) {
          mapInstanceRef.current.removeLayer(accuracyCircleRef.current);
          accuracyCircleRef.current = null;
        }
        if (enc.accuracy && enc.accuracy > 20 && mapInstanceRef.current) {
          accuracyCircleRef.current = L.circle([enc.lat, enc.lng], {
            radius: Math.min(enc.accuracy, 1500),
            color: '#0a0a0a',
            weight: 1.2,
            dashArray: '4 4',
            fillColor: '#0a0a0a',
            fillOpacity: 0.08,
          }).addTo(mapInstanceRef.current);
        }
      });

      const timeStr = enc.minutesAgo === 0 ? 'Ahora mismo' : `Hace ${enc.minutesAgo} min`;

      marker.bindPopup(`
        <div style="font-family:inherit;font-size:12px;min-width:228px;padding:4px 2px;">
          <div style="font-size:9.5px;font-weight:700;letter-spacing:0.09em;text-transform:uppercase;color:#71717a;margin-bottom:5px;">
            ENSING · OPERADOR EN CAMPO
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e4e4e7;padding-bottom:6px;margin-bottom:7px;gap:8px;">
            <strong style="color:#09090b;font-size:13px;">${enc.nombre}</strong>
            <span style="background:${enc.isOnline ? '#09090b' : '#71717a'};color:#ffffff;font-size:9.5px;font-weight:700;letter-spacing:0.06em;padding:2px 6px;border-radius:2px;">
              ${enc.isOnline ? 'EN VIVO' : 'RECIENTE'}
            </span>
          </div>
          <div style="font-size:11.5px;color:#3f3f46;margin-bottom:3px;"><strong style="color:#09090b;">Correo:</strong> ${enc.email}</div>
          <div style="font-size:11.5px;color:#3f3f46;margin-bottom:3px;"><strong style="color:#09090b;">Última señal:</strong> ${timeStr}</div>
          <div style="font-size:11.5px;color:#3f3f46;margin-bottom:5px;"><strong style="color:#09090b;">Precisión:</strong> ${accQuality.label}</div>
          <div style="font-size:10.5px;color:#71717a;font-family:monospace;padding-top:5px;border-top:1px solid #f4f4f5;">${enc.lat.toFixed(6)}, ${enc.lng.toFixed(6)}</div>
        </div>
      `);

      marker.addTo(encuestadoresLayerRef.current);
    });
  }, [visibleLiveEncuestadores, showEncuestadores]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim() || !newUserPassword.trim()) {
      setUserModalStatus({ ok: false, msg: 'Complete todos los campos obligatorios.' });
      return;
    }
    setUserModalStatus({ ok: true, msg: 'Registrando usuario en la base de datos…' });

    const res = await registerEncuestadorCloud({
      name: newUserName.trim(),
      email: newUserEmail.trim(),
      password: newUserPassword.trim(),
      rol: newUserRole,
    });

    if (res?.success) {
      setUserModalStatus({ ok: true, msg: `${newUserRole === 'admin' ? 'Administrador' : 'Operador'} registrado correctamente.` });
      setTimeout(() => {
        setShowUserModal(false);
        setNewUserName('');
        setNewUserEmail('');
        setNewUserPassword('');
        setUserModalStatus(null);
        loadData();
      }, 1000);
    } else {
      setUserModalStatus({ ok: false, msg: res?.error || 'No se pudo registrar. Verifique si el correo ya existe.' });
    }
  };

  const handleDeleteUser = async (u) => {
    if (u.email === user?.email) {
      notify.warning('Acción no permitida', 'No puede eliminar su propia cuenta administrativa en uso activo.', { category: 'CONTROL DE ACCESOS' });
      return;
    }
    const confirmed = await confirmAction({
      category: 'CONTROL DE ACCESOS',
      title: `¿Eliminar a "${u.nombre}"?`,
      message: `Se revocará permanentemente el acceso de ${u.email} en el sistema corporativo ENSING.`,
      details: [
        'Se eliminará de la tabla oficial de usuarios.',
        'Su marcador de ubicación se retirará del mapa en vivo.',
        'Esta operación es irreversible.',
      ],
      confirmLabel: 'Eliminar usuario',
      danger: true,
    });
    if (!confirmed) return;

    const ok = await deleteEncuestadorCloud(u.id, u.email);
    if (ok) {
      notify.success('Usuario eliminado', `"${u.nombre}" fue retirado de la base de datos.`, { category: 'CONTROL DE ACCESOS' });
      await loadData();
    } else {
      notify.error('Error al eliminar usuario', 'No se pudo completar la baja en Supabase. Intente nuevamente.', { category: 'CONTROL DE ACCESOS' });
    }
  };

  const statsCounts = useMemo(() => {
    const counts = {};
    allClassifications.forEach((c) => { counts[c.id] = 0; });
    surveys.forEach((s) => {
      const key = normalizeStatusKey(s.status || s.resultado_voto);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [surveys, allClassifications]);

  const semaforoCategories = useMemo(
    () =>
      visibleClassifications.map((c) => ({
        key: c.id,
        label: c.label,
        count: statsCounts[c.id] || 0,
        conf: c,
      })),
    [visibleClassifications, statsCounts]
  );

  const totalSurveys = surveys.length;
  const sortedCategories = [...semaforoCategories].sort((a, b) => b.count - a.count);
  const winningCategory = totalSurveys > 0 ? sortedCategories[0] : null;
  const winningPct = totalSurveys > 0 && winningCategory ? Math.round((winningCategory.count / totalSurveys) * 100) : 0;

  const dynamicQuestionAnalytics = useMemo(() => {
    return activeQuestions
      .filter((q) => ['single_choice', 'multi_choice', 'yes_no', 'scale'].includes(q.type))
      .map((q) => {
        if (q.type === 'scale') {
          const vals = surveys
            .map((s) => Number(s.answers?.[q.id]))
            .filter((n) => !isNaN(n) && n >= 1 && n <= 5);
          const avg = vals.length > 0 ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : '0.00';
          const dist = [5, 4, 3, 2, 1].map((n) => {
            const c = vals.filter((v) => v === n).length;
            return { option: `${n} / 5`, count: c, pct: vals.length > 0 ? Math.round((c / vals.length) * 100) : 0 };
          });
          return { question: q, totalResponses: vals.length, average: avg, rows: dist };
        }

        const counts = {};
        if (q.type === 'yes_no') {
          counts['Sí'] = 0;
          counts['No'] = 0;
        } else {
          (q.options || []).forEach((o) => { counts[o] = 0; });
        }

        let responded = 0;
        surveys.forEach((s) => {
          const ans = s.answers?.[q.id];
          if (Array.isArray(ans) && ans.length > 0) {
            responded++;
            ans.forEach((item) => { counts[item] = (counts[item] || 0) + 1; });
          } else if (ans !== undefined && ans !== null && String(ans).trim() !== '') {
            responded++;
            counts[String(ans)] = (counts[String(ans)] || 0) + 1;
          }
        });

        const totalMentions = Object.values(counts).reduce((a, b) => a + b, 0);
        const rows = Object.entries(counts)
          .map(([option, count]) => ({
            option,
            count,
            pct: totalMentions > 0 ? Math.round((count / totalMentions) * 100) : 0,
          }))
          .sort((a, b) => b.count - a.count);

        return { question: q, totalResponses: responded, rows };
      });
  }, [activeQuestions, surveys]);

  const encuestadoresStats = useMemo(() => {
    const list = [...encuestadores];
    const known = new Set();
    list.forEach((u) => {
      if (u.email) known.add(u.email.toLowerCase().trim());
      if (u.nombre) known.add(u.nombre.toLowerCase().trim());
    });

    surveys.forEach((s) => {
      const enc = (s.encuestador || '').trim();
      if (enc && !known.has(enc.toLowerCase())) {
        known.add(enc.toLowerCase());
        list.push({ id: enc, nombre: enc, email: enc, rol: 'encuestador' });
      }
    });

    const seenNames = new Set();
    return list
      .filter((u) => {
        const k = (u.nombre || u.email || '').toLowerCase().trim();
        if (!k || seenNames.has(k)) return false;
        seenNames.add(k);
        return true;
      })
      .map((e) => {
        const eName = (e.nombre || '').toLowerCase().trim();
        const eEmail = (e.email || '').toLowerCase().trim();
        const encSurveys = surveys.filter((s) => {
          const sEnc = (s.encuestador || '').toLowerCase().trim();
          return (eName && sEnc === eName) || (eEmail && sEnc === eEmail);
        });

        const total = encSurveys.length;
        const perStatus = {};
        allClassifications.forEach((c) => {
          perStatus[c.id] = encSurveys.filter((s) => normalizeStatusKey(s.status || s.resultado_voto) === c.id).length;
        });
        const firstStatusId = visibleClassifications[0]?.id || 'positivo';
        const efectividad = total > 0 ? Math.round(((perStatus[firstStatusId] || 0) / total) * 100) : 0;
        const isOnline = liveEncuestadores.some(
          (l) => (l.email && l.email.toLowerCase().trim() === eEmail) || (l.nombre && l.nombre.toLowerCase().trim() === eName)
        );

        return { ...e, total, ...perStatus, efectividad, isOnline };
      })
      .sort((a, b) => b.total - a.total);
  }, [encuestadores, surveys, liveEncuestadores, allClassifications, visibleClassifications]);

  const availableFilterFields = useMemo(() => {
    const distinctZonas = Array.from(
      new Set(surveys.map((s) => (s.zona || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    const systemFields = [
      {
        key: 'sys_date',
        group: 'system',
        label: 'Fecha / Hora de captura',
        kind: 'date_range',
      },
      {
        key: 'sys_status',
        group: 'system',
        label: 'Clasificación',
        kind: 'select',
        options: visibleClassifications.map((c) => ({ value: c.id, label: c.label })),
      },
      {
        key: 'sys_operator',
        group: 'system',
        label: 'Operador',
        kind: 'select',
        options: encuestadoresStats.map((e) => ({ value: e.nombre, label: e.nombre })),
      },
      {
        key: 'sys_zona',
        group: 'system',
        label: 'Zona / Sector',
        kind: 'text',
        suggestions: distinctZonas,
      },
    ];

    const questionFields = activeQuestions.map((q) => {
      if (q.type === 'date') {
        return {
          key: `q:${q.id}`,
          group: 'question',
          question: q,
          label: q.label,
          kind: 'date_range',
        };
      }
      if (q.type === 'photo') {
        return {
          key: `q:${q.id}`,
          group: 'question',
          question: q,
          label: q.label,
          kind: 'photo',
          options: [
            { value: 'with_photo', label: 'Con fotografía' },
            { value: 'without_photo', label: 'Sin fotografía' },
          ],
        };
      }
      if (q.type === 'yes_no') {
        return {
          key: `q:${q.id}`,
          group: 'question',
          question: q,
          label: q.label,
          kind: 'select',
          options: [
            { value: 'Sí', label: 'Sí' },
            { value: 'No', label: 'No' },
          ],
        };
      }
      if (q.type === 'scale') {
        return {
          key: `q:${q.id}`,
          group: 'question',
          question: q,
          label: q.label,
          kind: 'select',
          options: ['5', '4', '3', '2', '1'].map((n) => ({ value: n, label: `${n} / 5` })),
        };
      }

      const seen = new Set();
      const vals = [];
      if (Array.isArray(q.options)) {
        q.options.forEach((opt) => {
          const clean = String(opt || '').trim();
          if (clean && !seen.has(clean.toLowerCase())) {
            seen.add(clean.toLowerCase());
            vals.push(clean);
          }
        });
      }
      surveys.forEach((s) => {
        const raw = s.answers?.[q.id];
        if (raw === null || raw === undefined || raw === '' || isPhotoValue(raw)) return;
        const arr = Array.isArray(raw) ? raw : [raw];
        arr.forEach((item) => {
          const clean = String(item || '').trim();
          if (clean && !seen.has(clean.toLowerCase()) && vals.length < 80) {
            seen.add(clean.toLowerCase());
            vals.push(clean);
          }
        });
      });

      if (q.type === 'single_choice' || q.type === 'multi_choice') {
        return {
          key: `q:${q.id}`,
          group: 'question',
          question: q,
          label: q.label,
          kind: 'select',
          options: vals.map((v) => ({ value: v, label: v })),
        };
      }

      return {
        key: `q:${q.id}`,
        group: 'question',
        question: q,
        label: q.label,
        kind: 'text',
        suggestions: vals,
      };
    });

    return [...questionFields, ...systemFields];
  }, [activeQuestions, visibleClassifications, encuestadoresStats, surveys]);

  const filterFieldMap = useMemo(() => {
    const map = {};
    availableFilterFields.forEach((f) => {
      map[f.key] = f;
    });
    return map;
  }, [availableFilterFields]);

  // Sincronizar selección y limpiar filtros huérfanos si se modifican o eliminan preguntas
  useEffect(() => {
    const validKeys = new Set(availableFilterFields.map((f) => f.key));
    setActiveFilters((prev) => {
      let changed = false;
      const next = {};
      Object.entries(prev).forEach(([k, v]) => {
        if (validKeys.has(k)) next[k] = v;
        else changed = true;
      });
      return changed ? next : prev;
    });

    if (!selectedFilterField || !validKeys.has(selectedFilterField)) {
      const firstDateField = availableFilterFields.find((f) => f.kind === 'date_range');
      setSelectedFilterField(firstDateField?.key || availableFilterFields[0]?.key || 'sys_date');
    }
  }, [availableFilterFields, selectedFilterField]);

  const updateFilterValue = (fieldKey, value) => {
    if (!fieldKey) return;
    setActiveFilters((prev) => {
      const next = { ...prev };
      const isEmpty =
        value === '' ||
        value === null ||
        value === undefined ||
        (typeof value === 'object' && !value.from && !value.to);
      if (isEmpty) {
        delete next[fieldKey];
      } else {
        next[fieldKey] = value;
      }
      return next;
    });
  };

  const clearAllTableFilters = () => {
    setTableSearch('');
    setActiveFilters({});
  };

  const activeFilterChips = useMemo(() => {
    const chips = [];
    Object.entries(activeFilters).forEach(([key, val]) => {
      const def = filterFieldMap[key];
      if (!def) return;
      let displayValue = '';
      if (def.kind === 'date_range') {
        const { from, to } = val || {};
        if (from && to) displayValue = `${from} → ${to}`;
        else if (from) displayValue = `Desde ${from}`;
        else if (to) displayValue = `Hasta ${to}`;
      } else if (def.kind === 'select' || def.kind === 'photo') {
        const matchOpt = (def.options || []).find((o) => o.value === val);
        displayValue = matchOpt?.label || String(val);
      } else {
        displayValue = String(val).trim();
      }
      if (displayValue) {
        chips.push({ key, label: def.label, displayValue });
      }
    });
    return chips;
  }, [activeFilters, filterFieldMap]);

  const totalActiveFiltersCount = activeFilterChips.length + (tableSearch.trim() ? 1 : 0);

  const filteredTableSurveys = useMemo(() => {
    const qText = tableSearch.toLowerCase().trim();
    const filterEntries = Object.entries(activeFilters);

    return surveys.filter((s) => {
      for (const [key, fv] of filterEntries) {
        const def = filterFieldMap[key];
        if (!def) continue;

        if (key === 'sys_status') {
          const st = normalizeStatusKey(s.status || s.resultado_voto);
          if (st !== fv) return false;
        } else if (key === 'sys_operator') {
          if ((s.encuestador || '').toLowerCase() !== String(fv).toLowerCase()) return false;
        } else if (key === 'sys_zona') {
          const target = String(fv).trim().toLowerCase();
          if (target && !(s.zona || '').toLowerCase().includes(target)) return false;
        } else if (key === 'sys_date') {
          const from = fv?.from || '';
          const to = fv?.to || '';
          if (from || to) {
            const recYmd = toLocalYMD(s.ts || s.created_at);
            if (!recYmd) return false;
            if (from && recYmd < from) return false;
            if (to && recYmd > to) return false;
          }
        } else if (def.question) {
          const question = def.question;
          const rawAns = s.answers?.[question.id];

          if (question.type === 'date') {
            const from = fv?.from || '';
            const to = fv?.to || '';
            if (from || to) {
              const ansYmd = toLocalYMD(rawAns);
              if (!ansYmd) return false;
              if (from && ansYmd < from) return false;
              if (to && ansYmd > to) return false;
            }
          } else if (question.type === 'photo') {
            if (fv === 'with_photo' && !isPhotoValue(rawAns)) return false;
            if (fv === 'without_photo' && isPhotoValue(rawAns)) return false;
          } else if (question.type === 'multi_choice') {
            const target = String(fv).trim().toLowerCase();
            if (Array.isArray(rawAns)) {
              if (!rawAns.some((item) => String(item).trim().toLowerCase() === target)) return false;
            } else if (String(rawAns || '').trim().toLowerCase() !== target) {
              return false;
            }
          } else if (question.type === 'single_choice' || question.type === 'yes_no') {
            const target = String(fv).trim().toLowerCase();
            if (String(rawAns || '').trim().toLowerCase() !== target) return false;
          } else if (question.type === 'scale') {
            if (String(Number(rawAns)) !== String(fv)) return false;
          } else {
            const target = String(fv).trim().toLowerCase();
            if (target && !formatAnswerText(rawAns).toLowerCase().includes(target)) return false;
          }
        }
      }

      if (!qText) return true;
      const hay = [
        s.referencia,
        s.encuestador,
        s.zona,
        s.observaciones,
        ...Object.values(s.answers || {}).map(formatAnswerText),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(qText);
    });
  }, [surveys, tableSearch, activeFilters, filterFieldMap]);

  const handleExportExcel = () => {
    const ok = exportSurveysToExcel(surveys, statsCounts, encuestadoresStats, formConfig);
    if (ok) {
      notify.success('Reporte Excel descargado', 'Se generó el archivo corporativo .xlsx con los registros y analíticas.', { category: 'EXPORTACIÓN' });
    }
  };

  const handleExportFilteredExcel = () => {
    const fCounts = {};
    allClassifications.forEach((c) => { fCounts[c.id] = 0; });
    filteredTableSurveys.forEach((s) => {
      const key = normalizeStatusKey(s.status || s.resultado_voto);
      fCounts[key] = (fCounts[key] || 0) + 1;
    });
    const ok = exportSurveysToExcel(filteredTableSurveys, fCounts, encuestadoresStats, formConfig);
    if (ok) {
      notify.success(
        'Excel filtrado descargado',
        `Se exportaron ${filteredTableSurveys.length} ${filteredTableSurveys.length === 1 ? 'registro filtrado' : 'registros filtrados'}.`,
        { category: 'EXPORTACIÓN' }
      );
    }
  };

  const handleDeleteSingleSurvey = async (record) => {
    if (!record?.id) return;
    const dateLabel = record.ts || record.created_at
      ? new Date(record.ts || record.created_at).toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
      : 'Sin fecha';

    const confirmed = await confirmAction({
      category: 'REGISTRO MAESTRO DE DATOS',
      title: `¿Eliminar el registro "${record.referencia || 'Punto Registrado'}"?`,
      message: `Se eliminará permanentemente esta encuesta registrada por ${record.encuestador || 'Operador'} (${dateLabel}).`,
      details: [
        'Se borrará definitivamente de la base de datos en Supabase.',
        'Dejará de aparecer en el mapa, las estadísticas y los reportes Excel.',
        'Esta acción no se puede deshacer.',
      ],
      confirmLabel: 'Eliminar registro',
      danger: true,
    });
    if (!confirmed) return;

    setDeletingSurveyId(record.id);
    try {
      const ok = await deleteSurveyCloud(record.id);
      if (ok) {
        setSurveys((prev) => {
          const next = prev.filter((item) => item.id !== record.id);
          saveAdminSurveysCache(next);
          return next;
        });
        setSelectedPoint((prev) => (prev?.id === record.id ? null : prev));
        notify.success(
          'Registro eliminado',
          `"${record.referencia || 'Punto Registrado'}" fue eliminado permanentemente.`,
          { category: 'BASE DE DATOS' }
        );
      } else {
        notify.error(
          'No se pudo eliminar',
          'Supabase rechazó la eliminación o no hubo conexión. Intente nuevamente.',
          { category: 'BASE DE DATOS' }
        );
      }
    } finally {
      setDeletingSurveyId(null);
    }
  };

  const handleSaveEditedSurvey = async (updatedRecord) => {
    const res = await updateSurveyCloud(updatedRecord, formConfig);
    if (res?.success && res.record) {
      const normalized = {
        ...res.record,
        status: normalizeStatusKey(res.record.status || res.record.resultado_voto),
      };
      setSurveys((prev) => {
        const next = prev.map((item) => (item.id === normalized.id ? normalized : item));
        saveAdminSurveysCache(next);
        return next;
      });
      setSelectedPoint((prev) => (prev?.id === normalized.id ? normalized : prev));
      notify.success(
        'Registro actualizado',
        `Se guardaron los cambios en "${normalized.referencia || 'Punto Registrado'}".`,
        { category: 'BASE DE DATOS' }
      );
      return true;
    }
    notify.error(
      'Error al guardar cambios',
      res?.error || 'No se pudo actualizar el registro en Supabase.',
      { category: 'BASE DE DATOS' }
    );
    return false;
  };

  const navItems = [
    { id: 'map', label: 'Mapa en Tiempo Real', Icon: Compass, count: null },
    { id: 'builder', label: 'Preguntas y Formulario', Icon: Sliders, count: activeQuestions.length },
    { id: 'stats', label: 'Analítica y Datos', Icon: BarChart3, count: surveys.length },
    { id: 'users', label: 'Equipo y Accesos', Icon: Users, count: encuestadores.length },
  ];

  const tabHeadingMap = {
    map: 'Cartografía en Tiempo Real',
    builder: 'Preguntas y Formulario',
    stats: 'Analítica y Base de Datos',
    users: 'Equipo y Control de Accesos',
  };

  const renderSidebarContent = (isMobileDrawer = false) => (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', background: '#ffffff', color: '#09090b' }}>
      {/* Cabecera de marca integrada sobre blanco puro */}
      <div
        style={{
          background: '#ffffff',
          padding: '15px 18px',
          borderBottom: '1px solid #eaecf0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexShrink: 0,
        }}
      >
        <div>
          <img
            src={BRAND.logo}
            onError={(e) => { e.currentTarget.src = BRAND.logoFallback; }}
            alt="ENSING"
            style={{ height: 34, width: 'auto', objectFit: 'contain', display: 'block' }}
          />
          <div
            style={{
              marginTop: 5,
              fontSize: '0.57rem',
              fontWeight: 700,
              letterSpacing: '0.14em',
              textTransform: 'uppercase',
              color: '#71717a',
            }}
          >
            Centro de Control · Datos
          </div>
        </div>
        {isMobileDrawer ? (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Cerrar menú"
            style={{
              width: 28,
              height: 28,
              borderRadius: 4,
              border: '1px solid #e4e4e7',
              background: '#ffffff',
              color: '#52525b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={14} />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleDesktopSidebar}
            title="Ocultar barra lateral"
            aria-label="Ocultar barra lateral"
            className="btn-secondary-hover"
            style={{
              width: 28,
              height: 28,
              borderRadius: 4,
              border: '1px solid #e4e4e7',
              background: '#ffffff',
              color: '#52525b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <PanelLeftClose size={14} />
          </button>
        )}
      </div>

      {/* Navegación principal */}
      <nav style={{ flex: 1, overflowY: 'auto', padding: '16px 0' }} className="custom-scrollbar">
        <div
          style={{
            padding: '0 18px 8px',
            fontSize: '0.59rem',
            fontWeight: 700,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            color: '#71717a',
          }}
        >
          Módulos
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {navItems.map(({ id, label, Icon, count }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setMobileNavOpen(false);
                }}
                className={active ? '' : 'sidebar-nav-btn'}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '9px 16px 9px 16px',
                  border: 'none',
                  borderLeft: active ? '2px solid #09090b' : '2px solid transparent',
                  background: active ? '#f4f4f5' : 'transparent',
                  color: active ? '#09090b' : '#52525b',
                  fontSize: '0.79rem',
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Icon size={14} color={active ? '#09090b' : '#71717a'} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                </span>
                {count !== null && (
                  <span
                    style={{
                      fontSize: '0.67rem',
                      fontWeight: active ? 700 : 600,
                      color: active ? '#09090b' : '#71717a',
                      background: active ? '#ffffff' : 'transparent',
                      border: active ? '1px solid #d4d4d8' : '1px solid transparent',
                      borderRadius: 2,
                      padding: '1px 6px',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div
          style={{
            margin: '16px 18px 8px',
            paddingTop: 15,
            borderTop: '1px solid #e4e4e7',
            fontSize: '0.59rem',
            fontWeight: 700,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            color: '#71717a',
          }}
        >
          Operaciones
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          <button
            type="button"
            onClick={() => {
              handleExportExcel();
              setMobileNavOpen(false);
            }}
            className="sidebar-nav-btn"
            style={S.sidebarActionBtn}
          >
            <FileSpreadsheet size={14} color="#52525b" />
            <span>Exportar Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowUserModal(true);
              setMobileNavOpen(false);
            }}
            className="sidebar-nav-btn"
            style={S.sidebarActionBtn}
          >
            <UserPlus size={14} color="#52525b" />
            <span>Nuevo Usuario</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              onSwitchToFieldView();
            }}
            className="sidebar-nav-btn"
            style={S.sidebarActionBtn}
          >
            <Eye size={14} color="#52525b" />
            <span>Vista Operador</span>
          </button>

          <AndroidDownloadButton variant="sidebar" onActionDone={() => setMobileNavOpen(false)} />
        </div>
      </nav>

      {/* Pie de sesión ejecutivo sobre gris perla sutil */}
      <div style={{ borderTop: '1px solid #e4e4e7', padding: '14px 18px', flexShrink: 0, background: '#fafafa' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginBottom: 9,
            fontSize: '0.61rem',
            fontWeight: 700,
            letterSpacing: '0.09em',
            textTransform: 'uppercase',
            color: '#52525b',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: visibleLiveEncuestadores.length > 0 ? '#16a34a' : '#a1a1aa',
              flexShrink: 0,
            }}
          />
          <span>En campo: {visibleLiveEncuestadores.length}</span>
        </div>

        <div style={{ marginBottom: 11 }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#09090b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {user?.name || 'Administrador'}
          </div>
          <div style={{ fontSize: '0.68rem', color: '#71717a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {user?.email || 'admin@ensing.com'}
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="btn-secondary-hover"
          style={{
            width: '100%',
            height: 32,
            borderRadius: 2,
            border: '1px solid #d4d4d8',
            background: '#ffffff',
            color: '#09090b',
            fontSize: '0.73rem',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
          }}
        >
          <LogOut size={13} />
          <span>Cerrar sesión</span>
        </button>
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', height: '100dvh', background: '#f9fafb', color: '#18181b', overflow: 'hidden' }}>
      {/* ── BARRA LATERAL EJECUTIVA BLANCA COLAPSABLE (ESCRITORIO) ── */}
      <aside
        className="desktop-sidebar"
        style={{
          width: desktopSidebarOpen ? 244 : 0,
          flexShrink: 0,
          background: '#ffffff',
          color: '#09090b',
          borderRight: desktopSidebarOpen ? '1px solid #e4e4e7' : 'none',
          flexDirection: 'column',
          height: '100%',
          zIndex: 120,
          overflow: 'hidden',
          transition: 'width 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <div style={{ width: 244, minWidth: 244, height: '100%', display: 'flex', flexDirection: 'column' }}>
          {renderSidebarContent(false)}
        </div>
      </aside>

      {/* ── MENÚ LATERAL DESLIZABLE (PANTALLAS ANGOSTAS) ── */}
      <AnimatePresence>
        {mobileNavOpen && (
          <div
            onClick={() => setMobileNavOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(9, 9, 11, 0.45)',
              zIndex: 1200,
              display: 'flex',
            }}
          >
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 256,
                maxWidth: '84vw',
                height: '100%',
                background: '#ffffff',
                color: '#09090b',
                borderRight: '1px solid #d4d4d8',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {renderSidebarContent(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* ── ÁREA DE TRABAJO PRINCIPAL ── */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#f9fafb' }}>
        {/* ── BARRA SUPERIOR EJECUTIVA MÍNIMA ── */}
        <header
          className="admin-topbar"
          style={{
            background: '#ffffff',
            borderBottom: '1px solid #eaecf0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
            zIndex: 100,
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              className="desktop-sidebar-toggle btn-secondary-hover"
              title={desktopSidebarOpen ? 'Ocultar barra lateral' : 'Mostrar barra lateral'}
              aria-label={desktopSidebarOpen ? 'Ocultar barra lateral' : 'Mostrar barra lateral'}
              style={{
                width: 30,
                height: 30,
                borderRadius: 4,
                border: '1px solid #e4e4e7',
                background: '#ffffff',
                color: '#18181b',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {desktopSidebarOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
            </button>

            {!desktopSidebarOpen && (
              <img
                src={BRAND.symbol}
                onError={(e) => { e.currentTarget.src = BRAND.symbolFallback; }}
                alt="ENSING"
                className="desktop-sidebar-toggle"
                style={{ width: 20, height: 20, objectFit: 'contain', flexShrink: 0 }}
              />
            )}

            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="mobile-menu-btn btn-secondary-hover"
              aria-label="Abrir navegación"
              style={{
                width: 32,
                height: 32,
                borderRadius: 4,
                border: '1px solid #e4e4e7',
                background: '#ffffff',
                color: '#09090b',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Menu size={15} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <h1
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  margin: 0,
                  color: '#09090b',
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {tabHeadingMap[activeTab]}
              </h1>
              <span className="hide-mobile" style={{ width: 1, height: 14, background: '#d4d4d8', flexShrink: 0 }} />
              <span
                className="hide-mobile"
                style={{
                  fontSize: '0.75rem',
                  color: '#71717a',
                  fontWeight: 500,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {formConfig?.projectName || 'Sistema de Toma de Datos en Tiempo Real'}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <span
              className="hide-mobile"
              style={{
                fontSize: '0.7rem',
                color: '#71717a',
                fontWeight: 500,
                fontVariantNumeric: 'tabular-nums',
                marginRight: 4,
              }}
            >
              Actualizado {lastUpdated.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}
            </span>

            <AndroidDownloadButton variant="header" compactMobile />

            <button
              type="button"
              onClick={() => loadData()}
              style={S.headerBtn}
              className="btn-secondary-hover"
              title="Actualizar registros"
            >
              <RefreshCw size={12} className={loading ? 'spin' : ''} />
              <span className="hide-mobile">
                {loading && loadProgress ? `Cargando ${loadProgress.loaded}/${loadProgress.total}` : 'Actualizar'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="btn-primary-hover"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 30,
                padding: '0 12px',
                borderRadius: 4,
                border: '1px solid #18181b',
                background: '#18181b',
                color: '#ffffff',
                fontSize: '0.72rem',
                fontWeight: 600,
                letterSpacing: '0.01em',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <FileSpreadsheet size={13} />
              <span className="hide-mobile">Exportar (.xlsx)</span>
            </button>
          </div>
        </header>

        {/* ── TABLERO ARQUITECTÓNICO DE INDICADORES (LEDGER) ── */}
        <div
          style={{
            background: '#ffffff',
            borderBottom: '1px solid #e4e4e7',
            display: 'flex',
            alignItems: 'stretch',
            flexShrink: 0,
          }}
          className="custom-scrollbar touch-scroll-x"
        >
          <button
            type="button"
            onClick={() => setFilterStatus('all')}
            className="kpi-ledger-cell"
            style={{
              border: 'none',
              borderRight: '1px solid #e4e4e7',
              borderBottom: filterStatus === 'all' ? '2px solid #09090b' : '2px solid transparent',
              background: filterStatus === 'all' ? '#fafafa' : '#ffffff',
              textAlign: 'left',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <div style={{ fontSize: '0.59rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: 2 }}>
              Total Registros
            </div>
            <div style={{ fontSize: '1.02rem', fontWeight: 700, color: '#09090b', fontVariantNumeric: 'tabular-nums', lineHeight: 1.15 }}>
              {surveys.length}
            </div>
          </button>

          {winningCategory && totalSurveys > 0 && (
            <div
              className="kpi-ledger-cell"
              style={{
                borderRight: '1px solid #e4e4e7',
                background: '#ffffff',
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
              }}
            >
              <div style={{ fontSize: '0.59rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: 3 }}>
                Predominante
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 600, color: '#09090b', whiteSpace: 'nowrap' }}>
                <StatusDot conf={winningCategory.conf} size={7} />
                <span>{winningCategory.label}</span>
                <span style={{ color: '#71717a', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{winningPct}%</span>
              </div>
            </div>
          )}

          {semaforoCategories.map((item) => {
            const isSelected = filterStatus === item.key;
            const pct = totalSurveys > 0 ? Math.round((item.count / totalSurveys) * 100) : 0;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilterStatus(isSelected ? 'all' : item.key)}
                className="kpi-ledger-cell"
                style={{
                  border: 'none',
                  borderRight: '1px solid #e4e4e7',
                  borderBottom: isSelected ? '2px solid #09090b' : '2px solid transparent',
                  background: isSelected ? '#f4f4f5' : '#ffffff',
                  textAlign: 'left',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: '0.6rem',
                    fontWeight: 600,
                    color: isSelected ? '#09090b' : '#52525b',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    marginBottom: 2,
                    whiteSpace: 'nowrap',
                  }}
                >
                  <StatusDot conf={item.conf} size={6} />
                  <span>{item.label}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ fontSize: '0.96rem', fontWeight: 700, color: '#09090b', lineHeight: 1.15 }}>{item.count}</span>
                  <span style={{ fontSize: '0.68rem', color: '#71717a', fontWeight: 500 }}>{pct}%</span>
                </div>
              </button>
            );
          })}

          {filterStatus !== 'all' && (
            <div style={{ display: 'flex', alignItems: 'center', padding: '0 14px', marginLeft: 'auto', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => setFilterStatus('all')}
                style={{
                  background: 'transparent',
                  border: '1px solid #d4d4d8',
                  borderRadius: 2,
                  padding: '4px 10px',
                  color: '#09090b',
                  fontSize: '0.69rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Ver todos
              </button>
            </div>
          )}
        </div>

        {/* ── CUERPO DE MÓDULOS ── */}
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden', display: 'flex' }}>
          {/* MÓDULO 1: MAPA EN TIEMPO REAL */}
          <div
            style={{
              display: activeTab === 'map' ? 'flex' : 'none',
              flex: 1,
              position: 'relative',
              width: '100%',
              height: '100%',
            }}
          >
            <div ref={mapContainerRef} style={{ width: '100%', height: '100%', zIndex: 1 }} />

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.geojson"
              onChange={handleGeoJSONUpload}
              style={{ display: 'none' }}
            />

            {/* Controles superiores unificados (sin superposiciones en celular) */}
            <div className="map-top-overlay">
              <div className="map-filters-left">
                {/* Selector de Operador */}
                <div className="map-operator-filter">
                  <Filter size={12} color="#52525b" style={{ flexShrink: 0 }} />
                  <select
                    value={filterEncuestador}
                    onChange={(e) => setFilterEncuestador(e.target.value)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#09090b',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="all">Todos los operadores</option>
                    {Array.from(new Set(surveys.map((s) => s.encuestador).filter(Boolean))).map((enc) => (
                      <option key={enc} value={enc}>
                        {enc}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selector dinámico de Etiqueta flotante sobre los puntos del mapa */}
                <div
                  className="map-operator-filter"
                  style={{
                    borderColor: mapLabelField !== 'none' ? '#18181b' : '#d4d4d8',
                  }}
                >
                  <Tag size={12} color={mapLabelField !== 'none' ? '#09090b' : '#52525b'} style={{ flexShrink: 0 }} />
                  <select
                    aria-label="Etiqueta visible sobre cada punto del mapa"
                    value={mapLabelField}
                    onChange={(e) => handleMapLabelFieldChange(e.target.value)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#09090b',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      outline: 'none',
                      cursor: 'pointer',
                      maxWidth: 210,
                    }}
                  >
                    <option value="none">Etiqueta en mapa: Ninguna</option>
                    {mapLabelableQuestions.length > 0 && (
                      <optgroup label={`Preguntas (${mapLabelableQuestions.length})`}>
                        {mapLabelableQuestions.map((q) => (
                          <option key={q.id} value={`q:${q.id}`}>
                            {q.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Datos del punto">
                      <option value="sys_referencia">Referencia / Punto</option>
                      <option value="sys_status">Clasificación</option>
                      <option value="sys_operator">Operador</option>
                      <option value="sys_zona">Zona / Sector</option>
                    </optgroup>
                  </select>
                </div>
              </div>

              {/* Controles de Mapa */}
              <div className="map-controls-bar custom-scrollbar">
                {[
                  { id: 'satellite', label: 'Satélite HD', Icon: Home },
                  { id: 'google', label: 'Mapa', Icon: MapIcon },
                  { id: 'osm', label: 'Calles', Icon: Layers },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMapStyle(id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '5px 9px',
                      borderRadius: 3,
                      border: mapStyle === id ? '1px solid #d4d4d8' : '1px solid transparent',
                      background: mapStyle === id ? '#f4f4f5' : 'transparent',
                      color: mapStyle === id ? '#18181b' : '#71717a',
                      fontSize: '0.71rem',
                      fontWeight: mapStyle === id ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    <Icon size={12} />
                    <span>{label}</span>
                  </button>
                ))}

                <div style={{ width: 1, height: 18, background: '#e4e4e7', margin: '0 2px' }} />

                <button
                  type="button"
                  onClick={() => setShowEncuestadores(!showEncuestadores)}
                  title={
                    anomalousLiveEncuestadores.length > 0
                      ? `${anomalousLiveEncuestadores.length} señal(es) anómala(s) de Wi-Fi/VPN en otro continente filtrada(s)`
                      : 'Mostrar u ocultar operadores en vivo'
                  }
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '5px 9px',
                    borderRadius: 2,
                    border: `1px solid ${showEncuestadores ? '#09090b' : '#d4d4d8'}`,
                    background: showEncuestadores ? '#f4f4f5' : '#ffffff',
                    color: showEncuestadores ? '#09090b' : '#71717a',
                    fontSize: '0.71rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: showEncuestadores ? '#09090b' : '#a1a1aa' }} />
                  <span>En Vivo ({visibleLiveEncuestadores.length})</span>
                </button>

                {customGeoJSON ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                    <button
                      type="button"
                      onClick={() => setShowGeoJSON(!showGeoJSON)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '5px 9px',
                        borderRadius: 2,
                        border: `1px solid ${showGeoJSON ? '#09090b' : '#d4d4d8'}`,
                        background: showGeoJSON ? '#f4f4f5' : '#ffffff',
                        color: showGeoJSON ? '#09090b' : '#71717a',
                        fontSize: '0.71rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <span>GeoJSON ({customGeoJSON.features.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveGeoJSON}
                      title="Quitar capa GeoJSON"
                      style={{ background: 'transparent', border: 'none', color: '#52525b', cursor: 'pointer', padding: 4, display: 'flex' }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Cargar capa opcional de zonas (.geojson / .json)"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '5px 9px',
                      borderRadius: 2,
                      border: '1px solid #d4d4d8',
                      background: '#ffffff',
                      color: '#27272a',
                      fontSize: '0.71rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <Upload size={12} />
                    <span>GeoJSON</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowLegendOverlay((v) => !v)}
                  title={showLegendOverlay ? 'Ocultar cuadro de clasificación' : 'Mostrar cuadro de clasificación'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '5px 9px',
                    borderRadius: 2,
                    border: `1px solid ${showLegendOverlay ? '#09090b' : '#d4d4d8'}`,
                    background: showLegendOverlay ? '#f4f4f5' : '#ffffff',
                    color: showLegendOverlay ? '#09090b' : '#71717a',
                    fontSize: '0.71rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {showLegendOverlay ? <Eye size={12} /> : <EyeOff size={12} />}
                  <span>Leyenda</span>
                </button>

                <button
                  type="button"
                  onClick={handleLocateAdmin}
                  title="Mi ubicación GPS"
                  style={{
                    background: '#fafafa',
                    border: '1px solid #d4d4d8',
                    borderRadius: 2,
                    padding: '5px 7px',
                    color: '#09090b',
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                >
                  <Crosshair size={13} />
                </button>
                <button
                  type="button"
                  onClick={handleFitAllData}
                  title="Ajustar vista a todos los registros"
                  style={{
                    background: '#fafafa',
                    border: '1px solid #d4d4d8',
                    borderRadius: 2,
                    padding: '5px 7px',
                    color: '#09090b',
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                >
                  <Navigation size={13} />
                </button>
              </div>
            </div>

            {/* Leyenda Corporativa Arquitectónica (Editable y Ocultable) */}
            {showLegendOverlay && (
              <div
                className="map-legend-box"
                style={{
                  background: 'rgba(255, 255, 255, 0.98)',
                  border: '1px solid #e4e4e7',
                  borderRadius: 6,
                  padding: '11px 13px',
                  fontSize: '0.71rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  boxShadow: '0 4px 16px rgba(0,0,0,0.08)',
                  color: '#27272a',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingBottom: 5, marginBottom: 2, borderBottom: '1px solid #e4e4e7' }}>
                  <span style={{ fontWeight: 700, color: '#09090b', textTransform: 'uppercase', fontSize: '0.62rem', letterSpacing: '0.09em' }}>
                    {formConfig?.classificationTitle || 'Clasificación · ENSING'}
                  </span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    <button
                      type="button"
                      title="Modificar u ocultar clasificaciones"
                      onClick={() => {
                        setOpenClassificationsInBuilder(true);
                        setActiveTab('builder');
                      }}
                      style={{
                        background: '#fafafa',
                        border: '1px solid #d4d4d8',
                        borderRadius: 2,
                        width: 20,
                        height: 20,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#27272a',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <Sliders size={10} />
                    </button>
                    <button
                      type="button"
                      title="Ocultar leyenda del mapa"
                      onClick={() => setShowLegendOverlay(false)}
                      style={{
                        background: '#fafafa',
                        border: '1px solid #d4d4d8',
                        borderRadius: 2,
                        width: 20,
                        height: 20,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#52525b',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <EyeOff size={10} />
                    </button>
                  </div>
                </div>

                {semaforoCategories.length === 0 ? (
                  <span style={{ fontSize: '0.68rem', color: '#71717a' }}>Todas las clasificaciones están ocultas</span>
                ) : (
                  semaforoCategories.map((cat) => (
                    <div key={cat.key} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <StatusDot conf={cat.conf} size={7} />
                      <span style={{ fontWeight: 500 }}>{cat.label}</span>
                    </div>
                  ))
                )}

                {formConfig?.showLiveOperatorInLegend !== false && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 3, paddingTop: 6, borderTop: '1px solid #e4e4e7' }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#09090b', border: '1.5px solid #ffffff', boxShadow: '0 0 0 1px #09090b' }} />
                    <span style={{ color: '#09090b', fontWeight: 600 }}>Punto Negro: Operador en vivo</span>
                  </div>
                )}
              </div>
            )}

            {/* Panel de Detalle del Registro Seleccionado (Lateral en escritorio / Hoja inferior en celular) */}
            <AnimatePresence>
              {selectedPoint && (
                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 18 }}
                  transition={{ duration: 0.16 }}
                  className="map-detail-drawer"
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e4e4e7',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.12)',
                    color: '#18181b',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                  }}
                >
                  {(() => {
                    const stKey = normalizeStatusKey(selectedPoint.status || selectedPoint.resultado_voto);
                    const conf = statusConfig[stKey] || statusConfig.seguimiento;
                    const answerEntries = Object.entries(selectedPoint.answers || {}).filter(
                      ([, v]) => formatAnswerText(v) !== ''
                    );

                    return (
                      <>
                        <div
                          style={{
                            padding: '13px 16px',
                            borderBottom: '1px solid #e4e4e7',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            background: '#ffffff',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>
                              Ficha de Registro
                            </div>
                            <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: '#09090b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {selectedPoint.referencia || 'Punto Registrado'}
                            </h3>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 5 }}>
                              <StatusDot conf={conf} size={7} />
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#3f3f46', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                {conf.label}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleCloseDetail}
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 2,
                              background: '#ffffff',
                              border: '1px solid #d4d4d8',
                              color: '#3f3f46',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <X size={14} />
                          </button>
                        </div>

                        <div
                          className="custom-scrollbar"
                          style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.78rem' }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#27272a' }}>
                            <Users size={13} color="#71717a" />
                            <span><strong style={{ color: '#09090b' }}>Operador:</strong> {selectedPoint.encuestador || 'N/A'}</span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#27272a' }}>
                            <Clock size={13} color="#71717a" />
                            <span>
                              <strong style={{ color: '#09090b' }}>Fecha:</strong>{' '}
                              {new Date(selectedPoint.ts || selectedPoint.created_at).toLocaleString('es-EC')}
                            </span>
                          </div>

                          {selectedPoint.zona && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#27272a' }}>
                              <MapPin size={13} color="#71717a" />
                              <span><strong style={{ color: '#09090b' }}>Zona / Sector:</strong> {selectedPoint.zona}</span>
                            </div>
                          )}

                          {isPhotoValue(selectedPoint.photo_url) && (
                            <div style={{ marginTop: 4 }}>
                              <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: 6 }}>
                                Evidencia Fotográfica
                              </div>
                              <img
                                src={selectedPoint.photo_url}
                                alt="Evidencia fotográfica"
                                onClick={() =>
                                  setPreviewPhoto({
                                    src: selectedPoint.photo_url,
                                    title: selectedPoint.referencia || 'Evidencia Fotográfica',
                                  })
                                }
                                style={{
                                  width: '100%',
                                  maxHeight: 180,
                                  objectFit: 'cover',
                                  borderRadius: 4,
                                  border: '1px solid #e4e4e7',
                                  cursor: 'pointer',
                                  display: 'block',
                                }}
                              />
                            </div>
                          )}

                          {answerEntries.length > 0 && (
                            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.09em', paddingTop: 10, borderTop: '1px solid #e4e4e7' }}>
                                Respuestas Registradas
                              </div>
                              {answerEntries.map(([qId, val]) => {
                                const qDef = (formConfig?.questions || []).find((q) => q.id === qId);
                                const label = qDef?.label || selectedPoint.question_labels?.[qId] || qId;
                                const isImg = isPhotoValue(val);
                                return (
                                  <div key={qId} style={{ background: '#fafafa', padding: '8px 10px', borderRadius: 4, border: '1px solid #e4e4e7' }}>
                                    <strong style={{ fontSize: '0.67rem', color: '#71717a', display: 'block', marginBottom: isImg ? 6 : 2, fontWeight: 600 }}>
                                      {label}
                                    </strong>
                                    {isImg ? (
                                      <img
                                        src={val}
                                        alt={label}
                                        onClick={() => setPreviewPhoto({ src: val, title: `${selectedPoint.referencia || 'Registro'} · ${label}` })}
                                        style={{
                                          width: '100%',
                                          maxHeight: 160,
                                          objectFit: 'cover',
                                          borderRadius: 4,
                                          border: '1px solid #e4e4e7',
                                          cursor: 'pointer',
                                          display: 'block',
                                        }}
                                      />
                                    ) : (
                                      <span style={{ fontSize: '0.79rem', color: '#09090b', fontWeight: 600 }}>
                                        {formatAnswerText(val)}
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {selectedPoint.observaciones && (
                            <div style={{ background: '#fafafa', padding: '8px 10px', borderRadius: 2, border: '1px solid #e4e4e7' }}>
                              <strong style={{ fontSize: '0.67rem', color: '#71717a', display: 'block', marginBottom: 2, fontWeight: 600 }}>Observaciones</strong>
                              <span style={{ fontSize: '0.78rem', color: '#27272a' }}>{selectedPoint.observaciones}</span>
                            </div>
                          )}

                          {selectedPoint.hasCoords && (
                            <div style={{ fontSize: '0.7rem', color: '#71717a', fontFamily: 'monospace', marginTop: 4, paddingTop: 8, borderTop: '1px solid #f4f4f5' }}>
                              GPS: {Number(selectedPoint.lat).toFixed(6)}, {Number(selectedPoint.lng).toFixed(6)}
                              {(selectedPoint.gps_accuracy != null || selectedPoint.gps_source === 'manual_pin') && (
                                <span style={{ display: 'block', fontFamily: 'inherit', marginTop: 3, fontWeight: 600, color: '#3f3f46' }}>
                                  {getAccuracyQuality(selectedPoint.gps_accuracy, selectedPoint.gps_source).label}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        <div style={{ padding: '10px 14px', borderTop: '1px solid #e4e4e7', background: '#fafafa', display: 'flex', gap: 8 }}>
                          {selectedPoint.hasCoords && (
                            <button
                              type="button"
                              onClick={() => mapInstanceRef.current?.flyTo([selectedPoint.lat, selectedPoint.lng], 20, { animate: true, duration: 0.7 })}
                              className="btn-primary-hover"
                              style={{
                                flex: 1,
                                height: 34,
                                borderRadius: 2,
                                border: '1px solid #09090b',
                                background: '#09090b',
                                color: '#ffffff',
                                fontWeight: 600,
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                              }}
                            >
                              Acercar Zoom
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleCloseDetail}
                            className="btn-secondary-hover"
                            style={{
                              height: 34,
                              padding: '0 14px',
                              borderRadius: 2,
                              border: '1px solid #d4d4d8',
                              background: '#ffffff',
                              color: '#27272a',
                              fontWeight: 600,
                              fontSize: '0.74rem',
                              cursor: 'pointer',
                            }}
                          >
                            Cerrar
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* MÓDULO 2: CONSTRUCTOR DE PREGUNTAS */}
          {activeTab === 'builder' && (
            <FormBuilder
              formConfig={formConfig}
              onSave={handleSaveFormConfig}
              onPreviewField={onSwitchToFieldView}
              defaultOpenClassifications={openClassificationsInBuilder}
            />
          )}

          {/* MÓDULO 3: ANALÍTICA Y BASE DE DATOS */}
          {activeTab === 'stats' && (
            <div style={{ flex: 1, overflowY: 'auto', background: '#f9fafb' }} className="custom-scrollbar admin-content-pad">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, marginBottom: 20, paddingBottom: 14, borderBottom: '1px solid #e4e4e7' }}>
                <div>
                  <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 4 }}>
                    Informe Ejecutivo · ENSING
                  </div>
                  <h2 style={{ fontSize: '1.18rem', fontWeight: 700, margin: 0, color: '#09090b' }}>
                    Analítica Consolidada y Base de Datos
                  </h2>
                  <p style={{ fontSize: '0.76rem', color: '#71717a', margin: '3px 0 0' }}>
                    {formConfig?.projectName} · {surveys.length} {surveys.length === 1 ? 'registro consolidado' : 'registros consolidados'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="btn-primary-hover"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 2,
                    border: '1px solid #09090b',
                    background: '#09090b',
                    color: '#ffffff',
                    fontWeight: 600,
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                  }}
                >
                  <FileSpreadsheet size={14} />
                  <span>Descargar Excel Completo (.xlsx)</span>
                </button>
              </div>

              {/* Balance de Clasificación */}
              <div style={S.card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 3 }}>
                      Distribución General
                    </div>
                    <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 700, color: '#09090b' }}>
                      Balance de Clasificación en Campo
                    </h3>
                  </div>
                  {winningCategory && totalSurveys > 0 && (
                    <div style={{ padding: '5px 10px', borderRadius: 2, background: '#fafafa', border: '1px solid #e4e4e7', display: 'flex', alignItems: 'center', gap: 7 }}>
                      <StatusDot conf={winningCategory.conf} size={7} />
                      <span style={{ fontSize: '0.73rem', fontWeight: 600, color: '#09090b' }}>
                        Predominante: {winningCategory.label} ({winningPct}%)
                      </span>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                  {semaforoCategories.map((cat) => {
                    const pct = totalSurveys > 0 ? Math.round((cat.count / totalSurveys) * 100) : 0;
                    return (
                      <div key={cat.key}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', fontWeight: 600, marginBottom: 5 }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#09090b' }}>
                            <StatusDot conf={cat.conf} size={7} />
                            <span>{cat.label}</span>
                          </span>
                          <span style={{ color: '#09090b', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                            {cat.count} <span style={{ color: '#71717a', fontWeight: 500 }}>({pct}%)</span>
                          </span>
                        </div>
                        <div style={{ height: 5, borderRadius: 1, background: '#f4f4f5', overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${pct}%`, background: cat.key === 'ausente' ? '#52525b' : cat.conf.color, borderRadius: 1, transition: 'width 0.4s ease' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Analíticas Dinámicas por Pregunta */}
              {dynamicQuestionAnalytics.length > 0 && (
                <div className="analytics-grid">
                  {dynamicQuestionAnalytics.map(({ question, totalResponses, average, rows }) => (
                    <div key={question.id} style={{ ...S.card, marginBottom: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid #f4f4f5' }}>
                        <div>
                          <h3 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 700, color: '#09090b', lineHeight: 1.35 }}>
                            {question.label}
                          </h3>
                          <p style={{ margin: '3px 0 0', fontSize: '0.71rem', color: '#71717a' }}>
                            {totalResponses} {totalResponses === 1 ? 'respuesta registrada' : 'respuestas registradas'}
                          </p>
                        </div>
                        {question.type === 'scale' && (
                          <span
                            style={{
                              padding: '3px 9px',
                              borderRadius: 4,
                              background: '#f9fafb',
                              border: '1px solid #e4e4e7',
                              color: '#18181b',
                              fontWeight: 700,
                              fontSize: '0.74rem',
                              whiteSpace: 'nowrap',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {average} / 5
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                        {rows.map((r, i) => (
                          <div key={r.option}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', fontWeight: 600, marginBottom: 4 }}>
                              <span style={{ color: '#27272a' }}>{r.option}</span>
                              <span style={{ color: '#09090b', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                {r.count} <span style={{ color: '#71717a', fontWeight: 500 }}>({r.pct}%)</span>
                              </span>
                            </div>
                            <div style={{ height: 5, borderRadius: 1, background: '#f4f4f5', overflow: 'hidden' }}>
                              <div
                                style={{
                                  height: '100%',
                                  width: `${r.pct}%`,
                                  background: i === 0 ? '#09090b' : '#71717a',
                                  borderRadius: 1,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Rendimiento por Operador */}
              <div style={S.card}>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 3 }}>
                    Desempeño Operativo
                  </div>
                  <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 700, color: '#09090b' }}>
                    Rendimiento por Operador
                  </h3>
                </div>
                <div className="touch-scroll-x">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#fafafa', borderTop: '1px solid #e4e4e7', borderBottom: '1px solid #d4d4d8', color: '#52525b' }}>
                        <th style={S.th}>Operador</th>
                        <th style={{ ...S.th, textAlign: 'center' }}>Total</th>
                        {visibleClassifications.map((c) => (
                          <th key={c.id} style={{ ...S.th, textAlign: 'center' }}>{c.badgeText}</th>
                        ))}
                        <th style={{ ...S.th, textAlign: 'center' }}>% Principal</th>
                        <th style={{ ...S.th, textAlign: 'center' }}>Estado GPS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {encuestadoresStats.length === 0 ? (
                        <tr>
                          <td colSpan={4 + visibleClassifications.length} style={{ padding: 20, textAlign: 'center', color: '#71717a' }}>
                            Sin actividad de operadores registrada.
                          </td>
                        </tr>
                      ) : (
                        encuestadoresStats.map((e, idx) => (
                          <tr key={e.email || idx} style={{ borderBottom: '1px solid #f4f4f5' }}>
                            <td style={S.td}>
                              <div style={{ fontWeight: 600, color: '#09090b' }}>{e.nombre}</div>
                              <div style={{ fontSize: '0.69rem', color: '#71717a' }}>{e.email}</div>
                            </td>
                            <td style={{ ...S.td, textAlign: 'center', fontWeight: 700, color: '#09090b' }}>{e.total}</td>
                            {visibleClassifications.map((c) => (
                              <td key={c.id} style={{ ...S.td, textAlign: 'center', color: '#3f3f46', fontWeight: 500 }}>
                                {e[c.id] || 0}
                              </td>
                            ))}
                            <td style={{ ...S.td, textAlign: 'center' }}>
                              <span style={{ padding: '2px 7px', borderRadius: 2, background: '#fafafa', border: '1px solid #d4d4d8', color: '#09090b', fontWeight: 700, fontSize: '0.72rem' }}>
                                {e.efectividad}%
                              </span>
                            </td>
                            <td style={{ ...S.td, textAlign: 'center' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', fontWeight: 600, color: e.isOnline ? '#09090b' : '#a1a1aa' }}>
                                <span style={{ width: 6, height: 6, borderRadius: '50%', background: e.isOnline ? '#16a34a' : '#d4d4d8' }} />
                                {e.isOnline ? 'En línea' : 'Inactivo'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Base de Datos Maestra */}
              <div style={S.card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                  <div>
                    <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 3 }}>
                      Auditoría y Trazabilidad
                    </div>
                    <h3 style={{ margin: 0, fontSize: '0.94rem', fontWeight: 700, color: '#09090b' }}>
                      Registro Maestro de Datos
                    </h3>
                    <p style={{ margin: '2px 0 0', fontSize: '0.73rem', color: '#71717a' }}>
                      Mostrando {filteredTableSurveys.length} de {surveys.length} registros
                      {totalActiveFiltersCount > 0 && (
                        <span style={{ color: '#18181b', fontWeight: 600 }}>
                          {' '}· {totalActiveFiltersCount} {totalActiveFiltersCount === 1 ? 'filtro activo' : 'filtros activos'}
                        </span>
                      )}
                    </p>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    {totalActiveFiltersCount > 0 && (
                      <button
                        type="button"
                        onClick={clearAllTableFilters}
                        className="btn-secondary-hover"
                        style={S.headerBtn}
                      >
                        <RotateCcw size={12} />
                        <span>Limpiar filtros</span>
                      </button>
                    )}

                    {totalActiveFiltersCount > 0 && filteredTableSurveys.length > 0 && (
                      <button
                        type="button"
                        onClick={handleExportFilteredExcel}
                        className="btn-secondary-hover"
                        style={S.headerBtn}
                      >
                        <FileSpreadsheet size={12} />
                        <span>Exportar filtrados ({filteredTableSurveys.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Barra unificada: búsqueda + selector dinámico de TODOS los campos/preguntas + valor adaptativo */}
                {(() => {
                  const activeField = filterFieldMap[selectedFilterField] || availableFilterFields[0];
                  const curVal = activeField ? activeFilters[activeField.key] : '';
                  const questionFieldsList = availableFilterFields.filter((f) => f.group === 'question');
                  const systemFieldsList = availableFilterFields.filter((f) => f.group === 'system');

                  return (
                    <>
                      <div className="table-filters-unified" style={{ marginBottom: activeFilterChips.length > 0 ? 10 : 14 }}>
                        <div className="table-filter-search-cell">
                          <label style={S.filterMiniLabel}>Búsqueda rápida</label>
                          <div style={{ position: 'relative' }}>
                            <Search size={13} color="#71717a" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
                            <input
                              type="text"
                              placeholder="Buscar en registros o respuestas..."
                              value={tableSearch}
                              onChange={(e) => setTableSearch(e.target.value)}
                              style={{
                                ...S.filterInput,
                                paddingLeft: 33,
                                borderColor: tableSearch.trim() ? '#18181b' : '#d4d4d8',
                              }}
                            />
                          </div>
                        </div>

                        <div>
                          <label style={{ ...S.filterMiniLabel, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <Filter size={10} />
                            <span>Filtrar por campo / pregunta</span>
                          </label>
                          <select
                            value={activeField?.key || ''}
                            onChange={(e) => setSelectedFilterField(e.target.value)}
                            style={{
                              ...S.filterInput,
                              fontWeight: 600,
                              borderColor: curVal ? '#18181b' : '#d4d4d8',
                            }}
                          >
                            {questionFieldsList.length > 0 && (
                              <optgroup label={`Preguntas del formulario (${questionFieldsList.length})`}>
                                {questionFieldsList.map((f) => (
                                  <option key={f.key} value={f.key}>
                                    {f.label}
                                    {f.kind === 'date_range' ? ' (Desde / Hasta)' : ''}
                                    {activeFilters[f.key] ? ' ●' : ''}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <optgroup label="Campos del registro">
                              {systemFieldsList.map((f) => (
                                <option key={f.key} value={f.key}>
                                  {f.label}
                                  {f.kind === 'date_range' ? ' (Desde / Hasta)' : ''}
                                  {activeFilters[f.key] ? ' ●' : ''}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        </div>

                        {activeField && (
                          <div>
                            {activeField.kind === 'date_range' ? (
                              <>
                                <label style={{ ...S.filterMiniLabel, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                  <Calendar size={10} />
                                  <span>{activeField.label}</span>
                                </label>
                                <div className="date-range-pair">
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      height: 36,
                                      borderRadius: 4,
                                      border: `1px solid ${typeof curVal === 'object' && curVal?.from ? '#18181b' : '#d4d4d8'}`,
                                      background: '#ffffff',
                                      padding: '0 6px 0 8px',
                                      boxSizing: 'border-box',
                                      gap: 5,
                                    }}
                                  >
                                    <span style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.04em', flexShrink: 0 }}>
                                      Desde
                                    </span>
                                    <input
                                      type="date"
                                      aria-label={`${activeField.label} desde`}
                                      value={(typeof curVal === 'object' && curVal?.from) || ''}
                                      max={(typeof curVal === 'object' && curVal?.to) || undefined}
                                      onChange={(e) =>
                                        updateFilterValue(activeField.key, {
                                          from: e.target.value,
                                          to: (typeof curVal === 'object' && curVal?.to) || '',
                                        })
                                      }
                                      style={{
                                        border: 'none',
                                        outline: 'none',
                                        background: 'transparent',
                                        width: '100%',
                                        minWidth: 0,
                                        height: '100%',
                                        fontSize: '0.73rem',
                                        color: '#18181b',
                                        fontFamily: 'inherit',
                                      }}
                                    />
                                  </div>
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      height: 36,
                                      borderRadius: 4,
                                      border: `1px solid ${typeof curVal === 'object' && curVal?.to ? '#18181b' : '#d4d4d8'}`,
                                      background: '#ffffff',
                                      padding: '0 6px 0 8px',
                                      boxSizing: 'border-box',
                                      gap: 5,
                                    }}
                                  >
                                    <span style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.04em', flexShrink: 0 }}>
                                      Hasta
                                    </span>
                                    <input
                                      type="date"
                                      aria-label={`${activeField.label} hasta`}
                                      value={(typeof curVal === 'object' && curVal?.to) || ''}
                                      min={(typeof curVal === 'object' && curVal?.from) || undefined}
                                      onChange={(e) =>
                                        updateFilterValue(activeField.key, {
                                          from: (typeof curVal === 'object' && curVal?.from) || '',
                                          to: e.target.value,
                                        })
                                      }
                                      style={{
                                        border: 'none',
                                        outline: 'none',
                                        background: 'transparent',
                                        width: '100%',
                                        minWidth: 0,
                                        height: '100%',
                                        fontSize: '0.73rem',
                                        color: '#18181b',
                                        fontFamily: 'inherit',
                                      }}
                                    />
                                  </div>
                                </div>
                              </>
                            ) : activeField.kind === 'select' || activeField.kind === 'photo' ? (
                              <>
                                <label
                                  title={activeField.label}
                                  style={{ ...S.filterMiniLabel, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                >
                                  Valor · {activeField.label}
                                </label>
                                <select
                                  value={typeof curVal === 'string' ? curVal : ''}
                                  onChange={(e) => updateFilterValue(activeField.key, e.target.value)}
                                  style={{
                                    ...S.filterInput,
                                    borderColor: curVal ? '#18181b' : '#d4d4d8',
                                  }}
                                >
                                  <option value="">Todos los valores</option>
                                  {(activeField.options || []).map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </>
                            ) : (
                              <>
                                <label
                                  title={activeField.label}
                                  style={{ ...S.filterMiniLabel, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                                >
                                  Valor · {activeField.label}
                                </label>
                                <input
                                  type="text"
                                  list={activeField.suggestions?.length ? `df-list-${activeField.key}` : undefined}
                                  placeholder={`Filtrar por ${activeField.label.toLowerCase()}...`}
                                  value={typeof curVal === 'string' ? curVal : ''}
                                  onChange={(e) => updateFilterValue(activeField.key, e.target.value)}
                                  style={{
                                    ...S.filterInput,
                                    borderColor: typeof curVal === 'string' && curVal.trim() ? '#18181b' : '#d4d4d8',
                                  }}
                                />
                                {activeField.suggestions?.length > 0 && (
                                  <datalist id={`df-list-${activeField.key}`}>
                                    {activeField.suggestions.map((opt) => (
                                      <option key={opt} value={opt} />
                                    ))}
                                  </datalist>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Etiquetas de filtros activos combinados (clic para editar, X para quitar) */}
                      {activeFilterChips.length > 0 && (
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: 6,
                            padding: '8px 10px',
                            marginBottom: 14,
                            background: '#f9fafb',
                            border: '1px solid #eaecf0',
                            borderRadius: 6,
                          }}
                        >
                          <span style={{ fontSize: '0.62rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.08em', marginRight: 2 }}>
                            Filtros activos:
                          </span>
                          {activeFilterChips.map((chip) => (
                            <span
                              key={chip.key}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                padding: '3px 6px 3px 9px',
                                borderRadius: 4,
                                background: '#ffffff',
                                border: `1px solid ${selectedFilterField === chip.key ? '#18181b' : '#d4d4d8'}`,
                                fontSize: '0.72rem',
                                color: '#18181b',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedFilterField(chip.key)}
                                title="Clic para editar este filtro"
                                style={{
                                  border: 'none',
                                  background: 'transparent',
                                  padding: 0,
                                  cursor: 'pointer',
                                  color: 'inherit',
                                  font: 'inherit',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <span style={{ color: '#71717a', fontWeight: 600 }}>{chip.label}:</span>
                                <strong style={{ color: '#09090b', fontWeight: 600 }}>{chip.displayValue}</strong>
                              </button>
                              <button
                                type="button"
                                aria-label={`Quitar filtro ${chip.label}`}
                                onClick={() => updateFilterValue(chip.key, '')}
                                style={{
                                  width: 18,
                                  height: 18,
                                  borderRadius: 3,
                                  border: 'none',
                                  background: '#f4f4f5',
                                  color: '#52525b',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  padding: 0,
                                }}
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}

                <div className="show-mobile-only" style={{ fontSize: '0.67rem', color: '#71717a', marginBottom: 6 }}>
                  Deslice horizontalmente la tabla para ver todas las columnas.
                </div>

                <div style={{ maxHeight: 540 }} className="custom-scrollbar touch-scroll-x">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem', textAlign: 'left' }}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
                      <tr style={{ background: '#fafafa', borderTop: '1px solid #e4e4e7', borderBottom: '1px solid #d4d4d8', color: '#52525b' }}>
                        <th style={S.th}>Clasificación</th>
                        <th style={S.th}>Referencia</th>
                        <th style={S.th}>Operador</th>
                        <th style={S.th}>Zona</th>
                        {activeQuestions.map((q) => (
                          <th key={q.id} style={{ ...S.th, maxWidth: 180 }}>{q.label}</th>
                        ))}
                        <th style={{ ...S.th, textAlign: 'center' }}>Foto</th>
                        <th style={S.th}>Fecha / Hora</th>
                        <th style={{ ...S.th, textAlign: 'center' }}>Mapa</th>
                        <th
                          style={{
                            ...S.th,
                            textAlign: 'center',
                            position: 'sticky',
                            right: 0,
                            zIndex: 12,
                            background: '#fafafa',
                            borderLeft: '1px solid #e4e4e7',
                            boxShadow: '-4px 0 8px rgba(0,0,0,0.03)',
                          }}
                        >
                          Acciones
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTableSurveys.length === 0 ? (
                        <tr>
                          <td colSpan={8 + activeQuestions.length} style={{ padding: 24, textAlign: 'center', color: '#71717a' }}>
                            No se encontraron registros con los filtros actuales.
                          </td>
                        </tr>
                      ) : (
                        filteredTableSurveys.map((s, idx) => {
                          const stKey = normalizeStatusKey(s.status || s.resultado_voto);
                          const conf = statusConfig[stKey] || statusConfig.seguimiento;
                          const dateStr = s.ts || s.created_at;
                          const rowPhoto =
                            (isPhotoValue(s.photo_url) ? s.photo_url : '') ||
                            Object.values(s.answers || {}).find((v) => isPhotoValue(v)) ||
                            '';
                          return (
                            <tr key={s.id || idx} style={{ borderBottom: '1px solid #f4f4f5', background: idx % 2 === 0 ? '#ffffff' : '#fafafa' }}>
                              <td style={{ ...S.td, whiteSpace: 'nowrap' }}>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 7,
                                    color: '#09090b',
                                    fontWeight: 600,
                                    fontSize: '0.73rem',
                                  }}
                                >
                                  <StatusDot conf={conf} size={7} />
                                  {conf.label}
                                </span>
                              </td>
                              <td style={{ ...S.td, fontWeight: 600, color: '#09090b' }}>{s.referencia || 'Punto'}</td>
                              <td style={{ ...S.td, whiteSpace: 'nowrap', color: '#27272a' }}>{s.encuestador || '-'}</td>
                              <td style={{ ...S.td, color: '#52525b' }}>{s.zona || '-'}</td>
                              {activeQuestions.map((q) => {
                                const rawVal = s.answers?.[q.id];
                                if (isPhotoValue(rawVal)) {
                                  return (
                                    <td key={q.id} style={{ ...S.td, whiteSpace: 'nowrap' }}>
                                      <button
                                        type="button"
                                        onClick={() => setPreviewPhoto({ src: rawVal, title: `${s.referencia || 'Registro'} · ${q.label}` })}
                                        className="btn-secondary-hover"
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                          padding: '3px 8px',
                                          borderRadius: 4,
                                          border: '1px solid #e4e4e7',
                                          background: '#ffffff',
                                          color: '#18181b',
                                          fontSize: '0.69rem',
                                          fontWeight: 600,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        <Camera size={11} /> Ver foto
                                      </button>
                                    </td>
                                  );
                                }
                                const txt = formatAnswerText(rawVal);
                                return (
                                  <td key={q.id} style={{ ...S.td, maxWidth: 200, color: txt ? '#09090b' : '#a1a1aa' }}>
                                    <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={txt}>
                                      {txt || '—'}
                                    </span>
                                  </td>
                                );
                              })}
                              <td style={{ ...S.td, textAlign: 'center', whiteSpace: 'nowrap' }}>
                                {rowPhoto ? (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewPhoto({ src: rowPhoto, title: s.referencia || 'Evidencia Fotográfica' })}
                                    className="btn-secondary-hover"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 5,
                                      padding: '3px 8px',
                                      borderRadius: 4,
                                      border: '1px solid #e4e4e7',
                                      background: '#ffffff',
                                      color: '#18181b',
                                      fontSize: '0.69rem',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <Camera size={11} /> Ver
                                  </button>
                                ) : (
                                  <span style={{ color: '#a1a1aa', fontSize: '0.69rem' }}>—</span>
                                )}
                              </td>
                              <td style={{ ...S.td, whiteSpace: 'nowrap', color: '#71717a' }}>
                                {dateStr ? new Date(dateStr).toLocaleString('es-EC', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'}
                              </td>
                              <td style={{ ...S.td, textAlign: 'center', whiteSpace: 'nowrap' }}>
                                {s.hasCoords ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveTab('map');
                                      setSelectedPoint(s);
                                      setTimeout(() => {
                                        mapInstanceRef.current?.flyTo([s.lat, s.lng], 18, { animate: true, duration: 0.7 });
                                      }, 180);
                                    }}
                                    className="btn-secondary-hover"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      padding: '4px 8px',
                                      borderRadius: 2,
                                      border: '1px solid #d4d4d8',
                                      background: '#ffffff',
                                      color: '#09090b',
                                      fontSize: '0.7rem',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <MapPin size={11} /> Ver
                                  </button>
                                ) : (
                                  <span style={{ color: '#a1a1aa', fontSize: '0.69rem' }}>Sin GPS</span>
                                )}
                              </td>
                              <td
                                style={{
                                  ...S.td,
                                  textAlign: 'center',
                                  whiteSpace: 'nowrap',
                                  position: 'sticky',
                                  right: 0,
                                  zIndex: 2,
                                  background: idx % 2 === 0 ? '#ffffff' : '#fafafa',
                                  borderLeft: '1px solid #eaecf0',
                                  boxShadow: '-4px 0 8px rgba(0,0,0,0.03)',
                                }}
                              >
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                  <button
                                    type="button"
                                    onClick={() => setEditingSurvey(s)}
                                    title="Editar registro"
                                    className="btn-secondary-hover"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      height: 27,
                                      padding: '0 8px',
                                      borderRadius: 4,
                                      border: '1px solid #d4d4d8',
                                      background: '#ffffff',
                                      color: '#18181b',
                                      fontSize: '0.69rem',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <Pencil size={11} />
                                    <span>Editar</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingSurveyId === s.id}
                                    onClick={() => handleDeleteSingleSurvey(s)}
                                    title="Eliminar registro"
                                    aria-label={`Eliminar ${s.referencia || 'registro'}`}
                                    className="btn-secondary-hover"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      width: 27,
                                      height: 27,
                                      padding: 0,
                                      borderRadius: 4,
                                      border: '1px solid #d4d4d8',
                                      background: '#ffffff',
                                      color: '#52525b',
                                      cursor: deletingSurveyId === s.id ? 'wait' : 'pointer',
                                      opacity: deletingSurveyId === s.id ? 0.5 : 1,
                                    }}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* MÓDULO 4: EQUIPO Y ACCESOS */}
          {activeTab === 'users' && (
            <div style={{ flex: 1, overflowY: 'auto', background: '#f9fafb' }} className="custom-scrollbar admin-content-pad">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, marginBottom: 20, paddingBottom: 14, borderBottom: '1px solid #e4e4e7' }}>
                <div>
                  <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 4 }}>
                    Directorio Corporativo · ENSING
                  </div>
                  <h2 style={{ fontSize: '1.18rem', fontWeight: 700, margin: 0, color: '#09090b' }}>
                    Equipo Operativo y Control de Accesos
                  </h2>
                  <p style={{ fontSize: '0.76rem', color: '#71717a', margin: '3px 0 0' }}>
                    Administración de credenciales de operadores de campo y administradores
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUserModal(true)}
                  className="btn-primary-hover"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 2,
                    border: '1px solid #09090b',
                    background: '#09090b',
                    color: '#ffffff',
                    fontWeight: 600,
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                  }}
                >
                  <UserPlus size={14} /> Nuevo Usuario
                </button>
              </div>

              <div className="users-grid">
                {encuestadoresStats.map((u) => (
                  <div
                    key={u.id || u.email}
                    style={{
                      background: '#ffffff',
                      border: '1px solid #eaecf0',
                      borderRadius: 6,
                      padding: 18,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
                      <div style={{ minWidth: 0 }}>
                        <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: '#18181b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.nombre}
                        </h4>
                        <span style={{ fontSize: '0.73rem', color: '#71717a', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.email}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: '0.6rem',
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: 4,
                          background: u.rol === 'admin' ? '#f4f4f5' : '#ffffff',
                          color: u.rol === 'admin' ? '#18181b' : '#52525b',
                          border: `1px solid ${u.rol === 'admin' ? '#d4d4d8' : '#e4e4e7'}`,
                          textTransform: 'uppercase',
                          letterSpacing: '0.07em',
                          flexShrink: 0,
                        }}
                      >
                        {u.rol === 'admin' ? 'Admin' : 'Operador'}
                      </span>
                    </div>

                    <div style={{ borderTop: '1px solid #f4f4f5', paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem' }}>
                      <span style={{ color: '#71717a' }}>Registros capturados</span>
                      <strong style={{ color: '#09090b', fontVariantNumeric: 'tabular-nums' }}>{u.total}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', marginTop: 6 }}>
                      <span style={{ color: '#71717a' }}>Tasa principal</span>
                      <strong style={{ color: '#09090b', fontVariantNumeric: 'tabular-nums' }}>{u.positivo || 0} ({u.efectividad}%)</strong>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, paddingTop: 10, borderTop: '1px solid #f4f4f5' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.69rem', fontWeight: 600, color: u.isOnline ? '#09090b' : '#a1a1aa' }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: u.isOnline ? '#16a34a' : '#d4d4d8' }} />
                        {u.isOnline ? 'Activo en campo' : 'Desconectado'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(u)}
                        className="btn-secondary-hover"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          background: '#ffffff',
                          border: '1px solid #d4d4d8',
                          color: '#52525b',
                          borderRadius: 2,
                          padding: '4px 10px',
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={11} /> Eliminar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── MODAL CREAR USUARIO (ESTÁNDAR EDITORIAL MONOCROMÁTICO) ── */}
      <AnimatePresence>
        {showUserModal && (
          <div
            onClick={() => setShowUserModal(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(24, 24, 27, 0.34)',
              backdropFilter: 'blur(2px)',
              zIndex: 1300,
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
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 430,
                maxWidth: '100%',
                maxHeight: '90dvh',
                overflowY: 'auto',
                background: '#ffffff',
                border: '1px solid #e4e4e7',
                borderRadius: 6,
                boxShadow: '0 20px 44px rgba(0,0,0,0.12)',
                color: '#18181b',
              }}
            >
              <div style={{ padding: '16px 22px 14px', borderBottom: '1px solid #e4e4e7', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 4 }}>
                    ENSING · Control de Accesos
                  </div>
                  <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#09090b' }}>
                    Registrar Nuevo Usuario
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUserModal(false)}
                  aria-label="Cerrar"
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 2,
                    border: '1px solid #e4e4e7',
                    background: '#ffffff',
                    color: '#52525b',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={14} />
                </button>
              </div>

              <form onSubmit={handleCreateUser} style={{ padding: '18px 22px 22px', display: 'flex', flexDirection: 'column', gap: 13 }}>
                <div>
                  <label style={S.modalLabel}>Rol asignado</label>
                  <div style={{ display: 'flex', gap: 4, padding: 3, background: '#f4f4f5', border: '1px solid #e4e4e7', borderRadius: 4 }}>
                    {[
                      { id: 'encuestador', label: 'Operador de Campo' },
                      { id: 'admin', label: 'Administrador' },
                    ].map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setNewUserRole(r.id)}
                        style={{
                          flex: 1,
                          height: 32,
                          borderRadius: 3,
                          border: newUserRole === r.id ? '1px solid #e4e4e7' : '1px solid transparent',
                          background: newUserRole === r.id ? '#ffffff' : 'transparent',
                          color: newUserRole === r.id ? '#18181b' : '#71717a',
                          fontWeight: 600,
                          fontSize: '0.75rem',
                          cursor: 'pointer',
                          boxShadow: newUserRole === r.id ? '0 1px 2px rgba(0,0,0,0.04)' : 'none',
                        }}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={S.modalLabel}>Nombre Completo</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Ana Torres"
                    value={newUserName}
                    onChange={(e) => setNewUserName(e.target.value)}
                    style={S.filterInput}
                  />
                </div>

                <div>
                  <label style={S.modalLabel}>Correo Electrónico</label>
                  <input
                    type="email"
                    required
                    placeholder="usuario@ensing.com"
                    value={newUserEmail}
                    onChange={(e) => setNewUserEmail(e.target.value)}
                    style={S.filterInput}
                  />
                </div>

                <div>
                  <label style={S.modalLabel}>Contraseña</label>
                  <input
                    type="password"
                    required
                    placeholder="••••••••"
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    style={S.filterInput}
                  />
                </div>

                {userModalStatus && (
                  <div
                    style={{
                      padding: '9px 12px',
                      borderRadius: 2,
                      background: '#fafafa',
                      border: '1px solid #e4e4e7',
                      borderLeft: `2px solid ${userModalStatus.ok ? '#09090b' : '#52525b'}`,
                      color: '#09090b',
                      fontSize: '0.76rem',
                      fontWeight: 500,
                    }}
                  >
                    {userModalStatus.msg}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6, paddingTop: 12, borderTop: '1px solid #f4f4f5' }}>
                  <button
                    type="button"
                    onClick={() => setShowUserModal(false)}
                    className="btn-secondary-hover"
                    style={{
                      height: 36,
                      padding: '0 14px',
                      borderRadius: 2,
                      border: '1px solid #d4d4d8',
                      background: '#ffffff',
                      color: '#27272a',
                      fontWeight: 600,
                      fontSize: '0.76rem',
                      cursor: 'pointer',
                    }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="btn-primary-hover"
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 2,
                      border: '1px solid #09090b',
                      background: '#09090b',
                      color: '#ffffff',
                      fontWeight: 600,
                      fontSize: '0.76rem',
                      cursor: 'pointer',
                    }}
                  >
                    Registrar Usuario
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── VISOR DE EVIDENCIA FOTOGRÁFICA AMPLIADA ── */}
      <AnimatePresence>
        {previewPhoto && (
          <div
            onClick={() => setPreviewPhoto(null)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(24, 24, 27, 0.56)',
              backdropFilter: 'blur(2px)',
              zIndex: 1400,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.14 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '90vw',
                maxHeight: '90vh',
                background: '#ffffff',
                border: '1px solid #e4e4e7',
                borderRadius: 6,
                overflow: 'hidden',
                boxShadow: '0 24px 54px rgba(0,0,0,0.2)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid #eaecf0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.58rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.11em' }}>
                    ENSING · Evidencia Fotográfica
                  </div>
                  <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#18181b', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {previewPhoto.title}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <a
                    href={previewPhoto.src}
                    download={`ENSING_evidencia_${Date.now()}.jpg`}
                    className="btn-secondary-hover"
                    style={{
                      height: 30,
                      padding: '0 10px',
                      borderRadius: 4,
                      border: '1px solid #d4d4d8',
                      background: '#ffffff',
                      color: '#18181b',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <Download size={12} /> Descargar
                  </a>
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto(null)}
                    aria-label="Cerrar"
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 4,
                      border: '1px solid #e4e4e7',
                      background: '#ffffff',
                      color: '#52525b',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
              <div style={{ background: '#f9fafb', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
                <img
                  src={previewPhoto.src}
                  alt={previewPhoto.title}
                  style={{ maxWidth: '84vw', maxHeight: '76vh', objectFit: 'contain', display: 'block', borderRadius: 4 }}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {editingSurvey && (
        <EditSurveyModal
          record={editingSurvey}
          formConfig={formConfig}
          onSave={handleSaveEditedSurvey}
          onClose={() => setEditingSurvey(null)}
        />
      )}
    </div>
  );
}

const S = {
  sidebarActionBtn: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '8px 18px',
    border: 'none',
    background: 'transparent',
    color: '#3f3f46',
    fontSize: '0.76rem',
    fontWeight: 500,
    cursor: 'pointer',
    textAlign: 'left',
  },
  headerBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    height: 30,
    padding: '0 10px',
    borderRadius: 4,
    border: '1px solid #e4e4e7',
    background: '#ffffff',
    color: '#18181b',
    fontSize: '0.72rem',
    fontWeight: 600,
    cursor: 'pointer',
  },
  card: {
    background: '#ffffff',
    border: '1px solid #eaecf0',
    borderRadius: 6,
    padding: '20px 22px',
    marginBottom: 18,
  },
  th: {
    padding: '10px 12px',
    fontWeight: 700,
    fontSize: '0.64rem',
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
  },
  td: {
    padding: '10px 12px',
  },
  filterInput: {
    width: '100%',
    height: 36,
    padding: '0 11px',
    borderRadius: 4,
    border: '1px solid #d4d4d8',
    background: '#ffffff',
    color: '#18181b',
    fontSize: '0.78rem',
    boxSizing: 'border-box',
    outline: 'none',
  },
  filterMiniLabel: {
    display: 'block',
    fontSize: '0.6rem',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
    color: '#52525b',
    marginBottom: 4,
  },
  modalLabel: {
    fontSize: '0.65rem',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
    color: '#52525b',
    display: 'block',
    marginBottom: 5,
  },
};
