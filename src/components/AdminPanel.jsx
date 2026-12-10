import React, { useState, useEffect } from 'react';
import {
  ClipboardList, PieChart, Settings, X, Target, BarChart3, CheckCircle2,
  Download, Trash2, RefreshCw, Cloud, Smartphone, AlertCircle, LogOut
} from 'lucide-react';
import { motion } from 'framer-motion';
import { getClassificationsList, normalizeStatusKey } from '../constants';
import { HBar } from './UI';
import { fetchCloudSurveys } from '../services/supabase';

const todayKey = () => new Date().toISOString().slice(0, 10);
const countToday = (list) => list.filter((s) => (s.ts || s.created_at)?.startsWith(todayKey())).length;

export function AdminPanel({
  surveys,
  config,
  formConfig,
  isOnline = true,
  syncingQueue = false,
  syncProgress = { done: 0, total: 0 },
  onClose,
  onExport,
  onClearAll,
  onUpdateConfig,
  onSyncPending,
  onRefreshForm,
  onLogout,
}) {
  const [tab, setTab] = useState('resumen');
  const [dataSource, setDataSource] = useState('local');
  const [cloudSurveys, setCloudSurveys] = useState([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [cloudError, setCloudError] = useState(null);
  const [syncingSchema, setSyncingSchema] = useState(false);

  const [confirmClear, setConfirmClear] = useState(false);
  const [eName, setEName] = useState(config?.name || '');
  const [eGoal, setEGoal] = useState(String(config?.goal || 20));
  const [savedNotice, setSavedNotice] = useState(false);

  const visibleClassifications = getClassificationsList(formConfig, { includeHidden: false });

  const loadCloud = async () => {
    setLoadingCloud(true);
    setCloudError(null);
    const data = await fetchCloudSurveys({ pageSize: 20, maxRows: 200, concurrency: 3 });
    if (data) setCloudSurveys(data);
    else setCloudError('No se pudo conectar a la nube.');
    setLoadingCloud(false);
  };

  useEffect(() => {
    if (dataSource === 'cloud' && cloudSurveys.length === 0) {
      loadCloud();
    }
  }, [dataSource]);

  const activeSurveys = dataSource === 'cloud' ? cloudSurveys : surveys;
  const pendingCount = surveys.filter((s) => !s.uploaded).length;
  const today = countToday(activeSurveys);
  const total = activeSurveys.length;
  const pctGoal = config ? Math.min(100, Math.round((today / (config.goal || 20)) * 100)) : 0;

  const statusCounts = {};
  visibleClassifications.forEach((c) => { statusCounts[c.id] = 0; });
  activeSurveys.forEach((s) => {
    const key = normalizeStatusKey(s.status || s.resultado_voto);
    if (statusCounts[key] !== undefined) statusCounts[key]++;
  });

  const maxCount = Math.max(...Object.values(statusCounts), 1);
  const statusBars = visibleClassifications.map((c) => ({
    key: c.id,
    label: c.label,
    color: c.color,
    val: statusCounts[c.id] || 0,
    pct: Math.round(((statusCounts[c.id] || 0) / maxCount) * 100),
  }));

  const TABS = [
    { id: 'resumen', label: 'Resumen', Icon: ClipboardList },
    { id: 'analisis', label: 'Estados', Icon: PieChart },
    { id: 'config', label: 'Ajustes', Icon: Settings },
  ];

  const handleSyncSchema = async () => {
    if (!onRefreshForm) return;
    setSyncingSchema(true);
    await onRefreshForm();
    setSyncingSchema(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(24, 24, 27, 0.32)',
        backdropFilter: 'blur(2px)',
        zIndex: 200,
        display: 'flex',
        alignItems: 'flex-end',
      }}
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 80, opacity: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        style={{
          width: '100%',
          maxWidth: 460,
          margin: '0 auto',
          borderRadius: '8px 8px 0 0',
          padding: '18px 18px calc(24px + env(safe-area-inset-bottom, 0px))',
          boxShadow: '0 -10px 30px rgba(0,0,0,0.08)',
          maxHeight: '90dvh',
          overflowY: 'auto',
          background: '#ffffff',
          borderTop: '1px solid #e4e4e7',
        }}
        className="custom-scrollbar"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14, paddingBottom: 12, borderBottom: '1px solid #e4e4e7' }}>
          <div>
            <div style={{ fontSize: '0.59rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 3 }}>
              ENSING · Sesión de Operador
            </div>
            <p style={{ fontWeight: 700, fontSize: '0.96rem', color: '#09090b', margin: 0 }}>Panel de Control Local</p>
            <p style={{ fontSize: '0.71rem', color: '#71717a', margin: '2px 0 0' }}>
              {config.name} · {dataSource === 'cloud' ? 'Datos en Nube' : 'Sesión Actual'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              width: 28,
              height: 28,
              borderRadius: 2,
              border: '1px solid #d4d4d8',
              background: '#ffffff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#3f3f46',
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 4, padding: 3, background: '#f4f4f5', border: '1px solid #e4e4e7', borderRadius: 4, marginBottom: 10 }}>
          <button
            type="button"
            onClick={() => setDataSource('local')}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              height: 32,
              borderRadius: 3,
              border: dataSource === 'local' ? '1px solid #e4e4e7' : '1px solid transparent',
              background: dataSource === 'local' ? '#ffffff' : 'transparent',
              color: dataSource === 'local' ? '#18181b' : '#71717a',
              fontWeight: 600,
              fontSize: '0.73rem',
              cursor: 'pointer',
              boxShadow: dataSource === 'local' ? '0 1px 2px rgba(0,0,0,0.04)' : 'none',
            }}
          >
            <Smartphone size={12} /> Sesión ({surveys.length})
          </button>
          <button
            type="button"
            onClick={() => setDataSource('cloud')}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              height: 32,
              borderRadius: 3,
              border: dataSource === 'cloud' ? '1px solid #e4e4e7' : '1px solid transparent',
              background: dataSource === 'cloud' ? '#ffffff' : 'transparent',
              color: dataSource === 'cloud' ? '#18181b' : '#71717a',
              fontWeight: 600,
              fontSize: '0.73rem',
              cursor: 'pointer',
              boxShadow: dataSource === 'cloud' ? '0 1px 2px rgba(0,0,0,0.04)' : 'none',
            }}
          >
            <Cloud size={12} /> Nube ENSING {cloudSurveys.length > 0 && `(${cloudSurveys.length})`}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 2, padding: 2, background: '#f4f4f5', border: '1px solid #e4e4e7', borderRadius: 2, marginBottom: 16 }}>
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                height: 32,
                borderRadius: 2,
                border: 'none',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '0.73rem',
                background: tab === id ? '#ffffff' : 'transparent',
                color: tab === id ? '#09090b' : '#71717a',
              }}
            >
              <Icon size={12} /> {label}
            </button>
          ))}
        </div>

        {tab === 'resumen' && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
            <div style={{ background: '#fafafa', border: '1px solid #e4e4e7', borderRadius: 2, padding: '13px 15px', marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Target size={14} color="#09090b" />
                  <span style={{ fontWeight: 600, fontSize: '0.8rem', color: '#09090b' }}>Meta diaria</span>
                </div>
                <span style={{ fontWeight: 700, fontSize: '0.92rem', color: '#09090b', fontVariantNumeric: 'tabular-nums' }}>
                  {today} / {config.goal || 20}
                </span>
              </div>
              <div style={{ height: 4, background: '#e4e4e7', borderRadius: 1, overflow: 'hidden' }}>
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pctGoal}%` }}
                  transition={{ duration: 0.45 }}
                  style={{ height: '100%', background: '#09090b', borderRadius: 1 }}
                />
              </div>
              <p style={{ fontSize: '0.68rem', color: '#71717a', marginTop: 6, textAlign: 'right' }}>
                {pctGoal >= 100 ? 'Meta diaria completada' : `Faltan ${Math.max(0, (config.goal || 20) - today)} registros`}
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', border: '1px solid #e4e4e7', borderRadius: 2, marginBottom: 12, overflow: 'hidden', background: '#ffffff' }}>
              {[
                { Icon: ClipboardList, val: today, lbl: 'Hoy' },
                { Icon: BarChart3, val: total, lbl: 'Total' },
                { Icon: CheckCircle2, val: statusCounts.positivo || 0, lbl: 'Favorables' },
              ].map(({ Icon, val, lbl }, i) => (
                <div key={lbl} style={{ padding: '11px 8px', textAlign: 'center', borderRight: i < 2 ? '1px solid #e4e4e7' : 'none' }}>
                  <Icon size={14} color="#09090b" style={{ margin: '0 auto 5px' }} />
                  <div style={{ fontWeight: 700, fontSize: '1.08rem', color: '#09090b', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{val}</div>
                  <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', marginTop: 4, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{lbl}</div>
                </div>
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                background: '#fafafa',
                border: '1px solid #e4e4e7',
                borderLeft: '2px solid #09090b',
                borderRadius: 2,
                marginBottom: 12,
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {syncingQueue ? (
                  <RefreshCw size={14} color="#09090b" className="spin" />
                ) : pendingCount > 0 ? (
                  <AlertCircle size={15} color="#09090b" />
                ) : (
                  <CheckCircle2 size={15} color="#09090b" />
                )}
                <p style={{ fontWeight: 500, fontSize: '0.74rem', color: '#09090b', margin: 0 }}>
                  {syncingQueue
                    ? `Sincronizando ${syncProgress.done}/${Math.max(syncProgress.total, pendingCount)} registros…`
                    : pendingCount > 0
                      ? isOnline
                        ? `${pendingCount} ${pendingCount === 1 ? 'registro pendiente' : 'registros pendientes'} por sincronizar`
                        : `${pendingCount} ${pendingCount === 1 ? 'registro guardado' : 'registros guardados'} en el teléfono (sin señal)`
                      : 'Sincronización activa con base central'}
                </p>
              </div>
              {pendingCount > 0 && onSyncPending && (
                <button
                  type="button"
                  disabled={syncingQueue}
                  onClick={onSyncPending}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 4,
                    border: '1px solid #18181b',
                    background: syncingQueue ? '#f4f4f5' : '#18181b',
                    color: syncingQueue ? '#71717a' : '#ffffff',
                    fontWeight: 600,
                    fontSize: '0.69rem',
                    cursor: syncingQueue ? 'default' : 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {syncingQueue ? 'Subiendo…' : 'Subir ahora'}
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={syncingSchema}
              onClick={handleSyncSchema}
              className="btn-secondary-hover"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                width: '100%',
                height: 38,
                borderRadius: 2,
                border: '1px solid #d4d4d8',
                background: '#ffffff',
                color: '#09090b',
                fontWeight: 600,
                fontSize: '0.76rem',
                cursor: 'pointer',
                marginBottom: 8,
              }}
            >
              <RefreshCw size={12} className={syncingSchema ? 'spin' : ''} />
              {syncingSchema ? 'Actualizando formulario…' : 'Sincronizar Preguntas del Administrador'}
            </button>

            {dataSource === 'cloud' && (
              <button
                type="button"
                disabled={loadingCloud}
                onClick={loadCloud}
                className="btn-secondary-hover"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  width: '100%',
                  height: 38,
                  borderRadius: 2,
                  border: '1px solid #e4e4e7',
                  background: '#fafafa',
                  color: '#3f3f46',
                  fontWeight: 600,
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                }}
              >
                <RefreshCw size={12} className={loadingCloud ? 'spin' : ''} />
                {loadingCloud ? 'Actualizando nube…' : 'Refrescar datos de la nube'}
              </button>
            )}
            {cloudError && <p style={{ fontSize: '0.72rem', color: '#3f3f46', textAlign: 'center', marginTop: 8 }}>{cloudError}</p>}
          </motion.div>
        )}

        {tab === 'analisis' && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <p style={{ fontWeight: 700, fontSize: '0.8rem', color: '#09090b', margin: 0 }}>
                Distribución por Clasificación ({dataSource === 'cloud' ? 'Nube' : 'Sesión'})
              </p>
              <span style={{ fontSize: '0.7rem', color: '#71717a', fontVariantNumeric: 'tabular-nums' }}>Total: {total}</span>
            </div>

            <div style={{ background: '#ffffff', border: '1px solid #e4e4e7', borderRadius: 2, padding: '14px 14px 4px' }}>
              {statusBars.map((item) => (
                <HBar key={item.key} label={item.label} val={item.val} pct={item.pct} color={item.color} total={total} />
              ))}
            </div>
          </motion.div>
        )}

        {tab === 'config' && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
            <p style={{ fontWeight: 700, fontSize: '0.62rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#52525b', marginBottom: 5 }}>
              Nombre del Operador
            </p>
            <input
              style={{
                width: '100%',
                height: 38,
                padding: '0 11px',
                borderRadius: 2,
                fontSize: '0.82rem',
                background: '#ffffff',
                border: '1px solid #d4d4d8',
                color: '#09090b',
                marginBottom: 12,
                boxSizing: 'border-box',
              }}
              value={eName}
              onChange={(e) => setEName(e.target.value)}
            />

            <p style={{ fontWeight: 700, fontSize: '0.62rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#52525b', marginBottom: 5 }}>
              Meta Diaria
            </p>
            <input
              type="number"
              style={{
                width: '100%',
                height: 38,
                padding: '0 11px',
                borderRadius: 2,
                fontSize: '0.82rem',
                background: '#ffffff',
                border: '1px solid #d4d4d8',
                color: '#09090b',
                marginBottom: 14,
                boxSizing: 'border-box',
              }}
              value={eGoal}
              onChange={(e) => setEGoal(e.target.value)}
            />

            <button
              type="button"
              onClick={() => {
                onUpdateConfig({ ...config, name: eName.trim() || config.name, goal: parseInt(eGoal, 10) || config.goal });
                setSavedNotice(true);
                setTimeout(() => setSavedNotice(false), 1800);
              }}
              className="btn-primary-hover"
              style={{
                width: '100%',
                height: 40,
                borderRadius: 2,
                border: '1px solid #09090b',
                background: '#09090b',
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '0.8rem',
                cursor: 'pointer',
                marginBottom: 14,
              }}
            >
              {savedNotice ? 'Configuración guardada' : 'Guardar Configuración'}
            </button>

            <div style={{ height: 1, background: '#e4e4e7', margin: '10px 0' }} />

            <button
              type="button"
              onClick={onExport}
              className="btn-secondary-hover"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                width: '100%',
                height: 38,
                borderRadius: 2,
                border: '1px solid #d4d4d8',
                background: '#ffffff',
                color: '#09090b',
                fontWeight: 600,
                fontSize: '0.76rem',
                cursor: 'pointer',
                marginBottom: 8,
              }}
            >
              <Download size={13} /> Exportar registros CSV ({surveys.length})
            </button>

            <button
              type="button"
              onClick={() => {
                if (!confirmClear) setConfirmClear(true);
                else {
                  onClearAll();
                  setConfirmClear(false);
                }
              }}
              className={confirmClear ? 'btn-primary-hover' : 'btn-secondary-hover'}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                width: '100%',
                height: 38,
                borderRadius: 2,
                border: `1px solid ${confirmClear ? '#09090b' : '#d4d4d8'}`,
                background: confirmClear ? '#09090b' : '#ffffff',
                color: confirmClear ? '#ffffff' : '#52525b',
                fontWeight: 600,
                fontSize: '0.76rem',
                cursor: 'pointer',
              }}
            >
              <Trash2 size={13} />
              {confirmClear ? 'Confirmar limpieza de historial sincronizado' : 'Limpiar historial local'}
            </button>
            {pendingCount > 0 && (
              <p style={{ margin: '5px 0 0', fontSize: '0.66rem', color: '#71717a', textAlign: 'center', lineHeight: 1.35 }}>
                Los {pendingCount} {pendingCount === 1 ? 'registro pendiente' : 'registros pendientes'} sin subir permanecen protegidos.
              </p>
            )}
            {confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                style={{ width: '100%', background: 'transparent', border: 'none', color: '#71717a', fontSize: '0.72rem', padding: 7, cursor: 'pointer' }}
              >
                Cancelar
              </button>
            )}

            <div style={{ height: 1, background: '#e4e4e7', margin: '10px 0' }} />

            <button
              type="button"
              onClick={() => {
                if (onLogout) {
                  onLogout();
                  onClose();
                }
              }}
              className="btn-secondary-hover"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                width: '100%',
                height: 38,
                borderRadius: 2,
                border: '1px solid #d4d4d8',
                background: '#fafafa',
                color: '#3f3f46',
                fontWeight: 600,
                fontSize: '0.76rem',
                cursor: 'pointer',
              }}
            >
              <LogOut size={13} /> Cerrar Sesión
            </button>
          </motion.div>
        )}
      </motion.div>
    </motion.div>
  );
}
