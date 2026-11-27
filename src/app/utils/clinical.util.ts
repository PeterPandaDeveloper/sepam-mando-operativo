import { TriageColor } from '../models/emergency.model';

export interface StartEvaluationInput {
  camina: boolean;
  respira: boolean;
  frecuenciaRespiratoria: number;
  pulsoRadialPresente: boolean;
  llenadoCapilarSegundos?: number;
  obedeceOrdenes: boolean;
}

export interface StartEvaluationResult {
  color: TriageColor;
  criterio: string;
}

/**
 * Validador oficial Módulo 10 del Registro Civil del Ecuador para cédulas de ciudadanía (10 dígitos).
 */
export function validarCedulaEcuatoriana(cedula: string): boolean {
  const ced = (cedula || '').trim();
  if (!/^\d{10}$/.test(ced)) return false;

  const provincia = parseInt(ced.substring(0, 2), 10);
  if ((provincia < 1 || provincia > 24) && provincia !== 30) return false;

  const tercerDigito = parseInt(ced.charAt(2), 10);
  if (tercerDigito >= 6) return false;

  const coeficientes = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let valor = parseInt(ced.charAt(i), 10) * coeficientes[i];
    if (valor >= 10) valor -= 9;
    suma += valor;
  }

  const digitoVerificador = (10 - (suma % 10)) % 10;
  return digitoVerificador === parseInt(ced.charAt(9), 10);
}

/**
 * Algoritmo Clínico Internacional START (Simple Triage and Rapid Treatment).
 * Elimina el sesgo subjetivo de sub-triaje o sobre-triaje bajo estrés.
 */
export function evaluarAlgoritmoSTART(input: StartEvaluationInput): StartEvaluationResult {
  if (input.camina) {
    return {
      color: 'VERDE',
      criterio: 'START: Paciente deambula por sí mismo (Lesionado leve / Diferido)'
    };
  }

  if (!input.respira) {
    return {
      color: 'NEGRO',
      criterio: 'START: Apnea persistente tras apertura manual de vía aérea (Expectante)'
    };
  }

  if (input.frecuenciaRespiratoria > 30 || input.frecuenciaRespiratoria < 10) {
    return {
      color: 'ROJO',
      criterio: `START: Alteración ventilatoria crítica (FR ${input.frecuenciaRespiratoria} rpm)`
    };
  }

  const capilarLento = (input.llenadoCapilarSegundos ?? 1.5) > 2;
  if (!input.pulsoRadialPresente || capilarLento) {
    return {
      color: 'ROJO',
      criterio: 'START: Compromiso hemodinámico (Pulso radial ausente o llenado capilar > 2s)'
    };
  }

  if (!input.obedeceOrdenes) {
    return {
      color: 'ROJO',
      criterio: 'START: Déficit neurológico agudo (No obedece órdenes sencillas)'
    };
  }

  return {
    color: 'AMARILLO',
    criterio: 'START: No deambula, pero ventilación, perfusión y estado mental estables (Urgente)'
  };
}

/**
 * Cálculo exacto de la Escala de Coma de Glasgow (Ocular 1-4 + Verbal 1-5 + Motora 1-6 = 3-15).
 */
export function calcularEscalaGlasgow(
  ocular: number,
  verbal: number,
  motora: number
): { total: number; severidad: 'LEVE' | 'MODERADO' | 'GRAVE' } {
  const safeO = Number.isFinite(ocular) ? ocular : 4;
  const safeV = Number.isFinite(verbal) ? verbal : 5;
  const safeM = Number.isFinite(motora) ? motora : 6;
  const o = Math.min(4, Math.max(1, Math.round(safeO)));
  const v = Math.min(5, Math.max(1, Math.round(safeV)));
  const m = Math.min(6, Math.max(1, Math.round(safeM)));
  const total = o + v + m;

  let severidad: 'LEVE' | 'MODERADO' | 'GRAVE' = 'LEVE';
  if (total <= 8) severidad = 'GRAVE';
  else if (total <= 12) severidad = 'MODERADO';

  return { total, severidad };
}

/**
 * Utilidades desacopladas de exportación de archivos en cliente (CSV UTF-8 BOM y Excel HTML).
 */
export function descargarArchivoCSV(cabeceras: string[], filas: Array<Array<string | number | undefined>>, nombreArchivo: string): void {
  if (typeof document === 'undefined') return;
  const escapar = (val: string | number | undefined) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lineaCabecera = cabeceras.map(escapar).join(',') + '\n';
  const lineasDatos = filas.map(f => f.map(escapar).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + lineaCabecera + lineasDatos], { type: 'text/csv;charset=utf-8;' });
  dispararDescargaBlob(blob, nombreArchivo);
}

export function descargarArchivoExcelHtml(
  titulo: string,
  columnas: string[],
  filas: Array<Array<string | number | undefined>>,
  nombreArchivo: string
): void {
  if (typeof document === 'undefined') return;
  const ths = columnas
    .map(c => `<th style="background:#07483b;color:#ffffff;padding:8px;border:1px solid #cbd5e1;">${c}</th>`)
    .join('');
  const trs = filas
    .map(
      r =>
        `<tr>${r
          .map(celda => `<td style="padding:6px;border:1px solid #cbd5e1;">${String(celda ?? '').replace(/</g, '&lt;')}</td>`)
          .join('')}</tr>`
    )
    .join('');
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"></head><body><h3>${titulo}</h3><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
  const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  dispararDescargaBlob(blob, nombreArchivo);
}

function dispararDescargaBlob(blob: Blob, nombreArchivo: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', nombreArchivo);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
