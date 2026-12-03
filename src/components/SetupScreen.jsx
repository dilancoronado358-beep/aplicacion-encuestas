import React, { useState } from 'react';
import { ChevronRight, UserCheck, Target, Navigation } from 'lucide-react';
import { motion } from 'framer-motion';
import { BRAND } from '../constants';
import { Toggle } from './UI';

export function SetupScreen({ onDone }) {
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('20');
  const [gps, setGps] = useState(true);

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        padding: '40px 26px 28px',
        overflowY: 'auto',
        background: '#ffffff',
      }}
    >
      <div style={{ textAlign: 'center', marginBottom: 28 }}>
        <img
          src={BRAND.logo}
          onError={(e) => { e.currentTarget.src = BRAND.logoFallback; }}
          alt="ENSING"
          style={{ height: 52, width: 'auto', objectFit: 'contain', marginBottom: 16 }}
        />
        <h1 style={{ fontWeight: 700, fontSize: '1.4rem', color: '#0a0a0a', marginBottom: 6 }}>
          Configuración de Operador
        </h1>
        <p style={{ fontSize: '0.82rem', color: '#737373', lineHeight: 1.5, maxWidth: 300, margin: '0 auto' }}>
          Defina su perfil operativo para iniciar la toma de datos en tiempo real.
        </p>
      </div>

      <p style={{ fontWeight: 700, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#525252', marginBottom: 7 }}>
        Nombre completo del operador
      </p>
      <div style={{ position: 'relative', width: '100%', marginBottom: 16 }}>
        <UserCheck size={15} color="#737373" style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        <input
          autoFocus
          style={{
            width: '100%',
            height: 46,
            padding: '0 14px 0 40px',
            borderRadius: 4,
            fontSize: '0.88rem',
            outline: 'none',
            boxSizing: 'border-box',
            background: '#ffffff',
            border: '1px solid #d4d4d4',
            color: '#0a0a0a',
          }}
          placeholder="Ej. María García"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <p style={{ fontWeight: 700, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#525252', marginBottom: 7 }}>
        Meta diaria de registros
      </p>
      <div style={{ position: 'relative', width: '100%', marginBottom: 16 }}>
        <Target size={15} color="#737373" style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        <input
          type="number"
          min="1"
          max="500"
          style={{
            width: '100%',
            height: 46,
            padding: '0 14px 0 40px',
            borderRadius: 4,
            fontSize: '0.88rem',
            outline: 'none',
            boxSizing: 'border-box',
            background: '#ffffff',
            border: '1px solid #d4d4d4',
            color: '#0a0a0a',
          }}
          placeholder="20"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </div>

      <Toggle
        on={gps}
        onToggle={() => setGps((g) => !g)}
        icon={Navigation}
        label="Capturar ubicación GPS"
        sub="Adjunta coordenadas georreferenciadas a cada registro"
      />

      <div style={{ flex: 1 }} />

      <button
        disabled={!name.trim() || !goal}
        onClick={() => onDone({ name: name.trim(), goal: parseInt(goal, 10) || 20, gps })}
        className="btn-primary-hover"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          width: '100%',
          height: 46,
          marginTop: 8,
          borderRadius: 4,
          border: 'none',
          background: '#0a0a0a',
          color: '#ffffff',
          fontWeight: 600,
          fontSize: '0.9rem',
          cursor: 'pointer',
        }}
      >
        <span>Comenzar Operación</span>
        <ChevronRight size={17} strokeWidth={2.4} />
      </button>
    </motion.div>
  );
}
