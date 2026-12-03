import * as XLSX from 'xlsx';
import { getClassificationsList, getStatusConfig, normalizeStatusKey } from '../constants';
import { notify } from '../components/NotifyProvider';

import { isPhotoValue } from './photoUtils';

const formatLocalTime = (val) => {
  if (!val) return 'N/A';
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month}/${year} ${hours}:${minutes}`;
  } catch {
    return String(val);
  }
};

const formatAnswerValue = (val) => {
  if (Array.isArray(val)) return val.join(', ');
  if (val === null || val === undefined || val === '') return '';
  const str = String(val);
  if (str.startsWith('data:image/')) return 'Fotografía adjunta (ver en plataforma)';
  return str;
};

const formatPhotoColumn = (val) => {
  if (!val || typeof val !== 'string') return '';
  if (val.startsWith('data:image/')) return 'Fotografía adjunta (ver en plataforma)';
  if (isPhotoValue(val)) return val;
  return '';
};

/**
 * Genera y descarga el reporte profesional de ENSING en formato Excel (.xlsx)
 * con columnas generadas dinámicamente según las preguntas configuradas por el Administrador.
 */
export const exportSurveysToExcel = (surveys = [], statsCounts = {}, encuestadoresStats = [], formConfig = null) => {
  try {
    const wb = XLSX.utils.book_new();
    const total = surveys.length;
    const fechaReporte = formatLocalTime(new Date());
    const statusConfig = getStatusConfig(formConfig);
    const visibleClassifications = getClassificationsList(formConfig, { includeHidden: false });
    const projectName = formConfig?.projectName || 'Toma de Datos en Tiempo Real · ENSING';
    const activeQuestions = (formConfig?.questions || []).filter((q) => q.active !== false);

    // 1. HOJA: RESUMEN EJECUTIVO
    const pct = (val) => (total > 0 ? ((val / total) * 100).toFixed(1) : '0.0');
    const firstId = visibleClassifications[0]?.id || 'positivo';
    const totalEfectivas = surveys.filter((s) => {
      const k = normalizeStatusKey(s.status || s.resultado_voto);
      return k !== 'ausente' && k !== 'no_aplica';
    }).length;
    const pctFavorable = totalEfectivas > 0 ? (((statsCounts[firstId] || 0) / totalEfectivas) * 100).toFixed(1) : '0.0';

    const resumenRows = [
      { 'REPORTE OFICIAL ENSING': 'ENSING · GROWTH PARTNER — SISTEMA DE TOMA DE DATOS EN TIEMPO REAL', 'VALOR / TOTAL': '', 'PORCENTAJE': '', 'DETALLE': '' },
      { 'REPORTE OFICIAL ENSING': `Proyecto / Operativo: ${projectName}`, 'VALOR / TOTAL': '', 'PORCENTAJE': '', 'DETALLE': '' },
      { 'REPORTE OFICIAL ENSING': `Fecha de Emisión: ${fechaReporte}`, 'VALOR / TOTAL': '', 'PORCENTAJE': '', 'DETALLE': '' },
      { 'REPORTE OFICIAL ENSING': '', 'VALOR / TOTAL': '', 'PORCENTAJE': '', 'DETALLE': '' },
      { 'REPORTE OFICIAL ENSING': `1. ${(formConfig?.classificationTitle || 'CLASIFICACIÓN · ENSING').toUpperCase()}`, 'VALOR / TOTAL': '', 'PORCENTAJE': '', 'DETALLE': '' },
      ...visibleClassifications.map((c) => ({
        'REPORTE OFICIAL ENSING': c.label.toUpperCase(),
        'VALOR / TOTAL': statsCounts[c.id] || 0,
        'PORCENTAJE': `${pct(statsCounts[c.id] || 0)}%`,
        'DETALLE': c.sublabel || '',
      })),
      { 'REPORTE OFICIAL ENSING': 'TOTAL GENERAL DE REGISTROS', 'VALOR / TOTAL': total, 'PORCENTAJE': '100.0%', 'DETALLE': 'Base consolidada en tiempo real' },
      { 'REPORTE OFICIAL ENSING': '', 'VALOR / TOTAL': '', 'PORCENTAJE': '', 'DETALLE': '' },
      { 'REPORTE OFICIAL ENSING': '2. INDICADORES DE EFECTIVIDAD', 'VALOR / TOTAL': '', 'PORCENTAJE': '', 'DETALLE': '' },
      { 'REPORTE OFICIAL ENSING': 'Registros Efectivos', 'VALOR / TOTAL': totalEfectivas, 'PORCENTAJE': `${pct(totalEfectivas)}%`, 'DETALLE': 'Contactos o puntos levantados' },
      { 'REPORTE OFICIAL ENSING': 'Tasa de Clasificación Principal sobre Efectivos', 'VALOR / TOTAL': `${pctFavorable}%`, 'PORCENTAJE': `${pctFavorable}%`, 'DETALLE': `${statusConfig[firstId]?.label || firstId} / Efectivos` },
    ];

    const wsResumen = XLSX.utils.json_to_sheet(resumenRows);
    wsResumen['!cols'] = [{ wch: 50 }, { wch: 20 }, { wch: 16 }, { wch: 48 }];
    XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen Ejecutivo');

    // 2. HOJA: BASE COMPLETA DE DATOS (CON COLUMNAS DINÁMICAS)
    const encuestasRows =
      surveys.length > 0
        ? surveys.map((s, idx) => {
            const stKey = normalizeStatusKey(s.status || s.resultado_voto);
            const stLabel = statusConfig[stKey]?.label || stKey;
            const hasCoords = s.hasCoords && s.lat != null && s.lng != null;
            const mapsLink = hasCoords
              ? `https://www.google.com/maps?q=${Number(s.lat).toFixed(6)},${Number(s.lng).toFixed(6)}`
              : 'Sin coordenadas';

            const row = {
              'N°': idx + 1,
              'Fecha y Hora': formatLocalTime(s.ts || s.created_at),
              'Operador': s.encuestador || 'No asignado',
              'Estado / Semáforo': stLabel,
              'Referencia / Punto': s.referencia || s.nombre || 'Punto Registrado',
              'Zona / Sector': s.zona || '',
            };

            // Agregar una columna por cada pregunta configurada por el administrador
            activeQuestions.forEach((q, qIdx) => {
              const colName = `${qIdx + 1}. ${q.label}`;
              row[colName] = formatAnswerValue(s.answers?.[q.id]);
            });

            row['Evidencia Fotográfica'] = formatPhotoColumn(s.photo_url);
            row['Observaciones'] = s.observaciones || '';
            row['Latitud (GPS)'] = hasCoords ? Number(s.lat).toFixed(6) : '';
            row['Longitud (GPS)'] = hasCoords ? Number(s.lng).toFixed(6) : '';
            row['Enlace Google Maps'] = mapsLink;
            row['ID Registro'] = s.id || '';
            return row;
          })
        : [
            {
              'N°': 1,
              'Fecha y Hora': 'Sin registros aún',
              'Operador': 'N/A',
              'Estado / Semáforo': 'N/A',
              'Referencia / Punto': 'Plantilla ENSING lista',
              'Zona / Sector': '',
            },
          ];

    const wsEncuestas = XLSX.utils.json_to_sheet(encuestasRows);
    wsEncuestas['!cols'] = [
      { wch: 6 },
      { wch: 18 },
      { wch: 24 },
      { wch: 24 },
      { wch: 26 },
      { wch: 20 },
      ...activeQuestions.map(() => ({ wch: 30 })),
      { wch: 34 },
      { wch: 30 },
      { wch: 14 },
      { wch: 14 },
      { wch: 44 },
      { wch: 34 },
    ];
    XLSX.utils.book_append_sheet(wb, wsEncuestas, 'Base Completa Datos');

    // 3. HOJA: RENDIMIENTO POR OPERADOR
    const encRows =
      encuestadoresStats.length > 0
        ? encuestadoresStats.map((e, idx) => {
            const row = {
              'N°': idx + 1,
              'Operador': e.nombre || 'N/A',
              'Correo': e.email || 'N/A',
              'Total Registros': e.total || 0,
            };
            visibleClassifications.forEach((c) => {
              row[c.label] = e[c.id] || 0;
            });
            row['% Principal'] = `${e.efectividad || 0}%`;
            row['Estado GPS'] = e.isOnline ? 'En Línea' : 'Inactivo';
            return row;
          })
        : [{ Aviso: 'No hay operadores con registros aún' }];

    const wsEnc = XLSX.utils.json_to_sheet(encRows);
    wsEnc['!cols'] = [
      { wch: 6 }, { wch: 24 }, { wch: 28 }, { wch: 16 },
      { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 },
      { wch: 20 }, { wch: 14 }, { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsEnc, 'Rendimiento Operadores');

    // 4. HOJA: ANÁLISIS POR PREGUNTA
    const analisisRows = [];
    activeQuestions
      .filter((q) => ['single_choice', 'multi_choice', 'yes_no', 'scale'].includes(q.type))
      .forEach((q) => {
        const counts = {};
        surveys.forEach((s) => {
          const ans = s.answers?.[q.id];
          if (Array.isArray(ans)) {
            ans.forEach((v) => { counts[v] = (counts[v] || 0) + 1; });
          } else if (ans !== undefined && ans !== null && String(ans).trim() !== '') {
            counts[String(ans)] = (counts[String(ans)] || 0) + 1;
          }
        });
        const sum = Object.values(counts).reduce((a, b) => a + b, 0);
        Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .forEach(([resp, cnt]) => {
            analisisRows.push({
              'Pregunta': q.label,
              'Opción / Respuesta': resp,
              'Cantidad': cnt,
              'Porcentaje': sum > 0 ? `${((cnt / sum) * 100).toFixed(1)}%` : '0.0%',
            });
          });
      });

    const wsAnalisis = XLSX.utils.json_to_sheet(
      analisisRows.length > 0
        ? analisisRows
        : [{ Pregunta: 'Sin respuestas estructuradas registradas aún', 'Opción / Respuesta': '-', Cantidad: 0, Porcentaje: '0.0%' }]
    );
    wsAnalisis['!cols'] = [{ wch: 44 }, { wch: 32 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsAnalisis, 'Análisis por Pregunta');

    // Descarga del archivo Excel (.xlsx)
    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileName = `Reporte_ENSING_Datos_${dateStamp}.xlsx`;

    try {
      const b64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
      const dataUri = 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,' + b64;
      const link = document.createElement('a');
      link.href = dataUri;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      setTimeout(() => document.body.removeChild(link), 800);
      return true;
    } catch {
      XLSX.writeFile(wb, fileName);
      return true;
    }
  } catch (error) {
    console.error('Error exportando Excel:', error);
    notify.error('Error al generar Excel', error?.message || 'No se pudo generar el archivo .xlsx.', { category: 'EXPORTACIÓN' });
    return false;
  }
};
