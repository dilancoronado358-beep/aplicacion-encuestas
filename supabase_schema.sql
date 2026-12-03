-- ==============================================================================
-- SCHEMA SUPABASE: ENSING - SISTEMA DE TOMA DE DATOS EN TIEMPO REAL
-- ==============================================================================

-- 1. TABLA DE OPERADORES Y ADMINISTRADORES
CREATE TABLE IF NOT EXISTS public.encuestadores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    nombre TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    rol TEXT DEFAULT 'encuestador', -- 'admin' | 'encuestador'
    activo BOOLEAN DEFAULT true
);

COMMENT ON TABLE public.encuestadores IS 'Usuarios ENSING con roles diferenciados (admin / encuestador)';

-- 2. TABLA DE REGISTROS DINÁMICOS Y CONFIGURACIÓN DE FORMULARIO
CREATE TABLE IF NOT EXISTS public.encuestas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    ts TIMESTAMPTZ DEFAULT timezone('utc'::text, now()),
    tipo_visita TEXT DEFAULT 'efectiva', -- 'efectiva' | 'ausente' | 'no_aplica' | 'system_form_config'
    resultado_voto TEXT, -- 'positivo' | 'seguimiento' | 'negativo' | 'ausente' | 'no_aplica'
    nombre TEXT,
    whatsapp TEXT,
    parroquia TEXT NOT NULL,
    candidato TEXT,
    conoce_candidato TEXT, -- JSON con respuestas dinámicas o configuración de preguntas del administrador
    votaria_candidato TEXT,
    encuestador TEXT NOT NULL,
    encuestador_id TEXT,
    lat TEXT NOT NULL,
    lng TEXT NOT NULL,
    uploaded BOOLEAN DEFAULT true
);

ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS tipo_visita TEXT DEFAULT 'efectiva';
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS resultado_voto TEXT;
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS encuestador_id TEXT;
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS uploaded BOOLEAN DEFAULT true;

COMMENT ON TABLE public.encuestas IS 'Registros georreferenciados en tiempo real y esquema dinámico ENSING';

-- 3. ÍNDICES DE RENDIMIENTO
CREATE INDEX IF NOT EXISTS idx_encuestas_lat_lng ON public.encuestas (lat, lng);
CREATE INDEX IF NOT EXISTS idx_encuestas_resultado_voto ON public.encuestas (resultado_voto);
CREATE INDEX IF NOT EXISTS idx_encuestas_tipo_visita ON public.encuestas (tipo_visita);
CREATE INDEX IF NOT EXISTS idx_encuestas_encuestador ON public.encuestas (encuestador);
CREATE INDEX IF NOT EXISTS idx_encuestas_ts ON public.encuestas (ts DESC);
CREATE INDEX IF NOT EXISTS idx_encuestadores_email ON public.encuestadores (email);

-- 4. ROW LEVEL SECURITY (RLS)
ALTER TABLE public.encuestadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.encuestas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acceso total encuestadores" ON public.encuestadores;
CREATE POLICY "Acceso total encuestadores" ON public.encuestadores FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Acceso total encuestas" ON public.encuestas;
CREATE POLICY "Acceso total encuestas" ON public.encuestas FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

GRANT ALL ON TABLE public.encuestadores TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.encuestas TO anon, authenticated, service_role;

-- 5. ADMINISTRADOR POR DEFECTO ENSING
INSERT INTO public.encuestadores (nombre, email, password, rol, activo)
VALUES ('Administrador ENSING', 'admin@ensing.com', 'ensing2026', 'admin', true)
ON CONFLICT (email) DO UPDATE SET rol = 'admin', password = 'ensing2026';

-- 6. TABLA PARA RASTREO GPS EN TIEMPO REAL DE OPERADORES
CREATE TABLE IF NOT EXISTS public.encuestadores_ubicaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    email TEXT UNIQUE NOT NULL,
    nombre TEXT NOT NULL,
    lat NUMERIC NOT NULL,
    lng NUMERIC NOT NULL,
    accuracy NUMERIC DEFAULT 10,
    activo BOOLEAN DEFAULT true
);

COMMENT ON TABLE public.encuestadores_ubicaciones IS 'Ubicaciones GPS en tiempo real de operadores ENSING';

CREATE INDEX IF NOT EXISTS idx_encuestadores_ubicaciones_email ON public.encuestadores_ubicaciones (email);
CREATE INDEX IF NOT EXISTS idx_encuestadores_ubicaciones_updated_at ON public.encuestadores_ubicaciones (updated_at DESC);

ALTER TABLE public.encuestadores_ubicaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Acceso total encuestadores_ubicaciones" ON public.encuestadores_ubicaciones;
CREATE POLICY "Acceso total encuestadores_ubicaciones" ON public.encuestadores_ubicaciones FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
GRANT ALL ON TABLE public.encuestadores_ubicaciones TO anon, authenticated, service_role;
