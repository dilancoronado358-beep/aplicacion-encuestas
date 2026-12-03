-- ==============================================================================
-- SQL DEDICADO PARA PREGUNTAS Y CLASIFICACIONES DINÁMICAS · ENSING
-- Ejecutar en: Supabase -> SQL Editor -> New Query -> Run
-- ==============================================================================

-- 1. TABLA MAESTRA DE FORMULARIOS, CLASIFICACIONES Y CONFIGURACIÓN DEL MAPA
CREATE TABLE IF NOT EXISTS public.formularios_ensing (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    nombre_operativo TEXT NOT NULL DEFAULT 'Toma de Datos en Tiempo Real · ENSING',
    descripcion TEXT DEFAULT '',
    titulo_clasificacion TEXT NOT NULL DEFAULT 'Clasificación · ENSING',
    mostrar_leyenda_mapa BOOLEAN NOT NULL DEFAULT true,
    mostrar_operador_leyenda BOOLEAN NOT NULL DEFAULT true,
    clasificaciones JSONB NOT NULL DEFAULT '[]'::jsonb,
    preguntas JSONB NOT NULL DEFAULT '[]'::jsonb,
    activo BOOLEAN NOT NULL DEFAULT true
);

COMMENT ON TABLE public.formularios_ensing IS 'Configuración activa de formularios, preguntas y clasificaciones de mapa administrables por ENSING';

-- 2. TABLA RELACIONAL DE PREGUNTAS (UNA FILA POR PREGUNTA PARA CONSULTAS Y AUDITORÍA)
CREATE TABLE IF NOT EXISTS public.preguntas_ensing (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    formulario_id UUID NOT NULL REFERENCES public.formularios_ensing(id) ON DELETE CASCADE,
    codigo TEXT NOT NULL,
    orden INTEGER NOT NULL DEFAULT 1,
    enunciado TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'text', -- 'single_choice' | 'multi_choice' | 'yes_no' | 'scale' | 'text' | 'textarea' | 'number' | 'date' | 'photo' | 'section'
    obligatoria BOOLEAN NOT NULL DEFAULT false,
    activa BOOLEAN NOT NULL DEFAULT true,
    placeholder TEXT DEFAULT '',
    opciones JSONB NOT NULL DEFAULT '[]'::jsonb,
    max_selecciones INTEGER
);

COMMENT ON TABLE public.preguntas_ensing IS 'Listado relacional de preguntas del formulario activo ENSING';

-- 3. COLUMNAS COMPLEMENTARIAS EN TABLA DE REGISTROS Y FORMULARIOS (SIN ROMPER DATOS EXISTENTES)
ALTER TABLE public.formularios_ensing ADD COLUMN IF NOT EXISTS opciones_formulario JSONB NOT NULL DEFAULT '{"showPointIdentity":false,"showPhotoSection":false,"showQuickIncidence":false}'::jsonb;
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS formulario_id UUID;
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS gps_accuracy NUMERIC;
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS gps_source TEXT DEFAULT 'gnss';
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS respuestas JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.encuestas ADD COLUMN IF NOT EXISTS foto_url TEXT;

-- 4. ÍNDICES DE RENDIMIENTO
CREATE INDEX IF NOT EXISTS idx_formularios_ensing_activo ON public.formularios_ensing (activo, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_preguntas_ensing_formulario_orden ON public.preguntas_ensing (formulario_id, orden);
CREATE INDEX IF NOT EXISTS idx_preguntas_ensing_activa ON public.preguntas_ensing (activa);

-- 5. HABILITAR ROW LEVEL SECURITY (RLS) Y POLÍTICAS DE ACCESO
ALTER TABLE public.formularios_ensing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preguntas_ensing ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acceso total formularios_ensing" ON public.formularios_ensing;
CREATE POLICY "Acceso total formularios_ensing"
    ON public.formularios_ensing
    FOR ALL
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);

DROP POLICY IF EXISTS "Acceso total preguntas_ensing" ON public.preguntas_ensing;
CREATE POLICY "Acceso total preguntas_ensing"
    ON public.preguntas_ensing
    FOR ALL
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);

GRANT ALL ON TABLE public.formularios_ensing TO anon, authenticated, service_role;
GRANT ALL ON TABLE public.preguntas_ensing TO anon, authenticated, service_role;

-- 6. SEMILLA INICIAL (SOLO SI AÚN NO EXISTE NINGÚN FORMULARIO ACTIVO)
DO $$
DECLARE
    v_form_id UUID;
