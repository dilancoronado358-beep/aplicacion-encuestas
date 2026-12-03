export const BRAND = {
  name: 'ENSING',
  tagline: 'Growth Partner · Toma de Datos en Tiempo Real',
  shortTag: 'ENSING · REALTIME',
  logo: '/ensing-logo.png',
  logoFallback: 'https://res.cloudinary.com/jellvthl/image/upload/v1796088052/ChatGPT_Image_10_ago_2026_23_27_17_1.png',
  symbol: '/ensing-symbol.png',
  symbolFallback: 'https://res.cloudinary.com/jellvthl/image/upload/v1796088189/ChatGPT_Image_9_ago_2026_08_49_19_p.m._1.png',
};

export const QUESTION_TYPES = [
  { id: 'single_choice', label: 'Selección única', description: 'El operador selecciona una única respuesta' },
  { id: 'multi_choice', label: 'Selección múltiple', description: 'Permite marcar varias opciones simultáneas' },
  { id: 'yes_no', label: 'Sí / No', description: 'Respuesta binaria rápida de un toque' },
  { id: 'scale', label: 'Escala (1 a 5)', description: 'Calificación de nivel o satisfacción' },
  { id: 'text', label: 'Texto corto', description: 'Nombre, código, referencia o dato breve' },
  { id: 'textarea', label: 'Texto largo', description: 'Observaciones o comentarios detallados' },
  { id: 'number', label: 'Numérico', description: 'Cantidades, conteos o indicadores numéricos' },
  { id: 'date', label: 'Fecha', description: 'Selector de fecha calendario' },
  { id: 'photo', label: 'Fotografía / Evidencia', description: 'Tomar foto con cámara o subir imagen desde galería' },
  { id: 'section', label: 'Separador de Página', description: 'Divide las preguntas en una nueva página o sección' },
];

/**
 * Devuelve únicamente las preguntas reales activas (excluyendo separadores de página).
 */
export const getRealQuestions = (questions = []) =>
  (Array.isArray(questions) ? questions : []).filter(
    (q) => q && q.active !== false && q.type !== 'section'
  );

/**
 * Divide las preguntas activas en páginas según los elementos de tipo 'section'.
 * Si no hay separadores, devuelve una única página con todas las preguntas activas.
 */
export const splitQuestionsIntoPages = (questions = []) => {
  const activeItems = (Array.isArray(questions) ? questions : []).filter(
    (q) => q && q.active !== false
  );

  const pages = [];
  let current = { title: '', description: '', questions: [] };
  let hasExplicitSection = false;

  activeItems.forEach((item) => {
    if (item.type === 'section') {
      hasExplicitSection = true;
      if (current.questions.length > 0 || current.title) {
        pages.push(current);
        current = {
          title: (item.label || '').trim(),
          description: (item.placeholder || '').trim(),
          questions: [],
        };
      } else {
        current.title = (item.label || '').trim();
        current.description = (item.placeholder || '').trim();
      }
    } else {
      current.questions.push(item);
    }
  });

  if (current.questions.length > 0 || pages.length === 0) {
    pages.push(current);
  }

  // Filtrar páginas vacías si existen otras páginas con preguntas reales
  const nonEmpty = pages.filter((p) => p.questions.length > 0);
  const finalPages = nonEmpty.length > 0 ? nonEmpty : pages;

  let questionOffset = 0;
  return finalPages.map((p, idx) => {
    const startIndex = questionOffset;
    questionOffset += p.questions.length;
    return {
      pageIndex: idx,
      pageNumber: idx + 1,
      title: p.title || (hasExplicitSection ? `Página ${idx + 1}` : ''),
      description: p.description || '',
      questions: p.questions,
      startIndex,
    };
  });
};

export const STATUS_COLOR_PRESETS = [
  '#15803d',
  '#d97706',
  '#dc2626',
  '#ffffff',
  '#737373',
  '#0a0a0a',
  '#2563eb',
  '#7c3aed',
  '#0f766e',
];

export const STATUS_KEYS = ['positivo', 'seguimiento', 'negativo', 'ausente', 'no_aplica'];

