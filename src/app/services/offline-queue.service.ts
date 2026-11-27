import { Injectable, signal } from '@angular/core';
import { Observable } from 'rxjs';

const STORAGE_KEY = 'sepam_offline_queue';

/**
 * Servicio cohesivo dedicado exclusivamente a la resiliencia Offline-First:
 * encolamiento transaccional en localStorage, deduplicación por ID y reenvío automático.
 */
@Injectable({
  providedIn: 'root'
})
export class OfflineQueueService {
  pendientes = signal<number>(0);

  constructor() {
    this.refrescarConteo();
  }

  obtenerCola(): any[] {
    if (typeof window === 'undefined') return [];
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  }

  obtenerIdsPendientes(): Set<string> {
    return new Set(this.obtenerCola().map(item => item.id));
  }

  encolar(payload: any): void {
    if (typeof window === 'undefined') return;
    try {
      const cola = this.obtenerCola();
      const idx = cola.findIndex(item => item.id === payload.id);
      if (idx >= 0) {
        cola[idx] = payload;
      } else {
        cola.push(payload);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cola));
      this.pendientes.set(cola.length);
    } catch {}
  }

  sincronizar(enviarFn: (payload: any) => Observable<any>): void {
    if (typeof window === 'undefined') return;
    const cola = this.obtenerCola();
    if (cola.length === 0) {
      this.pendientes.set(0);
      return;
    }

    const lote = [...cola];
    localStorage.removeItem(STORAGE_KEY);
    this.pendientes.set(0);

    lote.forEach(item => {
      enviarFn(item).subscribe({
        error: () => this.encolar(item)
      });
    });
  }

  limpiar(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(STORAGE_KEY);
    this.pendientes.set(0);
  }

  private refrescarConteo(): void {
    this.pendientes.set(this.obtenerCola().length);
  }
}
