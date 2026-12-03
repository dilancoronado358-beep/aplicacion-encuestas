import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { BRAND } from '../constants';

const toastListeners = new Set();
const confirmListeners = new Set();

function emitToast(payload) {
  const now = new Date();
  const timeLabel = now.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
  const item = {
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: payload.type || 'info', // 'info' | 'success' | 'warning' | 'error'
    category: payload.category || 'SISTEMA',
    title: payload.title || 'Aviso del sistema',
    message: payload.message || '',
    time: timeLabel,
    duration: payload.duration ?? 4800,
  };
  toastListeners.forEach((fn) => fn(item));
  return item.id;
}

export const notify = {
  info: (title, message = '', opts = {}) => emitToast({ type: 'info', title, message, ...opts }),
  success: (title, message = '', opts = {}) => emitToast({ type: 'success', title, message, ...opts }),
  warning: (title, message = '', opts = {}) => emitToast({ type: 'warning', title, message, ...opts }),
  error: (title, message = '', opts = {}) => emitToast({ type: 'error', title, message, ...opts }),
};

export function confirmAction({
  category = 'CONFIRMACIÓN',
  title = 'Confirmar operación',
  message = '',
  details = [],
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const req = { category, title, message, details, confirmLabel, cancelLabel, danger, resolve };
    confirmListeners.forEach((fn) => fn(req));
  });
}

const STATUS_META = {
  info: { label: 'INFORMACIÓN', dot: '#0a0a0a' },
  success: { label: 'CONFIRMADO', dot: '#166534' },
  warning: { label: 'ATENCIÓN', dot: '#a16207' },
  error: { label: 'ERROR', dot: '#991b1b' },
};

export function NotifyHost() {
  const [toasts, setToasts] = useState([]);
  const [confirmReq, setConfirmReq] = useState(null);

  useEffect(() => {
    const onToast = (item) => {
      setToasts((prev) => [item, ...prev].slice(0, 3));
      if (item.duration > 0) {
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== item.id));
        }, item.duration);
      }
    };

    const onConfirm = (req) => {
      setConfirmReq(req);
    };

    toastListeners.add(onToast);
    confirmListeners.add(onConfirm);
    return () => {
      toastListeners.delete(onToast);
      confirmListeners.delete(onConfirm);
    };
  }, []);

  const dismissToast = (id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const resolveConfirm = (accepted) => {
    if (!confirmReq) return;
    const fn = confirmReq.resolve;
    setConfirmReq(null);
    fn(accepted);
  };

  return (
    <>
      {/* ── NOTIFICACIONES CORPORATIVAS DISCRETAS (RESPONSIVAS EN CELULAR) ── */}
      <div className="toast-stack">
        <AnimatePresence>
          {toasts.map((item) => {
            const meta = STATUS_META[item.type] || STATUS_META.info;
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  pointerEvents: 'auto',
                  background: '#ffffff',
                  border: '1px solid #e4e4e7',
                  borderRadius: 6,
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08)',
                  padding: '13px 15px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingBottom: 8,
                    marginBottom: 8,
                    borderBottom: '1px solid #f0f0f0',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: meta.dot,
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontSize: '0.62rem',
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                        color: '#525252',
                        textTransform: 'uppercase',
                      }}
                    >
                      ENSING · {item.category}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: '0.62rem', color: '#a3a3a3', fontVariantNumeric: 'tabular-nums' }}>
                      {item.time}
                    </span>
                    <button
                      type="button"
                      onClick={() => dismissToast(item.id)}
                      aria-label="Cerrar notificación"
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#737373',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>

                <div style={{ fontSize: '0.82rem', fontWeight: 600, color: '#0a0a0a', lineHeight: 1.35 }}>
                  {item.title}
                </div>
                {item.message && (
                  <div style={{ fontSize: '0.75rem', color: '#525252', lineHeight: 1.5, marginTop: 3 }}>
                    {item.message}
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* ── DIÁLOGO EJECUTIVO DE CONFIRMACIÓN (ESTILO EDITORIAL MONOCROMÁTICO) ── */}
      <AnimatePresence>
        {confirmReq && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 20001,
              background: 'rgba(24, 24, 27, 0.32)',
              backdropFilter: 'blur(2px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 20,
            }}
            onClick={() => resolveConfirm(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              style={{
                width: 440,
                maxWidth: '100%',
                maxHeight: '88dvh',
                overflowY: 'auto',
                background: '#ffffff',
                border: '1px solid #e4e4e7',
                borderRadius: 6,
                boxShadow: '0 18px 44px rgba(0, 0, 0, 0.12)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Encabezado limpio sobre blanco */}
              <div
                style={{
                  padding: '15px 22px',
                  borderBottom: '1px solid #ececec',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <img
                    src={BRAND.symbol}
                    onError={(e) => { e.currentTarget.src = BRAND.symbolFallback; }}
                    alt="ENSING"
                    style={{ width: 15, height: 15, objectFit: 'contain' }}
                  />
                  <span
                    style={{
                      fontSize: '0.65rem',
                      fontWeight: 700,
                      letterSpacing: '0.12em',
                      color: '#525252',
                      textTransform: 'uppercase',
                    }}
                  >
                    ENSING · {confirmReq.category}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => resolveConfirm(false)}
                  aria-label="Cerrar"
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#737373',
                    cursor: 'pointer',
                    padding: 2,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              {/* Contenido editorial */}
              <div style={{ padding: '22px 22px 20px' }}>
                <h3
                  style={{
                    margin: '0 0 8px',
                    fontSize: '1.02rem',
                    fontWeight: 600,
                    color: '#0a0a0a',
                    letterSpacing: '-0.015em',
                    lineHeight: 1.3,
                  }}
                >
                  {confirmReq.title}
                </h3>

                {confirmReq.message && (
                  <p style={{ margin: 0, fontSize: '0.82rem', color: '#404040', lineHeight: 1.55 }}>
                    {confirmReq.message}
                  </p>
                )}

                {Array.isArray(confirmReq.details) && confirmReq.details.length > 0 && (
                  <div
                    style={{
                      marginTop: 15,
                      padding: '12px 14px',
                      background: '#fafafa',
                      border: '1px solid #e5e5e5',
                      borderRadius: 2,
                    }}
                  >
                    <div
                      style={{
                        fontSize: '0.62rem',
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                        color: '#737373',
                        textTransform: 'uppercase',
                        marginBottom: 7,
                      }}
                    >
                      Alcance de la operación
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      {confirmReq.details.map((line, i) => (
                        <div key={i} style={{ display: 'flex', gap: 8, fontSize: '0.77rem', color: '#404040', lineHeight: 1.45 }}>
                          <span style={{ color: '#0a0a0a', fontWeight: 700 }}>—</span>
                          <span>{line}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Pie sobrio monocromático */}
              <div
                style={{
                  padding: '13px 22px',
                  background: '#fafafa',
                  borderTop: '1px solid #ececec',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <span style={{ fontSize: '0.66rem', fontWeight: 600, color: '#737373', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                  {confirmReq.danger ? 'Acción irreversible' : 'Confirmación requerida'}
                </span>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => resolveConfirm(false)}
                    className="btn-secondary-hover"
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 2,
                      border: '1px solid #d4d4d4',
                      background: '#ffffff',
                      color: '#262626',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {confirmReq.cancelLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveConfirm(true)}
                    className="btn-primary-hover"
                    style={{
                      height: 36,
                      padding: '0 18px',
                      borderRadius: 4,
                      border: '1px solid #18181b',
                      background: '#18181b',
                      color: '#ffffff',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {confirmReq.confirmLabel}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