export const DEFAULT_CLASSIFICATIONS = [
  {
    id: 'positivo',
    label: 'Favorable / Confirmado',
    sublabel: 'Registro validado con respuesta positiva o confirmación efectiva',
    badgeText: 'CONFIRMADO',
    color: '#15803d',
    visible: true,
  },
  {
    id: 'seguimiento',
    label: 'En Seguimiento',
    sublabel: 'Caso en evaluación que requiere validación o contacto posterior',
    badgeText: 'SEGUIMIENTO',
    color: '#d97706',
    visible: true,
  },
  {
    id: 'negativo',
    label: 'Sin Interés / Crítico',
    sublabel: 'Respuesta negativa, rechazo o alerta detectada en el punto',
    badgeText: 'CRÍTICO',
    color: '#dc2626',
    visible: true,
  },
  {
    id: 'ausente',
    label: 'Sin Respuesta / Ausente',
    sublabel: 'No se encontró contacto disponible al momento del levantamiento',
    badgeText: 'AUSENTE',
    color: '#ffffff',
    visible: true,
  },
  {
    id: 'no_aplica',
    label: 'No Aplica / Inaccesible',
    sublabel: 'Ubicación cerrada, sin actividad o fuera del alcance del estudio',
    badgeText: 'NO APLICA',
    color: '#737373',
    visible: true,
  },
];

const isLightHex = (hex = '') => {
  const clean = String(hex).replace('#', '').trim();
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 210;
};

export const enrichClassification = (item = {}) => {
  const color = item.color || '#0a0a0a';
  const light = isLightHex(color);
  const label = (item.label || item.defaultLabel || item.id || 'Estado').trim();
  const badgeText =
    (item.badgeText && item.badgeText.trim()) ||
    label.split(/[\s/]+/)[0].toUpperCase().slice(0, 14);

  return {
    id: String(item.id || `st_${Date.now()}`),
    label,
    defaultLabel: label,
    sublabel: item.sublabel || '',
    badgeText,
    color,
    border: light ? '#262626' : color,
    bg: light ? '#fafafa' : '#f8fafc',
    text: light ? '#262626' : color,
    visible: item.visible !== false,
  };
};

export const BASE_STATUS_META = DEFAULT_CLASSIFICATIONS.reduce((acc, item) => {
  acc[item.id] = enrichClassification(item);
  return acc;
}, {});

export const normalizeStatusKey = (raw) => {
  if (!raw) return 'seguimiento';
  const clean = String(raw).trim();
  const lower = clean.toLowerCase();
  const legacyMap = {
    voto_seguro: 'positivo',
    positivo: 'positivo',
    indeciso: 'seguimiento',
    seguimiento: 'seguimiento',
    no_vota: 'negativo',
    negativo: 'negativo',
    nadie_en_casa: 'ausente',
    ausente: 'ausente',
    no_trabajable: 'no_aplica',
    no_aplica: 'no_aplica',
  };
  return legacyMap[lower] || clean;
};

/**
 * Devuelve la lista ordenada de clasificaciones configuradas por el administrador.
 * Compatible tanto con formConfig completo como con objetos legacy statusLabels.
 */
export const getClassificationsList = (formConfigOrLabels = null, { includeHidden = false } = {}) => {
  let rawList = [];

  if (formConfigOrLabels && Array.isArray(formConfigOrLabels.classifications) && formConfigOrLabels.classifications.length > 0) {
    rawList = formConfigOrLabels.classifications;
  } else {
    const customLabels =
      formConfigOrLabels && formConfigOrLabels.statusLabels
        ? formConfigOrLabels.statusLabels
        : (formConfigOrLabels && typeof formConfigOrLabels === 'object' ? formConfigOrLabels : {});

    rawList = DEFAULT_CLASSIFICATIONS.map((item) => ({
      ...item,
      label: (customLabels && customLabels[item.id] && String(customLabels[item.id]).trim()) || item.label,
    }));
  }

  const enriched = rawList.map(enrichClassification);
  return includeHidden ? enriched : enriched.filter((c) => c.visible !== false);
};

