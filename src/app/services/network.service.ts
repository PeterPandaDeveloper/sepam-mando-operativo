import { Injectable, signal, computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { resolveApiBaseUrl, buildSepamHeaders } from './api-config.util';

export interface DiagnosticoRedBackend {
  so: string;
  modo_activo: string;
  mensaje_modo: string;
  ip_recomendada: string;
  cable_ethernet_conectado: boolean;
  hotspot_activo: boolean;
  wifi: {
    conectado: boolean;
    ssid: string;
    senal_porcentaje: number;
    velocidad_mbps: number;
  };
  interfaces: Array<{
    alias: string;
    ip: string;
    estado: string;
    es_apipa: boolean;
  }>;
  internet_disponible: boolean;
  latencia_internet_ms: number | null;
  servidor_oracle_online: boolean;
  latencia_oracle_ms: number | null;
  url_local_brigadistas: string;
  qr_local_base64: string;
  url_nube_brigadistas: string;
  qr_nube_base64: string;
}

export interface PaseQrOnboarding {
  token: string;
  evento_id: string;
  evento_nombre: string;
  expira_en_horas: number;
  url_nube_onboarding: string;
  qr_nube_base64: string;
  url_local_onboarding: string;
  qr_local_base64: string;
}

@Injectable({
  providedIn: 'root'
})
export class NetworkService {
  private http = inject(HttpClient);

  private get baseUrl(): string {
    return resolveApiBaseUrl();
  }

  diagnostico = signal<DiagnosticoRedBackend | null>(null);
  paseQrOnboarding = signal<PaseQrOnboarding | null>(null);
  cargando = signal(false);
  generandoPase = signal(false);
  servidorOnline = signal(true);
  copiadoMensaje = signal<string | null>(null);

  modoQrSeleccionado = signal<'local' | 'nube'>(
    typeof window !== 'undefined' && window.location.hostname.includes('vercel.app') ? 'nube' : 'local'
  );

  urlOficial = computed(() => {
    const pase = this.paseQrOnboarding();
    const diag = this.diagnostico();
    if (this.modoQrSeleccionado() === 'local') {
      if (pase?.url_local_onboarding) return pase.url_local_onboarding;
      if (diag?.url_local_brigadistas) return diag.url_local_brigadistas;
      if (typeof window !== 'undefined' && window.location.port === '4200') {
        return `http://${window.location.hostname}:4200/movil?modo=apk&server=http://${window.location.hostname}:8000`;
      }
      return 'http://192.168.137.1:8000/sepam/?modo=apk&server=http://192.168.137.1:8000';
    }
    if (pase?.url_nube_onboarding) return pase.url_nube_onboarding;
    return diag?.url_nube_brigadistas || 'https://sepam-mando-operativo.vercel.app/movil?modo=apk';
  });

  qrOficial = computed(() => {
    const pase = this.paseQrOnboarding();
    const diag = this.diagnostico();
    if (this.modoQrSeleccionado() === 'local') {
      if (pase?.qr_local_base64) return pase.qr_local_base64;
      if (diag?.qr_local_base64) return diag.qr_local_base64;
    }
    if (this.modoQrSeleccionado() === 'nube') {
      if (pase?.qr_nube_base64) return pase.qr_nube_base64;
      if (diag?.qr_nube_base64) return diag.qr_nube_base64;
    }
    const url = this.urlOficial();
    return `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(url)}&color=07483b&bgcolor=ffffff&margin=1`;
  });

  constructor() {
    this.actualizarDiagnosticoRed();
  }

  actualizarDiagnosticoRed() {
    this.cargando.set(true);
    this.http.get<DiagnosticoRedBackend>(`${this.baseUrl}/api/red/diagnostico`).subscribe({
      next: (data) => {
        this.diagnostico.set(data);
        if (data.so === 'Linux') {
          this.modoQrSeleccionado.set('nube');
        }
        this.servidorOnline.set(true);
        this.cargando.set(false);
      },
      error: () => {
        this.servidorOnline.set(false);
        this.cargando.set(false);
      }
    });
  }

  generarPaseQrOnboarding(duracionHoras: number = 12) {
    this.generandoPase.set(true);
    this.http.post<PaseQrOnboarding>(
      `${this.baseUrl}/api/onboarding/generar-qr`,
      { duracion_horas: duracionHoras },
      { headers: buildSepamHeaders() }
    ).subscribe({
      next: (pase) => {
        this.paseQrOnboarding.set(pase);
        this.generandoPase.set(false);
      },
      error: () => {
        this.generandoPase.set(false);
      }
    });
  }

  copiarTexto(texto: string, etiqueta: string = 'Enlace copiado') {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(texto).then(() => {
        this.copiadoMensaje.set(`${etiqueta} al portapapeles`);
        setTimeout(() => this.copiadoMensaje.set(null), 3000);
      }).catch(() => {
        this.copiadoMensaje.set(`Copiado: ${texto}`);
        setTimeout(() => this.copiadoMensaje.set(null), 3000);
      });
    }
  }
}
