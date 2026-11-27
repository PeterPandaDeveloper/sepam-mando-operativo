import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { UiStateService } from './ui-state.service';
import { CustomizerService } from './customizer.service';
import { routes } from '../app.routes';

describe('UiStateService & CustomizerService (Desacoplamiento y Seguridad UI)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient()]
    });
  });

  it('inicia con Modo Edición LEGO bloqueado por seguridad operativa y permite alternarlo', () => {
    const ui = TestBed.inject(UiStateService);
    expect(ui.modoEdicionLego()).toBe(false);
    ui.toggleModoEdicionLego();
    expect(ui.modoEdicionLego()).toBe(true);
  });

  it('restringe rutas administrativas a /movil cuando está en modo Brigadista de Campo', () => {
    const ui = TestBed.inject(UiStateService);
    ui.navegarAVista('admin', true);
    expect(ui.vistaActiva()).toBe('movil');
  });

  it('sanitiza configuraciones corruptas heredadas en localStorage sin lanzar excepciones', () => {
    localStorage.setItem(
      'sepam_app_custom_config',
      JSON.stringify({ tema: 'tactico_oscuro', recuadrosPersonalizados: [{ id: 'old' }] })
    );
    const customizer = TestBed.inject(CustomizerService);
    expect(typeof customizer.config().tema).toBe('object');
    expect(customizer.config().tema.colorHeader).toBeTruthy();
    expect(customizer.config().textos.nombreInstitucion).toContain('SEPAM');
    expect(customizer.config().kpis.length).toBeGreaterThan(0);
  });
});
