import { HttpHeaders } from '@angular/common/http';

/**
 * Resuelve de forma centralizada la URL base del backend SEPAM:
 * - En Vercel / Producción HTTPS usa ruta relativa '' (proxy /api/* -> Oracle Cloud).
 * - En desarrollo local (:4200) apunta automáticamente a http://<hostname>:8000.
 * - En APK Capacitor o cuando se define ?server= o IP Hotspot manual, usa el host configurado.
 */
export function resolveApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const serverParam = params.get('server');
    if (serverParam) {
      const cleaned = serverParam.trim().replace(/\/+$/, '');
      localStorage.setItem('sepam_server_host', cleaned);
      return cleaned;
    }

    const savedHost = localStorage.getItem('sepam_server_host');
    if (savedHost) {
      return savedHost.trim().replace(/\/+$/, '');
    }

    if (window.location.protocol === 'capacitor:' || window.location.protocol === 'file:') {
      return 'http://192.168.137.1:8000';
    }

    if (window.location.port === '4200') {
      return `http://${window.location.hostname}:8000`;
    }
  }
  return '';
}

/**
 * Construye cabeceras HTTP incluyendo X-SEPAM-Key cuando hay una sesión PMU activa.
 */
export function buildSepamHeaders(): HttpHeaders {
  let headers = new HttpHeaders();
  if (typeof window !== 'undefined') {
    const key = localStorage.getItem('sepam_pmu_access_key');
    if (key) {
      headers = headers.set('X-SEPAM-Key', key);
    }
  }
  return headers;
}

/**
 * Formato militar 24h estándar (HH:MM:SS) para evitar inconsistencias de locale en DuckDB/SQLite.
 */
export function horaActual24h(conSegundos: boolean = true): string {
  const d = new Date();
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  const ss = d.getSeconds().toString().padStart(2, '0');
  return conSegundos ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
}

export function fechaActualDMY(): string {
  const d = new Date();
  const dd = d.getDate().toString().padStart(2, '0');
  const mm = (d.getMonth() + 1).toString().padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}
