import React, { useEffect, useRef, useState } from 'react';
import { X, Crosshair, Check, Navigation, Layers, Home } from 'lucide-react';
import L from 'leaflet';
import { calibrateGPSDetailed, getAccuracyQuality, isValidCoord } from '../services/gpsEngine';
import { notify } from './NotifyProvider';

/**
 * Selector y verificador de ubicación exacta sobre mapa satelital HD.
 * Permite al operador comprobar su posición GPS real (con radio de error ±m)
 * y tocar o arrastrar el pin al punto exacto cuando hay deriva por interiores o Wi-Fi/IP.
 */
export function LocationPickerModal({ initialCoords, onConfirm, onClose }) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const tileRef = useRef(null);

  const hasInitial = initialCoords && isValidCoord(initialCoords.lat, initialCoords.lng);
  const [coords, setCoords] = useState(
    hasInitial
      ? {
          lat: Number(initialCoords.lat),
          lng: Number(initialCoords.lng),
          accuracy: Number(initialCoords.accuracy || 15),
          source: initialCoords.source || 'gnss',
        }
      : { lat: -1.8312, lng: -78.1834, accuracy: 0, source: 'gnss' }
  );
  const [hasFix, setHasFix] = useState(hasInitial);
  const [mapStyle, setMapStyle] = useState('satellite'); // 'satellite' | 'google'
  const [calibrating, setCalibrating] = useState(false);

  const applyTiles = (map, style) => {
    if (!map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    const url =
      style === 'satellite'
        ? 'https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
        : 'https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}';
    tileRef.current = L.tileLayer(url, {
      maxZoom: 22,
      maxNativeZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    }).addTo(map);
  };

  const syncPin = (lat, lng, accuracy, source) => {
    const map = mapInstanceRef.current;
    if (!map || !isValidCoord(lat, lng)) return;

    if (!markerRef.current) {
      const pinIcon = L.divIcon({
        className: 'picker-pin',
        html: `
          <div style="
            width: 22px;
            height: 22px;
            border-radius: 50%;
            background: #0a0a0a;
            border: 3px solid #ffffff;
            box-shadow: 0 2px 10px rgba(0,0,0,0.55);
            display: flex;
            align-items: center;
            justify-content: center;
          ">
            <div style="width: 6px; height: 6px; border-radius: 50%; background: #ffffff;"></div>
          </div>
        `,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });

      const m = L.marker([lat, lng], { icon: pinIcon, draggable: true }).addTo(map);
      m.on('dragend', () => {
        const pos = m.getLatLng();
        setCoords({ lat: pos.lat, lng: pos.lng, accuracy: 1, source: 'manual_pin' });
        setHasFix(true);
        if (circleRef.current) {
          map.removeLayer(circleRef.current);
          circleRef.current = null;
        }
      });
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }

    if (circleRef.current) {
      map.removeLayer(circleRef.current);
      circleRef.current = null;
    }

    if (source !== 'manual_pin' && accuracy > 10) {
      circleRef.current = L.circle([lat, lng], {
        radius: Math.min(accuracy, 1500),
        color: '#0a0a0a',
        weight: 1.5,
        dashArray: '4 4',
        fillColor: '#0a0a0a',
        fillOpacity: 0.1,
      }).addTo(map);
    }
  };

  const mountedRef = useRef(true);

  const handleRecalibrate = async ({ silent = false } = {}) => {
    setCalibrating(true);
    const res = await calibrateGPSDetailed({
      targetAccuracyMeters: 10,
      maxWaitMs: 9000,
      existingCoords: hasFix ? coords : null,
      ignoreExisting: !silent,
    });
    if (!mountedRef.current) return;
    setCalibrating(false);

    if (res.coords && isValidCoord(res.coords.lat, res.coords.lng) && !res.reusedExisting) {
      setCoords(res.coords);
      setHasFix(true);
      syncPin(res.coords.lat, res.coords.lng, res.coords.accuracy, res.coords.source);
      mapInstanceRef.current?.flyTo(
        [res.coords.lat, res.coords.lng],
        res.coords.accuracy <= 40 ? 19 : res.coords.accuracy <= 120 ? 17 : 15,
        { animate: true, duration: 0.7 }
      );

      if (!silent) {
        if (res.fallbackUsed || res.coords.source === 'network') {
          notify.info(
            'Ubicación aproximada por red',
            `Precisión estimada: ±${Math.round(res.coords.accuracy)} m. Toque directamente el mapa o arrastre el marcador al punto exacto.`,
            { category: 'GEOLOCALIZACIÓN' }
          );
        } else {
          notify.success(
            'Señal GNSS calibrada',
            `Coordenadas actualizadas con margen de ±${Math.round(res.coords.accuracy)} m.`,
            { category: 'GEOLOCALIZACIÓN' }
          );
        }
      }
    } else if (!silent && res.errorCode === 1) {
      notify.warning(
        'Permiso de ubicación restringido',
        'Habilite el permiso de ubicación en el navegador o toque directamente el mapa para fijar el punto exacto.',
        { category: 'GEOLOCALIZACIÓN' }
      );
    } else if (!silent) {
      notify.warning(
        'Señal satelital no disponible en este equipo',
        'El dispositivo no devolvió una lectura activa. Toque directamente el mapa o arrastre el marcador al punto exacto.',
        { category: 'GEOLOCALIZACIÓN' }
      );
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    if (!mapRef.current || mapInstanceRef.current) return;
    const map = L.map(mapRef.current, { zoomControl: true, maxZoom: 22 }).setView(
      [coords.lat, coords.lng],
      hasInitial ? 18 : 6
    );
    applyTiles(map, mapStyle);
    mapInstanceRef.current = map;

    if (hasInitial) {
      syncPin(coords.lat, coords.lng, coords.accuracy, coords.source);
    }

    map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      setCoords({ lat, lng, accuracy: 1, source: 'manual_pin' });
      setHasFix(true);
      syncPin(lat, lng, 1, 'manual_pin');
    });

    setTimeout(() => map.invalidateSize(), 150);

    // Si el selector se abre sin ubicación o con señal aproximada de red (>40m), calibrar GNSS automáticamente
    if (!hasInitial || (initialCoords.source !== 'manual_pin' && Number(initialCoords.accuracy || 999) > 40)) {
      handleRecalibrate({ silent: true });
    }

    return () => {
      mountedRef.current = false;
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (mapInstanceRef.current) {
      applyTiles(mapInstanceRef.current, mapStyle);
    }
  }, [mapStyle]);

  const quality = getAccuracyQuality(coords.accuracy, coords.source);

  return (
    <div
      className="location-picker-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(24, 24, 27, 0.36)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        className="location-picker-card"
        style={{
          background: '#ffffff',
          border: '1px solid #e4e4e7',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 48px rgba(0,0,0,0.14)',
        }}
      >
        {/* Cabecera editorial blanca */}
        <div
          style={{
            padding: 'calc(12px + env(safe-area-inset-top, 0px)) 16px 12px',
            background: '#ffffff',
            borderBottom: '1px solid #e4e4e7',
            color: '#09090b',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div>
            <div style={{ fontSize: '0.58rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 3 }}>
              ENSING · Geolocalización
            </div>
            <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700, color: '#09090b' }}>
              Verificar y Ajustar Ubicación Exacta
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.7rem', color: '#71717a' }}>
              Toque el mapa o arrastre el marcador al punto exacto de captura
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{
              background: '#ffffff',
              border: '1px solid #d4d4d8',
              color: '#3f3f46',
              width: 28,
              height: 28,
              borderRadius: 2,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Barra de estado de precisión + capa */}
        <div
          style={{
            padding: '8px 14px',
            background: '#fafafa',
            borderBottom: '1px solid #e4e4e7',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.71rem',
              fontWeight: 600,
              color: '#09090b',
              background: '#ffffff',
              border: '1px solid #d4d4d8',
              padding: '3px 9px',
              borderRadius: 2,
            }}
          >
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: hasFix ? quality.color : '#a1a1aa' }} />
            {hasFix ? quality.label : 'Toque el mapa o calibre el GPS'}
          </span>

          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              onClick={() => setMapStyle(mapStyle === 'satellite' ? 'google' : 'satellite')}
              className="btn-secondary-hover"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '4px 9px',
                borderRadius: 2,
                border: '1px solid #d4d4d8',
                background: '#ffffff',
                color: '#09090b',
                fontSize: '0.7rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {mapStyle === 'satellite' ? <Layers size={11} /> : <Home size={11} />}
              <span>{mapStyle === 'satellite' ? 'Ver Mapa' : 'Satélite HD'}</span>
            </button>
            <button
              type="button"
              disabled={calibrating}
              onClick={() => handleRecalibrate()}
              className="btn-secondary-hover"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '4px 10px',
                borderRadius: 4,
                border: '1px solid #d4d4d8',
                background: '#ffffff',
                color: '#18181b',
                fontSize: '0.7rem',
                fontWeight: 600,
                cursor: calibrating ? 'not-allowed' : 'pointer',
              }}
            >
              <Crosshair size={11} className={calibrating ? 'spin' : ''} />
              <span>{calibrating ? 'Calibrando…' : 'Calibrar GPS'}</span>
            </button>
          </div>
        </div>

        {/* Contenedor Mapa */}
        <div style={{ flex: 1, position: 'relative' }}>
          <div ref={mapRef} style={{ width: '100%', height: '100%' }} />
        </div>

        {/* Pie con coordenadas y confirmación */}
        <div
          style={{
            padding: '11px 14px calc(12px + env(safe-area-inset-bottom, 0px))',
            background: '#ffffff',
            borderTop: '1px solid #e4e4e7',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: '0.71rem', color: '#52525b', fontFamily: 'monospace' }}>
            {hasFix
              ? `${Number(coords.lat).toFixed(6)}, ${Number(coords.lng).toFixed(6)}`
              : 'Sin coordenadas seleccionadas'}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary-hover"
              style={{
                height: 34,
                padding: '0 12px',
                borderRadius: 2,
                border: '1px solid #d4d4d8',
                background: '#ffffff',
                color: '#3f3f46',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!hasFix}
              onClick={() =>
                onConfirm({
                  lat: Number(coords.lat),
                  lng: Number(coords.lng),
                  accuracy: Number(coords.accuracy || 1),
                  source: coords.source || 'manual_pin',
                  timestamp: Date.now(),
                })
              }
              className="btn-primary-hover"
              style={{
                height: 34,
                padding: '0 15px',
                borderRadius: 4,
                border: `1px solid ${hasFix ? '#18181b' : '#e4e4e7'}`,
                background: hasFix ? '#18181b' : '#f4f4f5',
                color: hasFix ? '#ffffff' : '#a1a1aa',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: hasFix ? 'pointer' : 'not-allowed',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Check size={13} />
              <span>Confirmar Ubicación</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
