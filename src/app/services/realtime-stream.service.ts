import { Injectable, signal, OnDestroy, NgZone, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { resolveApiBaseUrl } from './api-config.util';

export interface EventoRealtimeSSE {
  event: string;
  timestamp: number;
  data: any;
}

/**
 * Cliente reactivo de Server-Sent Events (SSE) con reconexión exponencial automática.
 * Recibe pushes en <20ms desde el backend FastAPI/Redis sin saturar la red móvil con polling agresivo.
 */
@Injectable({
  providedIn: 'root'
})
export class RealtimeStreamService implements OnDestroy {
  private zone = inject(NgZone);
  private eventSource: EventSource | null = null;
  private reconnectTimer: any = null;
  private intentos = 0;

  conectadoSSE = signal<boolean>(false);
  eventos$ = new Subject<EventoRealtimeSSE>();

  constructor() {
    this.conectar();
  }

  conectar(): void {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    this.cerrar();

    const url = `${resolveApiBaseUrl()}/api/stream`;
    try {
      const es = new EventSource(url);
      this.eventSource = es;

      es.addEventListener('conectado', () => {
        this.zone.run(() => {
          this.conectadoSSE.set(true);
          this.intentos = 0;
        });
      });

      const tiposEventos = [
        'atencion_actualizada',
        'alerta_critica',
        'evento_cambiado',
        'recursos_actualizados',
        'config_ui_actualizada',
        'atenciones_reiniciadas',
        'brigadista_enrolado'
      ];

      tiposEventos.forEach(tipo => {
        es.addEventListener(tipo, (ev: MessageEvent) => {
          this.zone.run(() => {
            try {
              const parsed = JSON.parse(ev.data) as EventoRealtimeSSE;
              this.eventos$.next(parsed);
            } catch {}
          });
        });
      });

      es.onerror = () => {
        this.zone.run(() => {
          this.conectadoSSE.set(false);
        });
        this.cerrar();
        this.programarReconexion();
      };
    } catch {
      this.programarReconexion();
    }
  }

  private programarReconexion(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delay = Math.min(15000, 2000 * Math.pow(1.5, this.intentos));
    this.intentos++;
    this.reconnectTimer = setTimeout(() => this.conectar(), delay);
  }

  cerrar(): void {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }

  ngOnDestroy(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.cerrar();
  }
}
