import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export function StepDots({ current, total }) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {Array.from({ length: total }, (_, i) => (
        <motion.div
          key={i}
          animate={{
            width: i + 1 === current ? 24 : 8,
            background: i + 1 === current ? '#09090b' : i + 1 < current ? '#52525b' : '#d4d4d8',
          }}
          transition={{ duration: 0.2 }}
          style={{ height: 3, borderRadius: 1 }}
        />
      ))}
    </div>
  );
}

/**
 * Escala numérica corporativa 1–5 (más seria y empresarial que estrellas decorativas)
 */
export function StarRating({ value, onChange }) {
  const [hov, setHov] = useState(0);
  const labels = ['', '1 — Muy bajo', '2 — Bajo', '3 — Medio', '4 — Alto', '5 — Excelente'];
  const activeVal = Number(hov || value || 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => {
          const selected = Number(value) === n;
          const highlighted = n <= activeVal;
          return (
            <button
              key={n}
              type="button"
              onMouseEnter={() => setHov(n)}
              onMouseLeave={() => setHov(0)}
              onClick={() => onChange(n)}
              style={{
                height: 38,
                background: selected ? '#09090b' : highlighted ? '#f4f4f5' : '#ffffff',
                border: `1px solid ${selected ? '#09090b' : highlighted ? '#71717a' : '#d4d4d8'}`,
                borderRadius: 2,
                cursor: 'pointer',
                color: selected ? '#ffffff' : '#09090b',
                fontSize: '0.84rem',
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {n}
            </button>
          );
        })}
      </div>
      <AnimatePresence mode="wait">
        <motion.p
          key={activeVal || 'empty'}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          style={{ fontSize: '0.72rem', fontWeight: 600, color: activeVal ? '#09090b' : '#71717a', margin: 0 }}
        >
          {activeVal ? labels[activeVal] : 'Seleccione una puntuación del 1 al 5'}
        </motion.p>
      </AnimatePresence>
    </div>
  );
}

export function Toggle({ on, onToggle, label, sub, icon: Icon }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '12px 14px',
        background: '#ffffff',
        border: `1px solid ${on ? '#09090b' : '#e4e4e7'}`,
        borderRadius: 2,
        cursor: 'pointer',
        marginBottom: 10,
      }}
      onClick={onToggle}
    >
      {Icon && <Icon size={16} color={on ? '#09090b' : '#71717a'} />}
      <div style={{ flex: 1 }}>
        <p style={{ fontWeight: 600, fontSize: '0.82rem', color: '#09090b', margin: 0 }}>{label}</p>
        {sub && <p style={{ fontSize: '0.71rem', color: '#71717a', margin: '2px 0 0' }}>{sub}</p>}
      </div>
      <div
        style={{
          width: 38,
          height: 20,
          borderRadius: 2,
          padding: 2,
          background: on ? '#09090b' : '#d4d4d8',
          transition: 'background 0.18s',
          flexShrink: 0,
        }}
      >
        <motion.div
          animate={{ x: on ? 18 : 0 }}
          transition={{ duration: 0.16 }}
          style={{
            width: 16,
            height: 16,
            borderRadius: 1,
            background: '#ffffff',
          }}
        />
      </div>
    </div>
  );
}

export function HBar({ label, val, pct, color = '#09090b', total, hideCount }) {
  const pOf = total > 0 ? Math.round((val / total) * 100) : 0;
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 5 }}>
        <span style={{ fontSize: '0.76rem', fontWeight: 600, color: '#09090b' }}>{label}</span>
        <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#09090b', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          {!hideCount && `${val} `}
          <span style={{ color: '#71717a', fontWeight: 500 }}>
            {hideCount ? `${pOf}%` : `(${pOf}%)`}
          </span>
        </span>
      </div>
      <div style={{ height: 4, background: '#f4f4f5', borderRadius: 1, overflow: 'hidden' }}>
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, pct)}%` }}
          transition={{ duration: 0.45 }}
          style={{ height: '100%', background: color === '#ffffff' ? '#52525b' : color }}
        />
      </div>
    </div>
  );
}
