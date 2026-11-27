import { HttpHeaders } from '@angular/common/http';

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
 * Incluye tanto X-SEPAM-Key (clave temporal PMU 2h) como Authorization Bearer Token firmado HMAC.
 */
export function buildSepamHeaders(): HttpHeaders {
  let headers = new HttpHeaders();
  if (typeof window !== 'undefined') {
    const key = localStorage.getItem('sepam_pmu_access_key');
    if (key) {
      headers = headers.set('X-SEPAM-Key', key);
    }
    const bearer = localStorage.getItem('sepam_session_token');
    if (bearer) {
      headers = headers.set('Authorization', `Bearer ${bearer}`);
    }
  }
  return headers;
}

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
