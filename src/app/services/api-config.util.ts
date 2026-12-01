import { HttpHeaders } from '@angular/common/http';

export const CLOUD_PRODUCTION_URL = 'https://sepam-mando-operativo.vercel.app';

/**
 * Detecta si la aplicación corre empaquetada dentro del contenedor nativo Ionic + Capacitor (APK Android / iOS).
 */
export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as any).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    return true;
  }
  return (
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:' ||
    window.location.protocol === 'file:'
  );
}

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

    // En la APK nativa Android/iOS conecta Plug & Play a la nube HTTPS por defecto
    // (o cambia a IP Hotspot local cuando el brigadista escanea un QR local)
    if (isNativeCapacitorApp()) {
      return CLOUD_PRODUCTION_URL;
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
