import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { OfflineQueueService } from './offline-queue.service';

describe('OfflineQueueService (Resiliencia Offline-First)', () => {
  let service: OfflineQueueService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(OfflineQueueService);
  });

  it('encola fichas offline y deduplica actualizaciones sobre el mismo ID', () => {
    service.encolar({ id: 'AT-01', triage_color: 'VERDE' });
    service.encolar({ id: 'AT-02', triage_color: 'AMARILLO' });
    service.encolar({ id: 'AT-01', triage_color: 'ROJO' }); // Actualización de la misma ficha

    expect(service.pendientes()).toBe(2);
    const cola = service.obtenerCola();
    expect(cola.find(x => x.id === 'AT-01')?.triage_color).toBe('ROJO');
  });

  it('vacía la cola cuando el envío al servidor tiene éxito', () => {
    service.encolar({ id: 'AT-10', codigo: 'AT-10' });
    const enviados: string[] = [];

    service.sincronizar(item => {
      enviados.push(item.id);
      return of({ ok: true });
    });

    expect(enviados).toEqual(['AT-10']);
    expect(service.pendientes()).toBe(0);
    expect(service.obtenerCola().length).toBe(0);
  });

  it('re-encola automáticamente si la red vuelve a fallar durante la sincronización', () => {
    service.encolar({ id: 'AT-99', codigo: 'AT-99' });

    service.sincronizar(() => throwError(() => new Error('Network Down')));

    expect(service.pendientes()).toBe(1);
    expect(service.obtenerIdsPendientes().has('AT-99')).toBe(true);
  });
});
