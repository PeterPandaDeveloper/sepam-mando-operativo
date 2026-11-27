import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EmergencyService } from '../../services/emergency.service';
import { UiStateService } from '../../services/ui-state.service';

@Component({
  selector: 'app-login-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn">
      <div class="bg-white border-2 border-[#07483b] rounded-2xl w-full max-w-md overflow-hidden flex flex-col shadow-2xl text-[#0d2822]">
        <div class="p-5 border-b border-[#05372d] bg-[#07483b] text-white flex items-center justify-between">
          <div class="flex items-center gap-3">
            <img src="logo-sepam.png" alt="SEPAM" class="w-10 h-10 object-contain drop-shadow-sm"/>
            <div>
              <h3 class="text-sm font-black tracking-wide">Autenticación Individual SEPAM</h3>
              <p class="text-[11px] text-emerald-100">Verificación criptográfica PBKDF2-SHA256</p>
            </div>
          </div>
          <button (click)="cerrar()" class="text-emerald-100 hover:text-white p-1 text-sm cursor-pointer" aria-label="Cerrar">✕</button>
        </div>

        <form (ngSubmit)="intentarLogin()" class="p-6 space-y-4 text-xs bg-[#f5f4ed]">
          @if (mensajeError()) {
            <div class="p-3 rounded-xl bg-red-50 border border-red-300 text-red-700 text-xs font-semibold flex items-center gap-2">
              <span>{{ mensajeError() }}</span>
            </div>
          }

          <div class="space-y-1">
            <label class="block text-[11px] font-black uppercase text-[#07483b]">
              Usuario o Correo Institucional:
            </label>
            <input
              type="text"
              [(ngModel)]="usuarioInput"
              name="usuarioInput"
              placeholder="Ej: pedro.zavala, admin1, param01..."
              required
              autocomplete="username"
              class="w-full px-3.5 py-2.5 rounded-xl border border-[#d2dfd8] bg-white text-xs font-bold text-[#0d2822] focus:outline-none focus:border-[#07483b]"
            />
          </div>

          <div class="space-y-1">
            <label class="block text-[11px] font-black uppercase text-[#07483b]">
              Contraseña:
            </label>
            <div class="relative">
              <input
                [type]="mostrarClave() ? 'text' : 'password'"
                [(ngModel)]="claveInput"
                name="claveInput"
                placeholder="••••••••••••"
                required
                autocomplete="current-password"
                class="w-full px-3.5 pr-12 py-2.5 rounded-xl border border-[#d2dfd8] bg-white text-xs font-bold text-[#0d2822] focus:outline-none focus:border-[#07483b]"
              />
              <button
                type="button"
                (click)="mostrarClave.set(!mostrarClave())"
                class="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-800 cursor-pointer text-[10px] font-bold"
              >
                {{ mostrarClave() ? 'Ocultar' : 'Ver' }}
              </button>
            </div>
          </div>

          <button
            type="submit"
            [disabled]="cargando()"
            class="w-full py-3 px-4 rounded-xl bg-[#07483b] hover:bg-[#0b5948] text-white font-black text-xs cursor-pointer shadow-md transition-all flex items-center justify-center gap-2 mt-2"
          >
            <span>{{ cargando() ? 'Verificando firma...' : 'Iniciar Sesión Cifrada' }}</span>
          </button>

          <div class="relative flex py-1 items-center">
            <div class="flex-grow border-t border-[#d2dfd8]"></div>
            <span class="flex-shrink mx-3 text-[10px] uppercase font-bold text-[#648279]">O cambiar vista a</span>
            <div class="flex-grow border-t border-[#d2dfd8]"></div>
          </div>

          <button
            type="button"
            (click)="iniciarComoInvitado()"
            class="w-full py-2.5 px-3 rounded-xl border-2 border-dashed border-[#405c54] bg-[#edece4] hover:bg-slate-200 text-[#0d2822] font-bold text-xs flex items-center justify-between cursor-pointer transition-all"
          >
            <span>Modo Invitado / Observador COE (Solo Lectura)</span>
            <span class="text-[10px] text-[#648279] bg-white px-2 py-0.5 rounded border border-[#d2dfd8]">Sin edición</span>
          </button>
        </form>

        <div class="p-3 bg-white border-t border-[#d2dfd8] flex justify-end">
          <button type="button" (click)="cerrar()" class="px-4 py-1.5 rounded-lg bg-[#edece4] hover:bg-slate-200 text-xs font-bold text-[#405c54] cursor-pointer">
            Cancelar
          </button>
        </div>
      </div>
    </div>
  `
})
export class LoginModalComponent {
  emergency = inject(EmergencyService);
  ui = inject(UiStateService);

  usuarioInput = '';
  claveInput = '';
  mostrarClave = signal(false);
  cargando = signal(false);
  mensajeError = signal('');

  cerrar() {
    this.mensajeError.set('');
    this.ui.cerrarModalLogin();
  }

  intentarLogin() {
    this.mensajeError.set('');
    const u = this.usuarioInput.trim();
    const p = this.claveInput.trim();

    if (!u || !p) {
      this.mensajeError.set('Ingresa usuario y contraseña.');
      return;
    }

    this.cargando.set(true);
    this.emergency.autenticarUsuarioBackend(u, p).subscribe({
      next: (res) => {
        this.cargando.set(false);
        if (res.autenticado) {
          if (typeof window !== 'undefined' && res.token) {
            localStorage.setItem('sepam_session_token', res.token);
          }
          this.emergency.setUsuarioSesion(res.usuario);
          if (res.tipo === 'PARAMEDICO') {
            this.emergency.setParamedicoActivo(res.usuario);
          }
          this.cerrar();
        }
      },
      error: () => {
        this.cargando.set(false);
        this.mensajeError.set('Usuario o contraseña inválidos.');
      }
    });
  }

  iniciarComoInvitado() {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('sepam_session_token');
    }
    this.emergency.cerrarSesionAInvitado();
    this.emergency.mostrarNotificacion('Sesión en Modo Observador (Solo Lectura)', 'info');
    this.cerrar();
  }
}
