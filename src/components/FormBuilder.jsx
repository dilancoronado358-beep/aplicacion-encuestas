import React, { useState, useEffect } from 'react';
import {
  Plus, Trash2, ArrowUp, ArrowDown, Save, Copy, CheckCircle2,
  Sliders, Eye, EyeOff, RotateCcw, ListChecks, Type, AlignLeft,
  Hash, Calendar, Star, ToggleLeft, CircleDot, X, FileText, ChevronDown, ChevronUp, Camera, SeparatorHorizontal
} from 'lucide-react';
import {
  QUESTION_TYPES,
  DEFAULT_FORM_CONFIG,
  DEFAULT_CLASSIFICATIONS,
  STATUS_COLOR_PRESETS,
  getClassificationsList,
  splitQuestionsIntoPages,
} from '../constants';
import { notify, confirmAction } from './NotifyProvider';

const TYPE_ICONS = {
  single_choice: CircleDot,
  multi_choice: ListChecks,
  yes_no: ToggleLeft,
  scale: Star,
  text: Type,
  textarea: AlignLeft,
  number: Hash,
  date: Calendar,
  photo: Camera,
  section: SeparatorHorizontal,
};

const createEmptyQuestion = (type = 'single_choice', nextPageNum = 2) => ({
  id: `${type === 'section' ? 'sec' : 'q'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  label: type === 'section' ? `Sección ${nextPageNum}` : '',
  type,
  required: false,
  placeholder: '',
  options: type === 'single_choice' || type === 'multi_choice' ? ['Opción 1', 'Opción 2'] : [],
  maxSelect: type === 'multi_choice' ? 3 : undefined,
  active: true,
});

const createEmptyClassification = (idx = 1) => ({
  id: `cls_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
  label: `Nueva Clasificación ${idx}`,
  sublabel: 'Descripción visible para el operador',
  badgeText: `ESTADO ${idx}`,
  color: '#2563eb',
  visible: true,
});

const buildDraft = (cfg) => ({
  ...DEFAULT_FORM_CONFIG,
  ...(cfg || {}),
  classificationTitle:
    cfg?.classificationTitle !== undefined
      ? cfg.classificationTitle
      : DEFAULT_FORM_CONFIG.classificationTitle,
  showMapLegend: cfg?.showMapLegend !== false,
  showLiveOperatorInLegend: cfg?.showLiveOperatorInLegend !== false,
  showPointIdentity: Boolean(cfg?.showPointIdentity),
  showPhotoSection: Boolean(cfg?.showPhotoSection),
  showQuickIncidence: Boolean(cfg?.showQuickIncidence),
  classifications: getClassificationsList(cfg, { includeHidden: true }).map((c) => ({
    id: c.id,
    label: c.label,
    sublabel: c.sublabel || '',
    badgeText: c.badgeText || '',
    color: c.color || '#0a0a0a',
    visible: c.visible !== false,
  })),
  questions: Array.isArray(cfg?.questions)
    ? cfg.questions.map((q) => ({ ...q, options: Array.isArray(q.options) ? [...q.options] : [] }))
    : [],
});

