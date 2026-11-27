import { Injectable, signal, inject } from '@angular/core';
import { Router } from '@angular/router';

export type VistaOperativa = 'dashboard' | 'movil' | 'acv' | 'ambulancia' | 'admin';

/**
 * Servicio reactivo de estado de interfaz y navegación (Alta Cohesión / Cero acoplamiento al DOM global).
 * Reemplaza por completo el antipatrón de window.dispatchEvent(new CustomEvent(...)).
 */
@Injectable({
  providedIn: 'root'
})
export class UiStateService {
  private router = inject(Router);

  vistaActiva = signal<VistaOperativa>('dashboard');
  modalReporteAbierto = signal(false);
  modalLoginAbierto = signal(false);
  modalRedAbierto = signal(false);

  // Bloqueo de seguridad operativo: impide mover o borrar widgets accidentalmente durante una emergencia real
  modoEdicionLego = signal(false);

  navegarAVista(vista: VistaOperativa, restringirModoBrigadista: boolean = false) {
    let destino = vista;
    if (restringirModoBrigadista && (vista === 'dashboard' || vista === 'admin')) {
      destino = 'movil';
    }
    this.vistaActiva.set(destino);
    this.router.navigate(['/' + destino], { queryParamsHandling: 'preserve' });
  }

  abrirModalReporte() {
    this.modalReporteAbierto.set(true);
  }

  cerrarModalReporte() {
    this.modalReporteAbierto.set(false);
  }

  abrirModalLogin() {
    this.modalLoginAbierto.set(true);
  }

  cerrarModalLogin() {
    this.modalLoginAbierto.set(false);
  }

  abrirModalRed() {
    this.modalRedAbierto.set(true);
  }

  cerrarModalRed() {
    this.modalRedAbierto.set(false);
  }

  toggleModoEdicionLego() {
    this.modoEdicionLego.update(v => !v);
  }
}