/**
 * Mapa { [id]: enrichedClassification } incluyendo estados ocultos y heredados para renderizar registros históricos.
 */
export const getStatusConfig = (formConfigOrLabels = null) => {
  const map = { ...BASE_STATUS_META };
  const all = getClassificationsList(formConfigOrLabels, { includeHidden: true });
  all.forEach((item) => {
    map[item.id] = item;
  });
  return map;
};

export const getStatusOptions = (formConfigOrLabels = null) => {
  return getClassificationsList(formConfigOrLabels, { includeHidden: false });
};

export const DEFAULT_FORM_CONFIG = {
  version: 4,
  projectName: 'Toma de Datos en Tiempo Real · ENSING',
  projectDescription: 'Levantamiento georreferenciado de campo administrado dinámicamente desde el centro de control ENSING.',
  classificationTitle: 'Clasificación · ENSING',
  showMapLegend: true,
  showLiveOperatorInLegend: true,
  showPointIdentity: false,
  showPhotoSection: false,
  showQuickIncidence: false,
  updatedAt: null,
  classifications: DEFAULT_CLASSIFICATIONS.map((c) => ({ ...c })),
  statusLabels: {
    positivo: 'Favorable / Confirmado',
    seguimiento: 'En Seguimiento',
    negativo: 'Sin Interés / Crítico',
    ausente: 'Sin Respuesta / Ausente',
    no_aplica: 'No Aplica / Inaccesible',
  },
  questions: [
    {
      id: 'q_contacto',
      label: 'Nombre del contacto, empresa o referencia',
      type: 'text',
      required: false,
      placeholder: 'Ej. Nombre del entrevistado o establecimiento...',
      active: true,
    },
    {
      id: 'q_categorias',
      label: 'Variables o necesidades prioritarias detectadas',
      type: 'multi_choice',
      required: true,
      maxSelect: 3,
      options: [
        'Crecimiento Comercial',
        'Digitalización y Procesos',
        'Calidad de Servicio',
        'Infraestructura y Operación',
        'Soporte Técnico',
        'Otro',
      ],
      active: true,
    },
    {
      id: 'q_interes',
      label: 'Nivel de receptividad / interés registrado',
      type: 'single_choice',
      required: true,
      options: ['Alto', 'Medio', 'Bajo', 'No aplica'],
      active: true,
    },
    {
      id: 'q_seguimiento',
      label: '¿Autoriza contacto o visita de seguimiento?',
      type: 'yes_no',
      required: false,
      active: true,
    },
    {
      id: 'q_calificacion',
      label: 'Evaluación general del punto (1 a 5)',
      type: 'scale',
      required: false,
      active: true,
    },
    {
      id: 'q_observaciones',
      label: 'Observaciones técnicas de campo',
      type: 'textarea',
      required: false,
      placeholder: 'Notas adicionales, hallazgos relevantes o detalles de la visita...',
      active: true,
    },
  ],
};

export const TOTAL_STEPS = 2;

export const getLocalDatetimeString = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

export const createBlankCapture = () => ({
  fecha: getLocalDatetimeString(),
  referencia: '',
  zona: '',
  status: '',
  answers: {},
  photo_url: '',
  observaciones: '',
});

export const ENSING_THEME = {
  bg: '#ffffff',
  bgApp: '#f5f5f5',
  bgSurface: '#fafafa',
  bgElevated: '#ffffff',
  bgInput: '#ffffff',
  text: '#0a0a0a',
  textSec: '#404040',
  textMuted: '#737373',
  border: '#e5e5e5',
  borderStrong: '#d4d4d4',
  accent: '#0a0a0a',
  accentBright: '#262626',
  accentDeep: '#000000',
  accentSoft: '#f5f5f5',
  accentBorder: '#0a0a0a',
  footerBg: '#ffffff',
  adminSheet: '#ffffff',
  statCardBg: '#ffffff',
  badgeBg: '#f5f5f5',
  offlineBg: '#171717',
  offlineText: '#ffffff',
  tabBg: '#f5f5f5',
};

export const LIGHT = ENSING_THEME;
export const DARK = ENSING_THEME;
