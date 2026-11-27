import { Injectable, signal, computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { resolveApiBaseUrl } from './api-config.util';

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

@Injectable({
  providedIn: 'root'
})
export class NetworkService {
  private http = inject(HttpClient);

  private get baseUrl(): string {
    return resolveApiBaseUrl();
  }

  diagnostico = signal<DiagnosticoRedBackend | null>(null);
  cargando = signal(false);
  servidorOnline = signal(true);
  copiadoMensaje = signal<string | null>(null);

  // En Vercel (HTTPS) selecciona por defecto Nube; en Laptop/LAN selecciona Hotspot Local
  modoQrSeleccionado = signal<'local' | 'nube'>(
    typeof window !== 'undefined' && window.location.hostname.includes('vercel.app') ? 'nube' : 'local'
  );

  urlOficial = computed(() => {
    const diag = this.diagnostico();
    if (this.modoQrSeleccionado() === 'local') {
      if (diag && diag.url_local_brigadistas) {
        return diag.url_local_brigadistas;
      }
      if (typeof window !== 'undefined' && window.location.port === '4200') {
        return `http://${window.location.hostname}:4200/movil?modo=apk&server=http://${window.location.hostname}:8000`;
      }
      return 'http://192.168.137.1:8000/sepam/?modo=apk&server=http://192.168.137.1:8000';
    }
    return diag?.url_nube_brigadistas || 'https://sepam-mando-operativo.vercel.app/movil?modo=apk';
  });

  qrOficial = computed(() => {
    const diag = this.diagnostico();
    if (this.modoQrSeleccionado() === 'local' && diag?.qr_local_base64) {
      return diag.qr_local_base64;
    }
    if (this.modoQrSeleccionado() === 'nube' && diag?.qr_nube_base64) {
      return diag.qr_nube_base64;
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
