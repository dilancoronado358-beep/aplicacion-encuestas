import React, { useRef, useState, useEffect } from 'react';
import { Camera, Upload, Trash2, RefreshCw, X, Maximize2, Check } from 'lucide-react';
import { compressImageFile, captureVideoFrame, estimateDataUrlKB } from '../services/photoUtils';
import { notify } from './NotifyProvider';

/**
 * Componente corporativo para tomar una foto con cámara (móvil o webcam en escritorio)
 * o subir una imagen desde la galería/archivos del dispositivo.
 */
export function PhotoCaptureField({ value, onChange, disabled = false, compact = false }) {
  const uploadInputRef = useRef(null);
  const mobileCameraInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [processing, setProcessing] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  };

  useEffect(() => {
    return () => stopCameraStream();
  }, []);

  const startLiveCamera = async (mode = facingMode) => {
    stopCameraStream();
    setCameraReady(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraModalOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().then(() => setCameraReady(true)).catch(() => setCameraReady(true));
        }
      }, 60);
    } catch {
      // Si no hay webcam o se denegó permiso, usar selector de cámara nativa / archivo
      if (mobileCameraInputRef.current) {
        mobileCameraInputRef.current.click();
      } else {
        notify.warning(
          'Cámara no disponible',
          'No se detectó cámara activa o falta permiso. Puede usar "Subir foto" para elegir una imagen.',
          { category: 'EVIDENCIA FOTOGRÁFICA' }
        );
      }
    }
  };

  const handleOpenCamera = () => {
    if (disabled || processing) return;
    const isTouchMobile =
      typeof window !== 'undefined' &&
      (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches));

    if (isTouchMobile && mobileCameraInputRef.current) {
      mobileCameraInputRef.current.click();
      return;
    }

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      startLiveCamera(facingMode);
    } else if (mobileCameraInputRef.current) {
      mobileCameraInputRef.current.click();
    } else {
      uploadInputRef.current?.click();
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      notify.warning('Formato no válido', 'Seleccione un archivo de imagen (JPG, PNG o WEBP).', {
        category: 'EVIDENCIA FOTOGRÁFICA',
      });
      return;
    }

    setProcessing(true);
    try {
      const res = await compressImageFile(file);
      onChange(res.dataUrl);
    } catch (err) {
      notify.error('No se pudo procesar la foto', err?.message || 'Intente con otra imagen.', {
        category: 'EVIDENCIA FOTOGRÁFICA',
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleSnapLiveCamera = () => {
    if (!videoRef.current || !cameraReady) return;
    try {
      const res = captureVideoFrame(videoRef.current);
      stopCameraStream();
      setCameraModalOpen(false);
      onChange(res.dataUrl);
    } catch (err) {
      notify.error('Error al capturar', err?.message || 'Intente nuevamente.', {
        category: 'EVIDENCIA FOTOGRÁFICA',
      });
    }
  };

  const handleSwitchFacing = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    startLiveCamera(next);
  };

  const sizeKB = value ? estimateDataUrlKB(value) : null;

  return (
    <div>
      {/* Inputs ocultos para cámara móvil y selector de archivo/galería */}
      <input
        ref={mobileCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />

      {!value ? (
        <div
          style={{
            border: '1px dashed #d4d4d8',
            borderRadius: 4,
            background: '#fafafa',
            padding: compact ? '10px' : '12px',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              disabled={disabled || processing}
              onClick={handleOpenCamera}
              className="btn-secondary-hover"
              style={{
                height: compact ? 36 : 40,
                borderRadius: 4,
                border: '1px solid #d4d4d8',
                background: '#ffffff',
                color: '#18181b',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: disabled || processing ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <Camera size={14} color="#18181b" />
              <span>{processing ? 'Procesando…' : 'Tomar Foto'}</span>
            </button>

            <button
              type="button"
              disabled={disabled || processing}
              onClick={() => uploadInputRef.current?.click()}
              className="btn-secondary-hover"
              style={{
                height: compact ? 36 : 40,
                borderRadius: 4,
                border: '1px solid #d4d4d8',
                background: '#ffffff',
                color: '#18181b',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: disabled || processing ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <Upload size={14} color="#18181b" />
              <span>Subir Foto</span>
            </button>
          </div>
          <p style={{ margin: '7px 0 0', fontSize: '0.67rem', color: '#71717a', textAlign: 'center' }}>
            Use la cámara del dispositivo o adjunte una fotografía desde galería / archivos.
          </p>
        </div>
      ) : (
        <div
          style={{
            border: '1px solid #e4e4e7',
            borderRadius: 4,
            background: '#ffffff',
            overflow: 'hidden',
          }}
        >
          <div
            onClick={() => setLightboxOpen(true)}
            style={{
              position: 'relative',
              background: '#f9fafb',
              cursor: 'pointer',
              maxHeight: compact ? 170 : 210,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <img
              src={value}
              alt="Evidencia fotográfica"
              style={{
                width: '100%',
                maxHeight: compact ? 170 : 210,
                objectFit: 'cover',
                display: 'block',
              }}
            />
            <span
              style={{
                position: 'absolute',
                right: 8,
                bottom: 8,
                background: 'rgba(255, 255, 255, 0.94)',
                border: '1px solid #e4e4e7',
                borderRadius: 4,
                padding: '3px 7px',
                fontSize: '0.64rem',
                fontWeight: 600,
                color: '#18181b',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Maximize2 size={10} /> Ampliar
            </span>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderTop: '1px solid #f4f4f5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: '0.69rem', color: '#52525b', fontWeight: 600 }}>
              Fotografía adjunta{sizeKB ? ` · ${sizeKB} KB` : ''}
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                disabled={disabled}
                onClick={handleOpenCamera}
                className="btn-secondary-hover"
                style={S.miniBtn}
                title="Tomar nueva foto"
              >
                <Camera size={11} /> Cámara
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => uploadInputRef.current?.click()}
                className="btn-secondary-hover"
                style={S.miniBtn}
                title="Cambiar archivo"
              >
                <Upload size={11} /> Cambiar
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onChange('')}
                className="btn-secondary-hover"
                style={{ ...S.miniBtn, color: '#71717a' }}
                title="Quitar fotografía"
              >
                <Trash2 size={11} /> Quitar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Cámara en Vivo (Escritorio / Webcam) */}
      {cameraModalOpen && (
        <div
          onClick={() => {
            stopCameraStream();
            setCameraModalOpen(false);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10050,
            background: 'rgba(24, 24, 27, 0.45)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 480,
              maxHeight: '92dvh',
              overflowY: 'auto',
              background: '#ffffff',
              border: '1px solid #e4e4e7',
              borderRadius: 6,
              boxShadow: '0 20px 48px rgba(0,0,0,0.16)',
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid #eaecf0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ fontSize: '0.58rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.11em' }}>
                  ENSING · Cámara en Vivo
                </div>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#18181b', marginTop: 2 }}>
                  Capturar Evidencia Fotográfica
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraModalOpen(false);
                }}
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
                }}
              >
                <X size={14} />
              </button>
            </div>

            <div style={{ background: '#18181b', position: 'relative', aspectRatio: '4 / 3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
              {!cameraReady && (
                <span style={{ position: 'absolute', color: '#ffffff', fontSize: '0.76rem', fontWeight: 500 }}>
                  Iniciando cámara…
                </span>
              )}
            </div>

            <div
              style={{
                padding: '12px 16px',
                borderTop: '1px solid #eaecf0',
                background: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <button
                type="button"
                onClick={handleSwitchFacing}
                className="btn-secondary-hover"
                style={{
                  height: 36,
                  padding: '0 11px',
                  borderRadius: 4,
                  border: '1px solid #d4d4d8',
                  background: '#ffffff',
                  color: '#18181b',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <RefreshCw size={12} /> Cambiar cámara
              </button>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraStream();
                    setCameraModalOpen(false);
                  }}
                  className="btn-secondary-hover"
                  style={{
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 4,
                    border: '1px solid #d4d4d8',
                    background: '#ffffff',
                    color: '#52525b',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={handleSnapLiveCamera}
                  className="btn-primary-hover"
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 4,
                    border: '1px solid #18181b',
                    background: '#18181b',
                    color: '#ffffff',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    cursor: cameraReady ? 'pointer' : 'not-allowed',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Check size={13} /> Capturar Foto
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox de vista previa ampliada */}
      {lightboxOpen && value && (
        <div
          onClick={() => setLightboxOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10060,
            background: 'rgba(24, 24, 27, 0.72)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '92vw',
              maxHeight: '90vh',
              background: '#ffffff',
              borderRadius: 6,
              border: '1px solid #e4e4e7',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ padding: '10px 14px', borderBottom: '1px solid #eaecf0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#18181b' }}>Vista previa de fotografía</span>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                style={{ background: 'none', border: 'none', color: '#52525b', cursor: 'pointer', display: 'flex' }}
              >
                <X size={16} />
              </button>
            </div>
            <img
              src={value}
              alt="Evidencia ampliada"
              style={{ maxWidth: '88vw', maxHeight: '78vh', objectFit: 'contain', display: 'block', background: '#f9fafb' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const S = {
  miniBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    height: 30,
    padding: '0 9px',
    borderRadius: 4,
    border: '1px solid #e4e4e7',
    background: '#ffffff',
    color: '#18181b',
    fontSize: '0.69rem',
    fontWeight: 600,
    cursor: 'pointer',
  },
};
