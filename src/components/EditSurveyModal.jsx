import React, { useState } from 'react';
import { X, Save, Check, MapPin, Camera } from 'lucide-react';
import { getClassificationsList, getRealQuestions, normalizeStatusKey } from '../constants';
import { PhotoCaptureField } from './PhotoCaptureField';
import { StarRating } from './UI';
import { isPhotoValue } from '../services/photoUtils';

export function EditSurveyModal({ record, formConfig, onSave, onClose }) {
  const activeQuestions = getRealQuestions(formConfig?.questions);
  const classifications = getClassificationsList(formConfig, { includeHidden: true });

  const [referencia, setReferencia] = useState(record?.referencia || record?.nombre || '');
  const [zona, setZona] = useState(record?.zona || '');
  const [encuestador, setEncuestador] = useState(record?.encuestador || '');
  const [status, setStatus] = useState(normalizeStatusKey(record?.status || record?.resultado_voto));
  const [observaciones, setObservaciones] = useState(record?.observaciones || '');
  const [photoUrl, setPhotoUrl] = useState(record?.photo_url || '');
  const [lat, setLat] = useState(record?.lat != null && record?.lat !== '' ? String(record.lat) : '');
  const [lng, setLng] = useState(record?.lng != null && record?.lng !== '' ? String(record.lng) : '');
  const [answers, setAnswers] = useState(() => ({ ...(record?.answers || {}) }));
  const [saving, setSaving] = useState(false);

  const activeQuestionIds = new Set(activeQuestions.map((q) => q.id));
  const extraAnswerKeys = Object.keys(answers).filter(
    (k) => !activeQuestionIds.has(k) && answers[k] !== undefined && answers[k] !== null && answers[k] !== ''
  );

  const setAnswer = (qId, val) => {
    setAnswers((prev) => ({ ...prev, [qId]: val }));
  };

  const toggleMultiOption = (q, opt) => {
    setAnswers((prev) => {
      const cur = Array.isArray(prev[q.id]) ? [...prev[q.id]] : [];
      if (cur.includes(opt)) {
        return { ...prev, [q.id]: cur.filter((x) => x !== opt) };
      }
      if (q.maxSelect && cur.length >= q.maxSelect) return prev;
      return { ...prev, [q.id]: [...cur, opt] };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);

    const parsedLat = lat.trim() !== '' && !isNaN(parseFloat(lat)) ? parseFloat(lat) : null;
    const parsedLng = lng.trim() !== '' && !isNaN(parseFloat(lng)) ? parseFloat(lng) : null;

    const questionLabels = { ...(record?.question_labels || {}) };
    activeQuestions.forEach((q) => {
      questionLabels[q.id] = q.label;
    });

    const updatedRecord = {
      ...record,
      referencia: referencia.trim() || 'Punto Registrado',
      nombre: referencia.trim() || 'Punto Registrado',
      zona: zona.trim(),
      encuestador: encuestador.trim() || 'Operador ENSING',
      status,
      resultado_voto: status,
      observaciones: observaciones.trim(),
      photo_url: photoUrl,
      answers,
      question_labels: questionLabels,
      lat: parsedLat,
      lng: parsedLng,
      hasCoords: parsedLat != null && parsedLng != null,
    };

    const ok = await onSave(updatedRecord);
    setSaving(false);
    if (ok) onClose();
  };

  const showGeneralPhoto = Boolean(formConfig?.showPhotoSection || isPhotoValue(photoUrl));

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2200,
        background: 'rgba(24, 24, 27, 0.4)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 640,
          maxHeight: '90dvh',
          background: '#ffffff',
          border: '1px solid #e4e4e7',
          borderRadius: 8,
          boxShadow: '0 24px 52px rgba(0, 0, 0, 0.16)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: '#18181b',
        }}
      >
        {/* Cabecera */}
        <div
          style={{
            padding: '15px 18px',
            borderBottom: '1px solid #eaecf0',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.6rem', fontWeight: 700, color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 3 }}>
              Auditoría · Edición de Registro
            </div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#09090b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {record?.referencia || 'Editar Registro'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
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

        {/* Cuerpo desplazable */}
        <div
          className="custom-scrollbar"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            background: '#f9fafb',
          }}
        >
          {/* Datos generales */}
          <div style={S.section}>
            <div style={S.sectionTitle}>Datos Generales</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <div>
                <label style={S.label}>Referencia / Punto</label>
                <input
                  type="text"
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                  style={S.input}
                  placeholder="Referencia del registro"
                />
              </div>

              <div>
                <label style={S.label}>Clasificación</label>
                <select value={status} onChange={(e) => setStatus(e.target.value)} style={S.input}>
                  {classifications.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={S.label}>Operador</label>
                <input
                  type="text"
                  value={encuestador}
                  onChange={(e) => setEncuestador(e.target.value)}
                  style={S.input}
                />
              </div>

              <div>
                <label style={S.label}>Zona / Sector</label>
                <input
                  type="text"
                  value={zona}
                  onChange={(e) => setZona(e.target.value)}
                  style={S.input}
                  placeholder="Sin zona"
                />
              </div>
            </div>
          </div>

          {/* Respuestas del formulario */}
          {activeQuestions.length > 0 && (
            <div style={S.section}>
              <div style={S.sectionTitle}>Respuestas del Formulario ({activeQuestions.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                {activeQuestions.map((q, idx) => {
                  const val = answers[q.id];
                  const optionsWithCurrent =
                    q.type === 'single_choice' && val && !(q.options || []).includes(val)
                      ? [val, ...(q.options || [])]
                      : q.options || [];

                  return (
                    <div key={q.id}>
                      <label style={S.label}>
                        {idx + 1}. {q.label}
                      </label>

                      {q.type === 'textarea' && (
                        <textarea
                          rows={2}
                          value={val || ''}
                          onChange={(e) => setAnswer(q.id, e.target.value)}
                          style={{ ...S.input, height: 'auto', padding: '8px 10px', resize: 'vertical' }}
                        />
                      )}

                      {q.type === 'number' && (
                        <input
                          type="number"
                          step="any"
                          value={val ?? ''}
                          onChange={(e) => setAnswer(q.id, e.target.value)}
                          style={S.input}
                        />
                      )}

                      {q.type === 'date' && (
                        <input
                          type="date"
                          value={val ? String(val).slice(0, 10) : ''}
                          onChange={(e) => setAnswer(q.id, e.target.value)}
                          style={S.input}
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
                                  height: 36,
                                  borderRadius: 4,
                                  border: `1px solid ${selected ? '#18181b' : '#d4d4d8'}`,
                                  background: selected ? '#18181b' : '#ffffff',
                                  color: selected ? '#ffffff' : '#27272a',
                                  fontWeight: 600,
                                  fontSize: '0.78rem',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: 5,
                                }}
                              >
                                {selected && <Check size={12} />}
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {q.type === 'scale' && (
                        <div style={{ padding: '4px 0' }}>
                          <StarRating value={Number(val || 0)} onChange={(n) => setAnswer(q.id, n)} />
                        </div>
                      )}

                      {q.type === 'single_choice' && (
                        <select
                          value={val || ''}
                          onChange={(e) => setAnswer(q.id, e.target.value)}
                          style={S.input}
                        >
                          <option value="">— Sin respuesta —</option>
                          {optionsWithCurrent.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}

                      {q.type === 'multi_choice' && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {Array.from(new Set([...(q.options || []), ...(Array.isArray(val) ? val : [])])).map((opt) => {
                            const selected = Array.isArray(val) && val.includes(opt);
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => toggleMultiOption(q, opt)}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: 4,
                                  border: `1px solid ${selected ? '#18181b' : '#d4d4d8'}`,
                                  background: selected ? '#18181b' : '#ffffff',
                                  color: selected ? '#ffffff' : '#27272a',
                                  fontSize: '0.74rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {q.type === 'photo' && (
                        <PhotoCaptureField
                          value={val || ''}
                          onChange={(img) => setAnswer(q.id, img)}
                          disabled={saving}
                          compact
                        />
                      )}

                      {!['textarea', 'number', 'date', 'yes_no', 'scale', 'single_choice', 'multi_choice', 'photo'].includes(q.type) && (
                        <input
                          type="text"
                          value={val ?? ''}
                          onChange={(e) => setAnswer(q.id, e.target.value)}
                          style={S.input}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Preguntas históricas que ya no están activas pero tienen datos guardados */}
          {extraAnswerKeys.length > 0 && (
            <div style={S.section}>
              <div style={S.sectionTitle}>Otros Campos Guardados</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {extraAnswerKeys.map((k) => {
                  const val = answers[k];
                  const lbl = record?.question_labels?.[k] || k;
                  return (
                    <div key={k}>
                      <label style={S.label}>{lbl}</label>
                      {isPhotoValue(val) ? (
                        <PhotoCaptureField
                          value={val}
                          onChange={(img) => setAnswer(k, img)}
                          disabled={saving}
                          compact
                        />
                      ) : (
                        <input
                          type="text"
                          value={Array.isArray(val) ? val.join(', ') : String(val ?? '')}
                          onChange={(e) => setAnswer(k, e.target.value)}
                          style={S.input}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Evidencia fotográfica general */}
          {showGeneralPhoto && (
            <div style={S.section}>
              <div style={{ ...S.sectionTitle, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Camera size={12} />
                <span>Evidencia Fotográfica General</span>
              </div>
              <PhotoCaptureField
                value={photoUrl}
                onChange={(img) => setPhotoUrl(img)}
                disabled={saving}
                compact
              />
            </div>
          )}

          {/* Observaciones y Coordenadas GPS */}
          <div style={S.section}>
            <div style={S.sectionTitle}>Observaciones y Georreferencia</div>
            <div style={{ marginBottom: 10 }}>
              <label style={S.label}>Observaciones</label>
              <input
                type="text"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
                style={S.input}
                placeholder="Notas adicionales..."
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ ...S.label, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <MapPin size={10} /> Latitud
                </label>
                <input
                  type="text"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  style={{ ...S.input, fontFamily: 'monospace' }}
                  placeholder="Ej. 0.596801"
                />
              </div>
              <div>
                <label style={{ ...S.label, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <MapPin size={10} /> Longitud
                </label>
                <input
                  type="text"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  style={{ ...S.input, fontFamily: 'monospace' }}
                  placeholder="Ej. -77.835814"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Pie de acciones */}
        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid #eaecf0',
            background: '#ffffff',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="btn-secondary-hover"
            style={{
              height: 36,
              padding: '0 14px',
              borderRadius: 4,
              border: '1px solid #d4d4d8',
              background: '#ffffff',
              color: '#3f3f46',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn-primary-hover"
            style={{
              height: 36,
              padding: '0 16px',
              borderRadius: 4,
              border: '1px solid #18181b',
              background: '#18181b',
              color: '#ffffff',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: saving ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Save size={13} />
            <span>{saving ? 'Guardando…' : 'Guardar Cambios'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

const S = {
  section: {
    background: '#ffffff',
    border: '1px solid #eaecf0',
    borderRadius: 6,
    padding: '13px 14px',
  },
  sectionTitle: {
    fontSize: '0.62rem',
    fontWeight: 700,
    color: '#52525b',
    textTransform: 'uppercase',
    letterSpacing: '0.09em',
    marginBottom: 10,
    paddingBottom: 6,
    borderBottom: '1px solid #f4f4f5',
  },
  label: {
    display: 'block',
    fontSize: '0.66rem',
    fontWeight: 700,
    color: '#3f3f46',
    marginBottom: 4,
  },
  input: {
    width: '100%',
    height: 36,
    padding: '0 10px',
    borderRadius: 4,
    border: '1px solid #d4d4d8',
    background: '#ffffff',
    color: '#09090b',
    fontSize: '0.79rem',
    boxSizing: 'border-box',
    outline: 'none',
    fontFamily: 'inherit',
  },
};