BEGIN
    SELECT id INTO v_form_id FROM public.formularios_ensing WHERE activo = true LIMIT 1;

    IF v_form_id IS NULL THEN
        INSERT INTO public.formularios_ensing (
            nombre_operativo,
            descripcion,
            titulo_clasificacion,
            mostrar_leyenda_mapa,
            mostrar_operador_leyenda,
            clasificaciones,
            preguntas,
            activo
        )
        VALUES (
            'Toma de Datos en Tiempo Real · ENSING',
            'Levantamiento georreferenciado de campo administrado dinámicamente desde el centro de control ENSING.',
            'Clasificación · ENSING',
            true,
            true,
            '[
                {"id":"positivo","label":"Favorable / Confirmado","sublabel":"Registro validado con respuesta positiva o confirmación efectiva","badgeText":"CONFIRMADO","color":"#15803d","visible":true},
                {"id":"seguimiento","label":"En Seguimiento","sublabel":"Caso en evaluación que requiere validación o contacto posterior","badgeText":"SEGUIMIENTO","color":"#d97706","visible":true},
                {"id":"negativo","label":"Sin Interés / Crítico","sublabel":"Respuesta negativa, rechazo o alerta detectada en el punto","badgeText":"CRÍTICO","color":"#dc2626","visible":true},
                {"id":"ausente","label":"Sin Respuesta / Ausente","sublabel":"No se encontró contacto disponible al momento del levantamiento","badgeText":"AUSENTE","color":"#ffffff","visible":true},
                {"id":"no_aplica","label":"No Aplica / Inaccesible","sublabel":"Ubicación cerrada, sin actividad o fuera del alcance del estudio","badgeText":"NO APLICA","color":"#737373","visible":true}
            ]'::jsonb,
            '[
                {"id":"q_contacto","label":"Nombre del contacto, empresa o referencia","type":"text","required":false,"placeholder":"Ej. Nombre del entrevistado o establecimiento...","options":[],"active":true},
                {"id":"q_categorias","label":"Variables o necesidades prioritarias detectadas","type":"multi_choice","required":true,"maxSelect":3,"options":["Crecimiento Comercial","Digitalización y Procesos","Calidad de Servicio","Infraestructura y Operación","Soporte Técnico","Otro"],"active":true},
                {"id":"q_interes","label":"Nivel de receptividad / interés registrado","type":"single_choice","required":true,"options":["Alto","Medio","Bajo","No aplica"],"active":true},
                {"id":"q_seguimiento","label":"¿Autoriza contacto o visita de seguimiento?","type":"yes_no","required":false,"options":[],"active":true},
                {"id":"q_calificacion","label":"Evaluación general del punto (1 a 5)","type":"scale","required":false,"options":[],"active":true},
                {"id":"q_observaciones","label":"Observaciones técnicas de campo","type":"textarea","required":false,"placeholder":"Notas adicionales, hallazgos relevantes o detalles de la visita...","options":[],"active":true}
            ]'::jsonb,
            true
        )
        RETURNING id INTO v_form_id;

        INSERT INTO public.preguntas_ensing (formulario_id, codigo, orden, enunciado, tipo, obligatoria, activa, placeholder, opciones, max_selecciones)
        VALUES
            (v_form_id, 'q_contacto', 1, 'Nombre del contacto, empresa o referencia', 'text', false, true, 'Ej. Nombre del entrevistado o establecimiento...', '[]'::jsonb, null),
            (v_form_id, 'q_categorias', 2, 'Variables o necesidades prioritarias detectadas', 'multi_choice', true, true, '', '["Crecimiento Comercial","Digitalización y Procesos","Calidad de Servicio","Infraestructura y Operación","Soporte Técnico","Otro"]'::jsonb, 3),
            (v_form_id, 'q_interes', 3, 'Nivel de receptividad / interés registrado', 'single_choice', true, true, '', '["Alto","Medio","Bajo","No aplica"]'::jsonb, null),
            (v_form_id, 'q_seguimiento', 4, '¿Autoriza contacto o visita de seguimiento?', 'yes_no', false, true, '', '[]'::jsonb, null),
            (v_form_id, 'q_calificacion', 5, 'Evaluación general del punto (1 a 5)', 'scale', false, true, '', '[]'::jsonb, null),
            (v_form_id, 'q_observaciones', 6, 'Observaciones técnicas de campo', 'textarea', false, true, 'Notas adicionales, hallazgos relevantes o detalles de la visita...', '[]'::jsonb, null);
    END IF;
END $$;

-- 7. BUCKET DE STORAGE PARA EVIDENCIAS FOTOGRÁFICAS (OPCIONAL PERO RECOMENDADO)
INSERT INTO storage.buckets (id, name, public)
VALUES ('evidencias-ensing', 'evidencias-ensing', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Lectura publica evidencias ensing" ON storage.objects;
CREATE POLICY "Lectura publica evidencias ensing"
    ON storage.objects
    FOR SELECT
    TO anon, authenticated
    USING (bucket_id = 'evidencias-ensing');

DROP POLICY IF EXISTS "Subida evidencias ensing" ON storage.objects;
CREATE POLICY "Subida evidencias ensing"
    ON storage.objects
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (bucket_id = 'evidencias-ensing');
