import React, { useState } from 'react';
import { Eye, EyeOff, ShieldCheck, ArrowRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { BRAND } from '../constants';
import { registerEncuestadorCloud, loginUserCloud } from '../services/supabase';

export function AuthScreen({ onLogin }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [agreeTerms, setAgreeTerms] = useState(true);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  const handleLoginSubmit = async (e) => {
    e?.preventDefault();
    if (!email.trim() || !password.trim()) {
      setErrorMsg('Por favor complete su correo y contraseña.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);

    const result = await loginUserCloud(email, password);
    setLoading(false);

    if (result.success) {
      onLogin(result.user);
    } else {
      setErrorMsg(result.error || 'Credenciales no válidas.');
    }
  };

  const handleRegisterSubmit = async (e) => {
    e?.preventDefault();
    if (!name.trim() || !email.trim() || !password.trim()) {
      setErrorMsg('Por favor complete todos los campos.');
      return;
    }
    if (!agreeTerms) {
      setErrorMsg('Debe aceptar la política de privacidad y términos de uso.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);

    const res = await registerEncuestadorCloud({
      name: name.trim(),
      email: email.trim(),
      password: password.trim(),
      rol: 'encuestador',
    });

    setLoading(false);

    if (res?.success && res.user) {
      onLogin(res.user);
    } else {
      setErrorMsg(res?.error || 'No se pudo completar el registro. Intente nuevamente.');
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        height: '100%',
        background: '#ffffff',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Franja institucional superior blanca y limpia */}
      <div
        style={{
          minHeight: 46,
          padding: 'calc(8px + env(safe-area-inset-top, 0px)) 20px 8px',
          background: '#ffffff',
          borderBottom: '1px solid #eaecf0',
          color: '#18181b',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img
            src={BRAND.symbol}
            onError={(e) => { e.currentTarget.src = BRAND.symbolFallback; }}
            alt="ENSING"
            style={{ width: 20, height: 20, objectFit: 'contain' }}
          />
          <span style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.14em', color: '#18181b' }}>
            ENSING
          </span>
        </div>
        <span
          style={{
            fontSize: '0.59rem',
            fontWeight: 600,
            letterSpacing: '0.1em',
            color: '#71717a',
            textTransform: 'uppercase',
          }}
        >
          Plataforma Corporativa
        </span>
      </div>

      {/* Cuerpo Blanco con Logo Oficial ENSING */}
      <div
        style={{
          flex: 1,
          background: '#ffffff',
          padding: '22px 22px calc(24px + env(safe-area-inset-bottom, 0px))',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}
        className="custom-scrollbar"
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            paddingBottom: 20,
            marginBottom: 20,
            borderBottom: '1px solid #e4e4e7',
          }}
        >
          <img
            src={BRAND.logo}
            onError={(e) => { e.currentTarget.src = BRAND.logoFallback; }}
            alt="ENSING"
            style={{ height: 48, width: 'auto', objectFit: 'contain', display: 'block', marginBottom: 14 }}
          />

          <AnimatePresence mode="wait">
            {mode === 'login' && (
              <motion.div
                key="login-title"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                style={{ textAlign: 'center' }}
              >
                <h1 style={{ fontSize: '1.16rem', fontWeight: 700, color: '#09090b', margin: '0 0 4px', lineHeight: 1.25 }}>
                  Acceso al Sistema
                </h1>
                <p style={{ fontSize: '0.75rem', color: '#71717a', lineHeight: 1.45, margin: 0 }}>
                  Toma de datos y monitoreo georreferenciado en tiempo real
                </p>
              </motion.div>
            )}

            {mode === 'register' && (
              <motion.div
                key="register-title"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                style={{ textAlign: 'center' }}
              >
                <h1 style={{ fontSize: '1.16rem', fontWeight: 700, color: '#09090b', margin: '0 0 4px', lineHeight: 1.25 }}>
                  Registro de Operador
                </h1>
                <p style={{ fontSize: '0.75rem', color: '#71717a', lineHeight: 1.45, margin: 0 }}>
                  Alta de credenciales para levantamiento de datos en campo
                </p>
              </motion.div>
            )}

            {mode === 'forgot' && (
              <motion.div
                key="forgot-title"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                style={{ textAlign: 'center' }}
              >
                <h1 style={{ fontSize: '1.16rem', fontWeight: 700, color: '#09090b', margin: '0 0 4px', lineHeight: 1.25 }}>
                  Recuperación de Acceso
                </h1>
                <p style={{ fontSize: '0.75rem', color: '#71717a', lineHeight: 1.45, margin: 0 }}>
                  Ingrese su correo corporativo registrado
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence mode="wait">
          {mode === 'login' && (
            <motion.form
              key="login-form"
              onSubmit={handleLoginSubmit}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.15 }}
              style={{ display: 'flex', flexDirection: 'column', flex: 1 }}
            >
              <div style={{ marginBottom: 14 }}>
                <label style={S.fieldLabel}>Correo o Usuario</label>
                <input
                  type="text"
                  required
                  placeholder="usuario@ensing.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={S.input}
                />
              </div>

              <div style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={{ ...S.fieldLabel, marginBottom: 0 }}>Contraseña</label>
                  <button
                    type="button"
                    onClick={() => { setErrorMsg(null); setMode('forgot'); }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#52525b',
                      fontSize: '0.71rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0,
                      textDecoration: 'underline',
                    }}
                  >
                    ¿Olvidó su contraseña?
                  </button>
                </div>
                <div style={{ position: 'relative', width: '100%' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{ ...S.input, paddingRight: 42 }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: '#71717a',
                      padding: 4,
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.76rem', color: '#3f3f46', fontWeight: 500 }}>
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    style={{ width: 14, height: 14, accentColor: '#09090b', cursor: 'pointer' }}
                  />
                  Mantener sesión activa
                </label>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', color: '#71717a', fontWeight: 500 }}>
                  <ShieldCheck size={13} color="#09090b" /> Conexión cifrada
                </span>
              </div>

              {errorMsg && <div style={S.errorBox}>{errorMsg}</div>}

              <button type="submit" disabled={loading} style={S.primaryBtn} className="btn-primary-hover">
                <span>{loading ? 'Verificando acceso…' : 'Acceder al Sistema'}</span>
                {!loading && <ArrowRight size={15} />}
              </button>

              <div style={{ flex: 1, minHeight: 16 }} />

              <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #e4e4e7', textAlign: 'center', fontSize: '0.78rem', color: '#71717a' }}>
                ¿Nuevo operador de campo?{' '}
                <button
                  type="button"
                  onClick={() => { setErrorMsg(null); setMode('register'); }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#09090b',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: '0.78rem',
                    textDecoration: 'underline',
                  }}
                >
                  Crear cuenta
                </button>
              </div>
            </motion.form>
          )}

          {mode === 'register' && (
            <motion.form
              key="register-form"
              onSubmit={handleRegisterSubmit}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.15 }}
              style={{ display: 'flex', flexDirection: 'column', flex: 1 }}
            >
              <div style={{ marginBottom: 13 }}>
                <label style={S.fieldLabel}>Nombre Completo</label>
                <input
                  type="text"
                  required
                  placeholder="Nombre y apellido"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={S.input}
                />
              </div>

              <div style={{ marginBottom: 13 }}>
                <label style={S.fieldLabel}>Correo Electrónico</label>
                <input
                  type="email"
                  required
                  placeholder="operador@ensing.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={S.input}
                />
              </div>

              <div style={{ marginBottom: 13 }}>
                <label style={S.fieldLabel}>Contraseña</label>
                <div style={{ position: 'relative', width: '100%' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{ ...S.input, paddingRight: 42 }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: '#71717a',
                      padding: 4,
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, marginBottom: 16 }}>
                <input
                  type="checkbox"
                  id="agreeTerms"
                  checked={agreeTerms}
                  onChange={(e) => setAgreeTerms(e.target.checked)}
                  style={{ width: 14, height: 14, accentColor: '#09090b', marginTop: 2, cursor: 'pointer' }}
                />
                <label htmlFor="agreeTerms" style={{ fontSize: '0.73rem', color: '#52525b', lineHeight: 1.45, cursor: 'pointer' }}>
                  Acepto las políticas de privacidad y protocolos de captura de datos de <strong style={{ color: '#09090b' }}>ENSING</strong>.
                </label>
              </div>

              {errorMsg && <div style={S.errorBox}>{errorMsg}</div>}

              <button type="submit" disabled={loading} style={S.primaryBtn} className="btn-primary-hover">
                {loading ? 'Registrando…' : 'Registrar Cuenta de Operador'}
              </button>

              <div style={{ flex: 1, minHeight: 14 }} />

              <div style={{ textAlign: 'center', marginTop: 14, paddingTop: 14, borderTop: '1px solid #e4e4e7', fontSize: '0.78rem', color: '#71717a' }}>
                ¿Ya dispone de una cuenta?{' '}
                <button
                  type="button"
                  onClick={() => { setErrorMsg(null); setMode('login'); }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#09090b',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: '0.78rem',
                    textDecoration: 'underline',
                  }}
                >
                  Iniciar Sesión
                </button>
              </div>
            </motion.form>
          )}

          {mode === 'forgot' && (
            <motion.div
              key="forgot-form"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.15 }}
              style={{ display: 'flex', flexDirection: 'column', flex: 1 }}
            >
              <div style={{ marginBottom: 16 }}>
                <label style={S.fieldLabel}>Correo Electrónico</label>
                <input
                  type="email"
                  required
                  placeholder="usuario@ensing.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={S.input}
                />
              </div>

              {errorMsg && <div style={S.errorBox}>{errorMsg}</div>}

              <button
                type="button"
                onClick={() => {
                  setErrorMsg('Solicitud registrada. Contacte al Administrador ENSING para restablecer su contraseña.');
                  setTimeout(() => setMode('login'), 2400);
                }}
                style={S.primaryBtn}
                className="btn-primary-hover"
              >
                Solicitar Restablecimiento
              </button>

              <button
                type="button"
                onClick={() => { setErrorMsg(null); setMode('login'); }}
                style={{
                  marginTop: 14,
                  background: 'none',
                  border: 'none',
                  color: '#52525b',
                  fontWeight: 600,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  textAlign: 'center',
                  textDecoration: 'underline',
                }}
              >
                Volver a Iniciar Sesión
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

const S = {
  fieldLabel: {
    display: 'block',
    fontSize: '0.64rem',
    fontWeight: 700,
    color: '#52525b',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
  },
  input: {
    width: '100%',
    height: 42,
    padding: '0 13px',
    borderRadius: 4,
    border: '1px solid #d4d4d8',
    background: '#ffffff',
    fontSize: '0.84rem',
    color: '#18181b',
    outline: 'none',
    boxSizing: 'border-box',
    display: 'block',
  },
  primaryBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    height: 44,
    borderRadius: 4,
    border: '1px solid #18181b',
    background: '#18181b',
    color: '#ffffff',
    fontWeight: 600,
    fontSize: '0.84rem',
    letterSpacing: '0.02em',
    cursor: 'pointer',
  },
  errorBox: {
    padding: '9px 12px',
    borderRadius: 4,
    background: '#f9fafb',
    color: '#18181b',
    fontSize: '0.75rem',
    fontWeight: 500,
    marginBottom: 14,
    border: '1px solid #e4e4e7',
    textAlign: 'left',
  },
};
