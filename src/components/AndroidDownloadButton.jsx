import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Smartphone, Download, X, Copy, Check, HardDrive } from 'lucide-react';
import { usePwaInstall } from '../services/pwaInstall';
import { notify } from './NotifyProvider';

const AndroidGlyph = ({ size = 13, color = 'currentColor' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d="M5 10v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7H5Z" />
    <path d="M7.5 10a4.5 4.5 0 0 1 9 0" />
    <path d="M9 5.5 7.5 3.5" />
    <path d="m15 5.5 1.5-2" />
    <path d="M9 19v2" />
    <path d="M15 19v2" />
  </svg>
);

export function AndroidDownloadButton({
  variant = 'header', // 'header' | 'sidebar' | 'full'
  compactMobile = false,
  onActionDone,
  style = {},
}) {
  const { isStandalone, canNativeInstall, apkAvailable, isAndroid, isIOS, apkUrl, installNative } = usePwaInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [copied, setCopied] = useState(false);

  // Si ya se abrió instalada como aplicación en el celular, ocultar el botón
  if (isStandalone) return null;

  const triggerApkDownload = () => {
    const a = document.createElement('a');
    a.href = apkUrl;
    a.download = 'ENSING-Android.apk';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    notify.success(
      'Descargando instalador Android',
      'Al terminar la descarga, abra el archivo ENSING-Android.apk para instalarlo.',
      { category: 'ANDROID' }
    );
  };

  const closeGuide = () => {
    setShowGuide(false);
    if (onActionDone) onActionDone();
  };

  const handleClick = async () => {
    if (canNativeInstall) {
      setInstalling(true);
      const outcome = await installNative();
      setInstalling(false);
      if (outcome === 'accepted') {
        if (onActionDone) onActionDone();
        notify.success(
          'Instalando en Android',
          'ENSING quedará disponible en su pantalla de inicio con modo sin internet.',
          { category: 'ANDROID' }
        );
        return;
      }
      if (outcome === 'dismissed') return;
    }

    if (apkAvailable && isAndroid) {
      triggerApkDownload();
      if (onActionDone) onActionDone();
      return;
    }

    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify.info('Enlace del sistema', window.location.origin, { category: 'ANDROID' });
    }
  };

  const renderButton = () => {
    if (variant === 'sidebar') {
      return (
        <button
          type="button"
          onClick={handleClick}
          disabled={installing}
          className="sidebar-nav-btn"
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 18px',
            border: 'none',
            background: 'transparent',
            color: '#18181b',
            fontSize: '0.76rem',
            fontWeight: 600,
            cursor: 'pointer',
            textAlign: 'left',
            ...style,
          }}
        >
          <AndroidGlyph size={14} color="#52525b" />
          <span>{installing ? 'Instalando…' : 'Descargar para Android'}</span>
        </button>
      );
    }

    if (variant === 'full') {
      return (
        <button
          type="button"
          onClick={handleClick}
          disabled={installing}
          className="btn-secondary-hover"
          style={{
            width: '100%',
            height: 40,
            borderRadius: 4,
            border: '1px solid #d4d4d8',
            background: '#ffffff',
            color: '#18181b',
            fontWeight: 600,
            fontSize: '0.76rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
            ...style,
          }}
        >
          <AndroidGlyph size={15} color="#18181b" />
          <span>{installing ? 'Preparando instalación…' : 'Descargar para Android'}</span>
          <Download size={13} color="#52525b" />
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        className="btn-secondary-hover"
        title="Descargar e instalar ENSING para Android"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          height: 30,
          padding: '0 10px',
          borderRadius: 4,
          border: '1px solid #d4d4d8',
          background: '#ffffff',
          color: '#18181b',
          fontSize: '0.71rem',
          fontWeight: 600,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          flexShrink: 0,
          ...style,
        }}
      >
        <AndroidGlyph size={13} color="#18181b" />
        <span className={compactMobile ? 'hide-mobile' : undefined}>
          {installing ? 'Instalando…' : 'Descargar para Android'}
        </span>
        {compactMobile && (
          <span className="show-mobile-only">
            Android
          </span>
        )}
      </button>
    );
  };

  const modal =
    showGuide && typeof document !== 'undefined'
      ? createPortal(
          <div
            onClick={closeGuide}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              background: 'rgba(24, 24, 27, 0.38)',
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
                maxWidth: 420,
                background: '#ffffff',
                border: '1px solid #e4e4e7',
                borderRadius: 8,
                boxShadow: '0 20px 44px rgba(0, 0, 0, 0.14)',
                overflow: 'hidden',
                color: '#18181b',
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  padding: '15px 18px',
                  borderBottom: '1px solid #eaecf0',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>
                    ENSING · Aplicación Móvil
                  </div>
                  <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700, color: '#09090b', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Smartphone size={16} />
                    <span>Descargar para Android</span>
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeGuide}
                  aria-label="Cerrar"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 4,
                    border: '1px solid #e4e4e7',
                    background: '#ffffff',
                    color: '#52525b',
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

              <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {apkAvailable && (
                  <button
                    type="button"
                    onClick={triggerApkDownload}
                    className="btn-primary-hover"
                    style={{
                      width: '100%',
                      height: 42,
                      borderRadius: 4,
                      border: '1px solid #18181b',
                      background: '#18181b',
                      color: '#ffffff',
                      fontWeight: 600,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                  >
                    <Download size={14} />
                    <span>Descargar instalador directo (.APK)</span>
                  </button>
                )}

                <p style={{ margin: 0, fontSize: '0.76rem', color: '#52525b', lineHeight: 1.5 }}>
                  Instale <strong style={{ color: '#09090b' }}>ENSING</strong> directamente en cualquier teléfono Android como aplicación nativa (con cámara, GPS y operación sin internet):
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {[
                    {
                      num: '1',
                      title: 'Abra este enlace en Google Chrome (Android)',
                      desc: 'Si está desde la computadora, copie el enlace abajo y envíelo al celular.',
                    },
                    {
                      num: '2',
                      title: 'Toque el menú superior derecho (⋮)',
                      desc: 'Junto a la barra de direcciones de Chrome.',
                    },
                    {
                      num: '3',
                      title: 'Seleccione "Instalar aplicación"',
                      desc: 'O "Agregar a la pantalla principal" y confirme Instalar.',
                    },
                  ].map((s) => (
                    <div
                      key={s.num}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        padding: '9px 11px',
                        background: '#f9fafb',
                        border: '1px solid #eaecf0',
                        borderRadius: 6,
                      }}
                    >
                      <span
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          background: '#18181b',
                          color: '#ffffff',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: 1,
                        }}
                      >
                        {s.num}
                      </span>
                      <div>
                        <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#09090b', marginBottom: 2 }}>
                          {s.title}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#71717a', lineHeight: 1.4 }}>{s.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {isIOS && (
                  <div
                    style={{
                      fontSize: '0.7rem',
                      color: '#52525b',
                      background: '#fafafa',
                      border: '1px solid #e4e4e7',
                      borderRadius: 4,
                      padding: '8px 10px',
                      lineHeight: 1.4,
                    }}
                  >
                    <strong style={{ color: '#09090b' }}>En iPhone / iPad:</strong> toque el botón <strong>Compartir</strong> en Safari y elija <strong>Agregar a inicio</strong>.
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 10px',
                    background: '#ffffff',
                    border: '1px solid #e4e4e7',
                    borderRadius: 4,
                    fontSize: '0.7rem',
                    color: '#52525b',
                  }}
                >
                  <HardDrive size={13} color="#18181b" style={{ flexShrink: 0 }} />
                  <span>Incluye modo sin internet: guarda encuestas, fotos y GPS y sincroniza automáticamente al volver la señal.</span>
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="btn-primary-hover"
                    style={{
                      flex: 1,
                      height: 38,
                      borderRadius: 4,
                      border: '1px solid #18181b',
                      background: '#18181b',
                      color: '#ffffff',
                      fontWeight: 600,
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copied ? 'Enlace copiado' : 'Copiar enlace para Android'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={closeGuide}
                    className="btn-secondary-hover"
                    style={{
                      height: 38,
                      padding: '0 14px',
                      borderRadius: 4,
                      border: '1px solid #d4d4d8',
                      background: '#ffffff',
                      color: '#3f3f46',
                      fontWeight: 600,
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                    }}
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {renderButton()}
      {modal}
    </>
  );
}