export function FormBuilder({ formConfig, onSave, onPreviewField, defaultOpenClassifications = false }) {
  const [draft, setDraft] = useState(() => buildDraft(formConfig));
  const [editingId, setEditingId] = useState(null);
  const [newOptionText, setNewOptionText] = useState({});
  const [showClassificationsEditor, setShowClassificationsEditor] = useState(defaultOpenClassifications);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useEffect(() => {
    if (defaultOpenClassifications) {
      setShowClassificationsEditor(true);
    }
  }, [defaultOpenClassifications]);

  useEffect(() => {
    if (!formConfig) return;
    setDraft(buildDraft(formConfig));
    setHasUnsavedChanges(false);
  }, [formConfig?.updatedAt]);

  const updateDraft = (updater) => {
    setDraft((prev) => (typeof updater === 'function' ? updater(prev) : updater));
    setHasUnsavedChanges(true);
    setSaveFeedback(null);
  };

  // --- Acciones de Clasificación / Semáforo ---
  const handleAddClassification = () => {
    updateDraft((prev) => ({
      ...prev,
      classifications: [...prev.classifications, createEmptyClassification(prev.classifications.length + 1)],
    }));
  };

  const handleUpdateClassification = (id, patch) => {
    updateDraft((prev) => ({
      ...prev,
      classifications: prev.classifications.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...patch };
        if (patch.label !== undefined) {
          next.badgeText = patch.label.trim().split(/[\s/]+/)[0]?.toUpperCase().slice(0, 14) || c.badgeText;
        }
        return next;
      }),
    }));
  };

  const handleMoveClassification = (index, dir) => {
    const target = index + dir;
    if (target < 0 || target >= draft.classifications.length) return;
    updateDraft((prev) => {
      const copy = [...prev.classifications];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return { ...prev, classifications: copy };
    });
  };

  const handleDeleteClassification = (id) => {
    if (draft.classifications.length <= 1) {
      setSaveFeedback({ ok: false, msg: 'Debe conservar al menos una clasificación en el sistema.' });
      return;
    }
    updateDraft((prev) => ({
      ...prev,
      classifications: prev.classifications.filter((c) => c.id !== id),
    }));
  };

  // --- Acciones de Preguntas y Separadores ---
  const handleAddQuestion = (type) => {
    const nextPageNum = draft.questions.filter((q) => q.type === 'section').length + 2;
    const newQ = createEmptyQuestion(type, nextPageNum);
    updateDraft((prev) => ({
      ...prev,
      questions: [...prev.questions, newQ],
    }));
    setEditingId(newQ.id);
  };

  const handleUpdateQuestion = (id, patch) => {
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.id !== id) return q;
        const next = { ...q, ...patch };
        if ((next.type === 'single_choice' || next.type === 'multi_choice') && (!next.options || next.options.length === 0)) {
          next.options = ['Opción 1', 'Opción 2'];
        }
        return next;
      }),
    }));
  };

  const handleDeleteQuestion = (id) => {
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.filter((q) => q.id !== id),
    }));
    if (editingId === id) setEditingId(null);
  };

  const handleDuplicateQuestion = (q) => {
    const clone = {
      ...q,
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: `${q.label || 'Pregunta'} (copia)`,
      options: Array.isArray(q.options) ? [...q.options] : [],
    };
    updateDraft((prev) => {
      const idx = prev.questions.findIndex((item) => item.id === q.id);
      const copy = [...prev.questions];
      copy.splice(idx + 1, 0, clone);
      return { ...prev, questions: copy };
    });
    setEditingId(clone.id);
  };

  const handleMoveQuestion = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= draft.questions.length) return;
    updateDraft((prev) => {
      const copy = [...prev.questions];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return { ...prev, questions: copy };
    });
  };

  const handleAddOption = (qId) => {
    const txt = (newOptionText[qId] || '').trim();
    if (!txt) return;
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === qId ? { ...q, options: [...(q.options || []), txt] } : q
      ),
    }));
    setNewOptionText((prev) => ({ ...prev, [qId]: '' }));
  };

  const handleUpdateOption = (qId, optIdx, value) => {
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.id !== qId) return q;
        const nextOpts = [...(q.options || [])];
        nextOpts[optIdx] = value;
        return { ...q, options: nextOpts };
      }),
    }));
  };

  const handleRemoveOption = (qId, optIdx) => {
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.id !== qId) return q;
        return { ...q, options: (q.options || []).filter((_, i) => i !== optIdx) };
      }),
    }));
  };

  const handleSaveAndPublish = async () => {
    const emptyLabel = draft.questions.find((q) => !q.label || !q.label.trim());
    if (emptyLabel) {
      setEditingId(emptyLabel.id);
      setSaveFeedback({ ok: false, msg: 'Hay una pregunta sin enunciado. Complete el texto antes de publicar.' });
      return;
    }

    const emptyClass = draft.classifications.find((c) => !c.label || !c.label.trim());
    if (emptyClass) {
      setShowClassificationsEditor(true);
      setSaveFeedback({ ok: false, msg: 'Todas las clasificaciones deben tener un nombre antes de publicar.' });
      return;
    }

    const emptyOptions = draft.questions.find(
      (q) =>
        (q.type === 'single_choice' || q.type === 'multi_choice') &&
        (!q.options || q.options.filter((o) => o && o.trim()).length < 1)
    );
    if (emptyOptions) {
      setEditingId(emptyOptions.id);
      setSaveFeedback({ ok: false, msg: `La pregunta "${emptyOptions.label}" requiere al menos una opción.` });
      return;
    }

    setSaving(true);
    setSaveFeedback(null);

    const statusLabels = {};
    const cleanedClassifications = draft.classifications.map((c) => {
      const cleanLabel = c.label.trim();
      statusLabels[c.id] = cleanLabel;
      return {
        ...c,
        label: cleanLabel,
        sublabel: (c.sublabel || '').trim(),
      };
    });

    const cleaned = {
      ...draft,
      classificationTitle: (draft.classificationTitle || 'Clasificación · ENSING').trim(),
      showPointIdentity: Boolean(draft.showPointIdentity),
      showPhotoSection: Boolean(draft.showPhotoSection),
      showQuickIncidence: Boolean(draft.showQuickIncidence),
      classifications: cleanedClassifications,
      statusLabels,
      questions: draft.questions.map((q) => ({
        ...q,
        label: q.label.trim(),
        options: Array.isArray(q.options) ? q.options.map((o) => o.trim()).filter(Boolean) : [],
      })),
    };

    const res = await onSave(cleaned);
    setSaving(false);

    if (res?.success) {
      setHasUnsavedChanges(false);
      const msg =
        res.storage === 'formularios_ensing'
          ? 'Sincronizado en formularios_ensing y preguntas_ensing. Operadores y mapa actualizados.'
          : 'Sincronizado en la nube. Operadores y mapa recibirán los cambios al instante.';
      setSaveFeedback({ ok: true, msg });
      notify.success('Formulario publicado', msg, { category: 'FORMULARIO' });
    } else {
      setHasUnsavedChanges(false);
      const msg = 'Cambios guardados localmente (pendiente de sincronización con Supabase).';
      setSaveFeedback({ ok: true, msg });
      notify.warning('Guardado local', msg, { category: 'FORMULARIO' });
    }
  };

  const handleResetTemplate = async () => {
    const confirmed = await confirmAction({
      category: 'GESTOR DE FORMULARIOS',
      title: '¿Restaurar plantilla base de ENSING?',
      message: 'Las preguntas y clasificaciones en edición serán reemplazadas por la configuración estándar.',
      details: ['Los cambios no se aplicarán en producción hasta pulsar "Guardar y Publicar".'],
      confirmLabel: 'Restaurar plantilla',
    });
    if (!confirmed) return;
    updateDraft({
      ...DEFAULT_FORM_CONFIG,
      classifications: DEFAULT_CLASSIFICATIONS.map((c) => ({ ...c })),
      questions: DEFAULT_FORM_CONFIG.questions.map((q) => ({
        ...q,
        options: Array.isArray(q.options) ? [...q.options] : [],
      })),
    });
    setEditingId(null);
    notify.info('Plantilla restaurada', 'Pulse "Guardar y Publicar" para confirmar los cambios.', { category: 'FORMULARIO' });
  };

  const activeCount = draft.questions.filter((q) => q.active !== false && q.type !== 'section').length;
  const pagesCount = splitQuestionsIntoPages(draft.questions).length;
  const visibleClassCount = draft.classifications.filter((c) => c.visible !== false).length;

  // Calcular numeración real de preguntas y páginas para la vista previa en el editor
  const decoratedItems = (() => {
    let qNum = 0;
    let pageNum = 1;
    let seenAnyQuestion = false;
    return draft.questions.map((item) => {
      if (item.type === 'section') {
        if (seenAnyQuestion) pageNum += 1;
        return { item, isSection: true, pageNum, qNum: null };
      }
      seenAnyQuestion = true;
      qNum += 1;
      return { item, isSection: false, pageNum, qNum };
    });
  })();

  return (
    <div style={{ flex: 1, overflowY: 'auto', background: '#f9fafb' }} className="custom-scrollbar admin-content-pad">
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        {/* Encabezado ejecutivo */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: 14,
            marginBottom: 20,
            paddingBottom: 14,
            borderBottom: '1px solid #e4e4e7',
          }}
        >
          <div>
            <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 4 }}>
              Configuración Dinámica · ENSING
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.16rem', fontWeight: 700, margin: 0, color: '#09090b' }}>
                Gestor de Preguntas y Clasificaciones
              </h2>
              <span
                style={{
                  padding: '2px 8px',
                  borderRadius: 4,
                  fontSize: '0.62rem',
                  fontWeight: 600,
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase',
                  background: '#ffffff',
                  color: '#3f3f46',
                  border: '1px solid #e4e4e7',
                }}
              >
                {hasUnsavedChanges
                  ? 'Borrador sin publicar'
                  : `${activeCount} preguntas · ${pagesCount} ${pagesCount === 1 ? 'página' : 'páginas'} · ${visibleClassCount} estados`}
              </span>
            </div>
            <p style={{ fontSize: '0.76rem', color: '#71717a', margin: '3px 0 0' }}>
              Configure preguntas, etiquetas de clasificación y visibilidad de la leyenda del mapa en tiempo real.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={handleResetTemplate} className="btn-secondary-hover" style={S.secBtn}>
              <RotateCcw size={13} />
              <span>Plantilla Base</span>
            </button>

            {onPreviewField && (
              <button type="button" onClick={onPreviewField} className="btn-secondary-hover" style={S.secBtn}>
                <Eye size={13} />
                <span>Vista Operador</span>
              </button>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAndPublish}
              className="btn-primary-hover"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                height: 34,
                padding: '0 15px',
                borderRadius: 4,
                border: '1px solid #18181b',
                background: '#18181b',
                color: '#ffffff',
                fontWeight: 600,
                fontSize: '0.75rem',
                letterSpacing: '0.01em',
                cursor: saving ? 'not-allowed' : 'pointer',
              }}
            >
              <Save size={13} />
              <span>{saving ? 'Publicando…' : 'Guardar y Publicar'}</span>
            </button>
          </div>
        </div>

        {/* Feedback editorial monocromático */}
        {saveFeedback && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 14px',
              borderRadius: 2,
              marginBottom: 16,
              background: '#ffffff',
              border: '1px solid #e4e4e7',
              borderLeft: `2px solid ${saveFeedback.ok ? '#09090b' : '#52525b'}`,
              color: '#09090b',
              fontSize: '0.77rem',
              fontWeight: 500,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={14} color="#09090b" />
              <span>{saveFeedback.msg}</span>
            </div>
            <button type="button" onClick={() => setSaveFeedback(null)} style={{ background: 'none', border: 'none', color: '#71717a', cursor: 'pointer', display: 'flex' }}>
              <X size={14} />
            </button>
          </div>
        )}

        {/* Datos Generales del Operativo */}
        <div style={{ background: '#ffffff', border: '1px solid #eaecf0', borderRadius: 6, padding: '18px 20px', marginBottom: 16 }}>
          <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#09090b', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 12 }}>
            Datos Generales del Operativo
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div>
              <label style={S.label}>Nombre del Operativo / Proyecto</label>
              <input
                type="text"
                value={draft.projectName}
                onChange={(e) => updateDraft((p) => ({ ...p, projectName: e.target.value }))}
                placeholder="Ej. Levantamiento Corporativo · ENSING"
                style={S.input}
              />
            </div>
            <div>
              <label style={S.label}>Descripción para Operadores</label>
              <input
                type="text"
                value={draft.projectDescription}
                onChange={(e) => updateDraft((p) => ({ ...p, projectDescription: e.target.value }))}
                placeholder="Instrucción breve visible en la portada móvil..."
                style={S.input}
              />
            </div>
          </div>

          {/* Bloques opcionales del formulario de campo (apagados por defecto) */}
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid #f4f4f5' }}>
            <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#52525b', textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: 8 }}>
              Bloques Opcionales del Formulario (elija solo los que necesite mostrar al operador)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
              <label style={{ ...S.checkboxCard, height: 'auto', padding: '9px 11px', alignItems: 'flex-start' }}>
                <input
                  type="checkbox"
                  checked={Boolean(draft.showPointIdentity)}
                  onChange={(e) => updateDraft((p) => ({ ...p, showPointIdentity: e.target.checked }))}
                  style={{ width: 14, height: 14, accentColor: '#18181b', marginTop: 2, flexShrink: 0 }}
                />
                <span>
                  <strong style={{ display: 'block', fontSize: '0.74rem', color: '#18181b' }}>Identificación del punto y fecha</strong>
                  <span style={{ display: 'block', fontSize: '0.65rem', color: '#71717a', fontWeight: 400, marginTop: 1 }}>
                    Referencia, Zona/Sector y Fecha/Hora manual
                  </span>
                </span>
              </label>

              <label style={{ ...S.checkboxCard, height: 'auto', padding: '9px 11px', alignItems: 'flex-start' }}>
                <input
                  type="checkbox"
                  checked={Boolean(draft.showPhotoSection)}
                  onChange={(e) => updateDraft((p) => ({ ...p, showPhotoSection: e.target.checked }))}
                  style={{ width: 14, height: 14, accentColor: '#18181b', marginTop: 2, flexShrink: 0 }}
                />
                <span>
                  <strong style={{ display: 'block', fontSize: '0.74rem', color: '#18181b' }}>Evidencia fotográfica fija</strong>
                  <span style={{ display: 'block', fontSize: '0.65rem', color: '#71717a', fontWeight: 400, marginTop: 1 }}>
                    Bloque fijo para Tomar / Subir foto (o agréguela como pregunta)
                  </span>
                </span>
              </label>

              <label style={{ ...S.checkboxCard, height: 'auto', padding: '9px 11px', alignItems: 'flex-start' }}>
                <input
                  type="checkbox"
                  checked={Boolean(draft.showQuickIncidence)}
                  onChange={(e) => updateDraft((p) => ({ ...p, showQuickIncidence: e.target.checked }))}
                  style={{ width: 14, height: 14, accentColor: '#18181b', marginTop: 2, flexShrink: 0 }}
                />
                <span>
                  <strong style={{ display: 'block', fontSize: '0.74rem', color: '#18181b' }}>Registro rápido de incidencia</strong>
                  <span style={{ display: 'block', fontSize: '0.65rem', color: '#71717a', fontWeight: 400, marginTop: 1 }}>
                    Botones directos de Ausente y No Aplica
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* ── EDITOR COMPLETO DE CLASIFICACIÓN Y LEYENDA DEL MAPA ── */}
        <div style={{ background: '#ffffff', border: '1px solid #eaecf0', borderRadius: 6, marginBottom: 18, overflow: 'hidden' }}>
          <div
            onClick={() => setShowClassificationsEditor((v) => !v)}
            style={{
              padding: '13px 20px',
              background: '#ffffff',
              borderBottom: showClassificationsEditor ? '1px solid #eaecf0' : 'none',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              cursor: 'pointer',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <Sliders size={14} color="#18181b" />
              <span style={{ fontSize: '0.73rem', fontWeight: 700, color: '#18181b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Clasificación y Leyenda del Mapa ({draft.classificationTitle || 'Clasificación · ENSING'})
              </span>
              <span
                style={{
                  fontSize: '0.61rem',
                  fontWeight: 600,
                  letterSpacing: '0.05em',
                  padding: '2px 8px',
                  borderRadius: 4,
                  background: draft.showMapLegend ? '#f9fafb' : '#ffffff',
                  color: draft.showMapLegend ? '#18181b' : '#71717a',
                  border: '1px solid #e4e4e7',
                }}
              >
                {draft.showMapLegend ? `VISIBLE · ${visibleClassCount}/${draft.classifications.length}` : 'OCULTA EN MAPA'}
              </span>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', fontWeight: 600, color: '#3f3f46' }}>
              <span>{showClassificationsEditor ? 'Contraer' : 'Modificar / Ocultar'}</span>
              {showClassificationsEditor ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </div>
          </div>

          {showClassificationsEditor && (
            <div style={{ padding: '18px 20px' }}>
              {/* Título + Toggles de Visibilidad de Leyenda */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={S.label}>Título del Recuadro en el Mapa</label>
                  <input
                    type="text"
                    value={draft.classificationTitle}
                    onChange={(e) => updateDraft((p) => ({ ...p, classificationTitle: e.target.value }))}
                    placeholder="Clasificación · ENSING"
                    style={S.input}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <label style={S.checkboxCard}>
                    <input
                      type="checkbox"
                      checked={draft.showMapLegend !== false}
                      onChange={(e) => updateDraft((p) => ({ ...p, showMapLegend: e.target.checked }))}
                      style={{ width: 14, height: 14, accentColor: '#09090b' }}
                    />
                    <span>Mostrar cuadro de clasificación en el mapa</span>
                  </label>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                  <label style={S.checkboxCard}>
                    <input
                      type="checkbox"
                      checked={draft.showLiveOperatorInLegend !== false}
                      onChange={(e) => updateDraft((p) => ({ ...p, showLiveOperatorInLegend: e.target.checked }))}
                      style={{ width: 14, height: 14, accentColor: '#09090b' }}
                    />
                    <span>Mostrar "Operador en vivo" en la leyenda</span>
                  </label>
                </div>
              </div>

              {/* Lista de estados editables, reordenables y ocultables */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontSize: '0.64rem', fontWeight: 700, color: '#52525b', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Estados de Clasificación (use el ícono del ojo para ocultar o mostrar)
                </span>
                <button
                  type="button"
                  onClick={handleAddClassification}
                  className="btn-secondary-hover"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    height: 30,
                    padding: '0 12px',
                    borderRadius: 4,
                    border: '1px solid #d4d4d8',
                    background: '#ffffff',
                    color: '#18181b',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Plus size={12} /> Agregar Clasificación
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {draft.classifications.map((cls, idx) => {
                  const isHidden = cls.visible === false;
                  return (
                    <div
                      key={cls.id}
                      className="classification-row"
                      style={{
                        padding: '10px 12px',
                        borderRadius: 4,
                        border: `1px solid ${isHidden ? '#e4e4e7' : '#d4d4d8'}`,
                        background: isHidden ? '#fafafa' : '#ffffff',
                        opacity: isHidden ? 0.58 : 1,
                      }}
                    >
                      {/* Color Picker + presets */}
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                        <label
                          title="Cambiar color"
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: '50%',
                            background: cls.color,
                            border: '2px solid #27272a',
                            cursor: 'pointer',
                            display: 'block',
                            overflow: 'hidden',
                            position: 'relative',
                          }}
                        >
                          <input
                            type="color"
                            value={cls.color}
                            onChange={(e) => handleUpdateClassification(cls.id, { color: e.target.value })}
                            style={{ opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                          />
                        </label>
                        <div style={{ display: 'flex', gap: 2 }}>
                          {STATUS_COLOR_PRESETS.slice(0, 5).map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => handleUpdateClassification(cls.id, { color: hex })}
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                background: hex,
                                border: '1px solid #52525b',
                                padding: 0,
                                cursor: 'pointer',
                              }}
                              title={hex}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Nombre */}
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                          <span style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                            Nombre
                          </span>
                          {isHidden && (
                            <span style={{ fontSize: '0.58rem', fontWeight: 700, color: '#52525b', background: '#e4e4e7', padding: '1px 5px', borderRadius: 2 }}>
                              OCULTO
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={cls.label}
                          onChange={(e) => handleUpdateClassification(cls.id, { label: e.target.value })}
                          placeholder="Nombre del estado..."
                          style={{ ...S.input, height: 34, fontSize: '0.79rem', fontWeight: 600 }}
                        />
                      </div>

                      {/* Descripción */}
                      <div>
                        <span style={{ display: 'block', fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 3 }}>
                          Descripción (vista operador)
                        </span>
                        <input
                          type="text"
                          value={cls.sublabel || ''}
                          onChange={(e) => handleUpdateClassification(cls.id, { sublabel: e.target.value })}
                          placeholder="Breve explicación del estado..."
                          style={{ ...S.input, height: 34, fontSize: '0.77rem' }}
                        />
                      </div>

                      {/* Controles: Subir / Bajar / Ocultar / Eliminar */}
                      <div className="classification-controls">
                        <button
                          type="button"
                          title="Subir"
                          disabled={idx === 0}
                          onClick={() => handleMoveClassification(idx, -1)}
                          className="btn-secondary-hover"
                          style={{ ...S.iconBtn, opacity: idx === 0 ? 0.35 : 1 }}
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          title="Bajar"
                          disabled={idx === draft.classifications.length - 1}
                          onClick={() => handleMoveClassification(idx, 1)}
                          className="btn-secondary-hover"
                          style={{ ...S.iconBtn, opacity: idx === draft.classifications.length - 1 ? 0.35 : 1 }}
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          title={isHidden ? 'Mostrar clasificación' : 'Ocultar clasificación'}
                          onClick={() => handleUpdateClassification(cls.id, { visible: isHidden })}
                          className="btn-secondary-hover"
                          style={{
                            ...S.iconBtn,
                            background: isHidden ? '#f9fafb' : '#ffffff',
                            borderColor: isHidden ? '#e4e4e7' : '#d4d4d8',
                            color: isHidden ? '#a1a1aa' : '#18181b',
                          }}
                        >
                          {isHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                        </button>
                        <button
                          type="button"
                          title="Eliminar clasificación"
                          onClick={() => handleDeleteClassification(cls.id)}
                          className="btn-secondary-hover"
                          style={{ ...S.iconBtn, color: '#52525b' }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Layout 2 columnas (1 columna en celular): Preguntas + Paleta */}
        <div className="builder-layout">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {draft.questions.length === 0 ? (
              <div style={{ background: '#ffffff', border: '1px dashed #d4d4d8', borderRadius: 2, padding: '38px 20px', textAlign: 'center' }}>
                <FileText size={22} color="#71717a" style={{ marginBottom: 8 }} />
                <h3 style={{ margin: '0 0 4px', fontSize: '0.94rem', color: '#09090b' }}>Sin preguntas configuradas</h3>
                <p style={{ margin: 0, fontSize: '0.78rem', color: '#71717a' }}>
                  Seleccione un tipo de campo en el panel derecho para agregar la primera pregunta.
                </p>
              </div>
            ) : (
              decoratedItems.map(({ item: q, isSection, pageNum, qNum }, idx) => {
                const isEditing = editingId === q.id;
                const Icon = TYPE_ICONS[q.type] || Type;
                const typeMeta = QUESTION_TYPES.find((t) => t.id === q.type) || QUESTION_TYPES[0];
                const isChoice = q.type === 'single_choice' || q.type === 'multi_choice';

                return (
                  <div
                    key={q.id}
                    style={{
                      background: isSection ? '#fafafa' : '#ffffff',
                      border: isSection
                        ? `1px dashed ${isEditing ? '#18181b' : '#a1a1aa'}`
                        : `1px solid ${isEditing ? '#a1a1aa' : '#eaecf0'}`,
                      borderRadius: 6,
                      overflow: 'hidden',
                      opacity: q.active === false ? 0.55 : 1,
                      marginTop: isSection && idx > 0 ? 6 : 0,
                    }}
                  >
                    <div
                      className="question-header-row"
                      style={{
                        padding: '11px 14px',
                        background: isSection ? '#fafafa' : isEditing ? '#f9fafb' : '#ffffff',
                        borderBottom: isEditing ? '1px solid #eaecf0' : 'none',
                        cursor: 'pointer',
                      }}
                      onClick={() => setEditingId(isEditing ? null : q.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            width: isSection ? 28 : 24,
                            height: 24,
                            borderRadius: 4,
                            background: isSection ? '#ffffff' : '#f9fafb',
                            border: `1px solid ${isSection ? '#d4d4d8' : '#e4e4e7'}`,
                            color: '#18181b',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {isSection ? <SeparatorHorizontal size={13} color="#18181b" /> : qNum}
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          {isSection && (
                            <div style={{ fontSize: '0.58rem', fontWeight: 700, color: '#52525b', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 2 }}>
                              Salto de Página · Inicia Página {pageNum}
                            </div>
                          )}
                          <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#09090b', lineHeight: 1.35, wordBreak: 'break-word' }}>
                            {q.label || <span style={{ color: '#71717a', fontStyle: 'italic' }}>{isSection ? '(Sin título de página — clic para editar)' : '(Sin enunciado — clic para editar)'}</span>}
                          </div>
                          {isSection && q.placeholder && (
                            <div style={{ fontSize: '0.7rem', color: '#71717a', marginTop: 2 }}>{q.placeholder}</div>
                          )}
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.67rem', color: '#52525b', fontWeight: 600 }}>
                              <Icon size={11} /> {typeMeta.label}
                            </span>
                            {!isSection && q.required && (
                              <span style={{ fontSize: '0.59rem', fontWeight: 700, letterSpacing: '0.06em', color: '#09090b', background: '#fafafa', border: '1px solid #d4d4d8', padding: '1px 5px', borderRadius: 2 }}>
                                OBLIGATORIA
                              </span>
                            )}
                            {q.active === false && (
                              <span style={{ fontSize: '0.59rem', fontWeight: 700, letterSpacing: '0.06em', color: '#71717a', background: '#f4f4f5', padding: '1px 5px', borderRadius: 2 }}>
                                OCULTA
                              </span>
                            )}
                            {isChoice && (
                              <span style={{ fontSize: '0.66rem', color: '#71717a' }}>
                                {(q.options || []).length} opciones
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="question-header-actions" onClick={(e) => e.stopPropagation()}>
                        <button type="button" title="Subir" disabled={idx === 0} onClick={() => handleMoveQuestion(idx, -1)} className="btn-secondary-hover" style={{ ...S.iconBtn, opacity: idx === 0 ? 0.35 : 1 }}>
                          <ArrowUp size={12} />
                        </button>
                        <button type="button" title="Bajar" disabled={idx === draft.questions.length - 1} onClick={() => handleMoveQuestion(idx, 1)} className="btn-secondary-hover" style={{ ...S.iconBtn, opacity: idx === draft.questions.length - 1 ? 0.35 : 1 }}>
                          <ArrowDown size={12} />
                        </button>
                        <button type="button" title={q.active === false ? 'Activar' : 'Ocultar'} onClick={() => handleUpdateQuestion(q.id, { active: q.active === false })} className="btn-secondary-hover" style={S.iconBtn}>
                          {q.active === false ? <EyeOff size={12} color="#a1a1aa" /> : <Eye size={12} color="#09090b" />}
                        </button>
                        <button type="button" title="Duplicar" onClick={() => handleDuplicateQuestion(q)} className="btn-secondary-hover" style={S.iconBtn}>
                          <Copy size={12} />
                        </button>
                        <button type="button" title="Eliminar" onClick={() => handleDeleteQuestion(q.id)} className="btn-secondary-hover" style={{ ...S.iconBtn, color: '#52525b' }}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    {isEditing && isSection && (
                      <div style={{ padding: '15px 16px 17px', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div>
                          <label style={S.label}>Título de la Página / Sección *</label>
                          <input
                            type="text"
                            autoFocus
                            value={q.label}
                            onChange={(e) => handleUpdateQuestion(q.id, { label: e.target.value })}
                            placeholder="Ej. Sección 2 · Datos del Establecimiento"
                            style={S.input}
                          />
                        </div>
                        <div>
                          <label style={S.label}>Descripción o instrucción de esta página (Opcional)</label>
                          <input
                            type="text"
                            value={q.placeholder || ''}
                            onChange={(e) => handleUpdateQuestion(q.id, { placeholder: e.target.value })}
                            placeholder="Ej. Complete los siguientes datos antes de continuar..."
                            style={S.input}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.69rem', color: '#71717a' }}>
                            Use las flechas ↑ ↓ para mover este salto entre cualquier pregunta.
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="btn-secondary-hover"
                            style={{
                              padding: '5px 14px',
                              borderRadius: 4,
                              border: '1px solid #d4d4d8',
                              background: '#ffffff',
                              color: '#09090b',
                              fontSize: '0.73rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Cerrar edición
                          </button>
                        </div>
                      </div>
                    )}

                    {isEditing && !isSection && (
                      <div style={{ padding: '15px 16px 17px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div>
                          <label style={S.label}>Enunciado de la Pregunta *</label>
                          <input
                            type="text"
                            autoFocus
                            value={q.label}
                            onChange={(e) => handleUpdateQuestion(q.id, { label: e.target.value })}
                            placeholder="Escriba la pregunta exacta para los operadores..."
                            style={S.input}
                          />
                        </div>

                        <div className="question-edit-grid">
                          <div>
                            <label style={S.label}>Tipo de Campo</label>
                            <select
                              value={q.type}
                              onChange={(e) => handleUpdateQuestion(q.id, { type: e.target.value })}
                              style={S.input}
                            >
                              {QUESTION_TYPES.map((t) => (
                                <option key={t.id} value={t.id}>{t.label}</option>
                              ))}
                            </select>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                            <label style={S.checkboxCard}>
                              <input
                                type="checkbox"
                                checked={Boolean(q.required)}
                                onChange={(e) => handleUpdateQuestion(q.id, { required: e.target.checked })}
                                style={{ width: 14, height: 14, accentColor: '#09090b' }}
                              />
                              <span>Campo obligatorio</span>
                            </label>
                          </div>
                        </div>

                        {(q.type === 'text' || q.type === 'textarea' || q.type === 'number') && (
                          <div>
                            <label style={S.label}>Texto de referencia / Placeholder (Opcional)</label>
                            <input
                              type="text"
                              value={q.placeholder || ''}
                              onChange={(e) => handleUpdateQuestion(q.id, { placeholder: e.target.value })}
                              placeholder="Ej. Indique el dato solicitado..."
                              style={S.input}
                            />
                          </div>
                        )}

                        {q.type === 'multi_choice' && (
                          <div style={{ maxWidth: 240 }}>
                            <label style={S.label}>Límite máximo de selecciones (Opcional)</label>
                            <input
                              type="number"
                              min="1"
                              max="20"
                              value={q.maxSelect || ''}
                              onChange={(e) =>
                                handleUpdateQuestion(q.id, {
                                  maxSelect: e.target.value ? Number(e.target.value) : undefined,
                                })
                              }
                              placeholder="Sin límite"
                              style={S.input}
                            />
                          </div>
                        )}

                        {isChoice && (
                          <div style={{ background: '#fafafa', border: '1px solid #e4e4e7', borderRadius: 2, padding: '12px' }}>
                            <label style={{ ...S.label, marginBottom: 8 }}>Opciones de respuesta</label>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 9 }}>
                              {(q.options || []).map((opt, optIdx) => (
                                <div key={optIdx} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                                  <span style={{ fontSize: '0.69rem', color: '#71717a', width: 18, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                    {optIdx + 1}.
                                  </span>
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) => handleUpdateOption(q.id, optIdx, e.target.value)}
                                    style={{ ...S.input, height: 34, fontSize: '0.79rem', flex: 1 }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveOption(q.id, optIdx)}
                                    className="btn-secondary-hover"
                                    style={{ ...S.iconBtn, width: 30, height: 30, color: '#52525b' }}
                                    title="Quitar opción"
                                  >
                                    <X size={13} />
                                  </button>
                                </div>
                              ))}
                            </div>

                            <div style={{ display: 'flex', gap: 7 }}>
                              <input
                                type="text"
                                value={newOptionText[q.id] || ''}
                                onChange={(e) => setNewOptionText((p) => ({ ...p, [q.id]: e.target.value }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddOption(q.id);
                                  }
                                }}
                                placeholder="Nueva opción..."
                                style={{ ...S.input, height: 34, fontSize: '0.79rem', flex: 1 }}
                              />
                              <button
                                type="button"
                                onClick={() => handleAddOption(q.id)}
                                className="btn-secondary-hover"
                                style={{
                                  height: 34,
                                  padding: '0 12px',
                                  borderRadius: 4,
                                  border: '1px solid #d4d4d8',
                                  background: '#ffffff',
                                  color: '#18181b',
                                  fontWeight: 600,
                                  fontSize: '0.73rem',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <Plus size={12} /> Añadir
                              </button>
                            </div>
                          </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="btn-secondary-hover"
                            style={{
                              padding: '5px 14px',
                              borderRadius: 2,
                              border: '1px solid #d4d4d8',
                              background: '#ffffff',
                              color: '#09090b',
                              fontSize: '0.73rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Cerrar edición
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Paleta derecha (abajo en 2 columnas en celular) */}
          <div className="builder-palette-card" style={{ background: '#ffffff', border: '1px solid #eaecf0', borderRadius: 6, padding: '16px' }}>
            <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#09090b', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>
              Estructura / Páginas
            </div>
            <button
              type="button"
              onClick={() => handleAddQuestion('section')}
              className="btn-secondary-hover"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '9px 10px',
                borderRadius: 4,
                border: '1px dashed #a1a1aa',
                background: '#fafafa',
                color: '#18181b',
                textAlign: 'left',
                cursor: 'pointer',
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 4,
                  background: '#ffffff',
                  border: '1px solid #d4d4d8',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <SeparatorHorizontal size={13} color="#18181b" />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 700 }}>Separador de Página</div>
                <div style={{ fontSize: '0.65rem', color: '#71717a', lineHeight: 1.25 }}>Divide las preguntas en otra página</div>
              </div>
              <Plus size={12} color="#18181b" />
            </button>

            <div style={{ fontSize: '0.62rem', fontWeight: 700, color: '#09090b', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4, paddingTop: 12, borderTop: '1px solid #f4f4f5' }}>
              Agregar Pregunta
            </div>
            <p style={{ fontSize: '0.72rem', color: '#71717a', margin: '0 0 12px', lineHeight: 1.45 }}>
              Seleccione el tipo de dato que desea incorporar al formulario:
            </p>

            <div className="builder-palette-grid">
              {QUESTION_TYPES.filter((qt) => qt.id !== 'section').map((qt) => {
                const Icon = TYPE_ICONS[qt.id] || Type;
                return (
                  <button
                    key={qt.id}
                    type="button"
                    onClick={() => handleAddQuestion(qt.id)}
                    className="btn-secondary-hover"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 2,
                      border: '1px solid #e4e4e7',
                      background: '#fafafa',
                      color: '#09090b',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 2,
                        background: '#ffffff',
                        border: '1px solid #d4d4d8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Icon size={12} color="#09090b" />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.76rem', fontWeight: 600 }}>{qt.label}</div>
                      <div style={{ fontSize: '0.65rem', color: '#71717a', lineHeight: 1.25 }}>{qt.description}</div>
                    </div>
                    <Plus size={12} color="#52525b" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const S = {
  label: {
    display: 'block',
    fontSize: '0.62rem',
    fontWeight: 700,
    color: '#52525b',
    marginBottom: 5,
    textTransform: 'uppercase',
    letterSpacing: '0.07em',
  },
  input: {
    width: '100%',
    height: 36,
    padding: '0 11px',
    borderRadius: 4,
    border: '1px solid #d4d4d8',
    background: '#ffffff',
    color: '#18181b',
    fontSize: '0.8rem',
    boxSizing: 'border-box',
    outline: 'none',
  },
  checkboxCard: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: 36,
    padding: '0 11px',
    borderRadius: 4,
    background: '#f9fafb',
    border: '1px solid #e4e4e7',
    cursor: 'pointer',
    fontSize: '0.74rem',
    fontWeight: 500,
    color: '#27272a',
    width: '100%',
    boxSizing: 'border-box',
  },
  secBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    height: 34,
    padding: '0 12px',
    borderRadius: 4,
    border: '1px solid #d4d4d8',
    background: '#ffffff',
    color: '#18181b',
    fontWeight: 600,
    fontSize: '0.74rem',
    cursor: 'pointer',
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 4,
    border: '1px solid #e4e4e7',
    background: '#ffffff',
    color: '#52525b',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  },
};
