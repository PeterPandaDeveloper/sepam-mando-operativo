import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AccessAuthService } from '../../services/access-auth.service';

@Component({
  selector: 'app-access-guard-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <!-- Overlay Institucional Estilo Clínico Beige & Verde Bosque SEPAM -->
    <div class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-sm animate-fade-in select-none overflow-y-auto">
      <div class="w-full max-w-lg bg-[#f5f4ed] border-2 border-[#07483b] rounded-2xl shadow-2xl overflow-hidden flex flex-col text-[#0d2822] my-auto">

        <!-- Cabecera Institucional Verde Bosque (#07483b) -->
        <div class="bg-[#07483b] p-4 px-6 border-b border-[#05372d] flex items-center justify-between text-white">
          <div class="flex items-center gap-3">
            <img src="logo-sepam.png" alt="SEPAM" class="w-9 h-9 rounded-full bg-black border border-amber-400 object-contain shadow-xs"/>
            <div>
              <h3 class="text-sm font-black tracking-wider uppercase text-white">Control de Seguridad PMU</h3>
              <p class="text-[11px] text-emerald-200">SEPAM Mando Operativo • Acceso Corporativo</p>
            </div>
          </div>
          <span class="text-[10px] font-mono px-2.5 py-0.5 rounded bg-black/25 text-amber-300 font-bold border border-white/20">
            PROTECCIÓN 2H
          </span>
        </div>

        <div class="p-6 md:p-8 flex flex-col items-center text-center">
          <!-- Escudo Institucional SEPAM -->
          <div class="w-16 h-16 rounded-2xl bg-white border-2 border-[#07483b] flex items-center justify-center shadow-md mb-4">
            <svg class="w-8 h-8 text-[#07483b]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/>
            </svg>
          </div>

          <h2 class="text-xl md:text-2xl font-black text-[#07483b] mb-1">
            Centro de Mando Operativo
          </h2>
          <p class="text-xs text-[#405c54] font-medium mb-5 max-w-sm">
            Ingresa tu clave temporal generada en Telegram (o Clave Maestra) para desbloquear el Dashboard y generar el QR de tus brigadistas.
          </p>

          @if (auth.errorMensaje()) {
            <div class="w-full mb-4 p-3 rounded-xl bg-red-50 border border-red-300 text-red-800 text-xs font-bold flex items-center gap-2 animate-shake">
              <svg class="w-4 h-4 text-red-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
              </svg>
              <span class="text-left flex-1">{{ auth.errorMensaje() }}</span>
            </div>
          }

          <!-- Tarjeta Principal de Desbloqueo -->
          <div class="w-full bg-white p-5 rounded-xl border border-[#d2dfd8] shadow-xs space-y-4">
            <div>
              <label class="block text-left text-[11px] font-black uppercase text-[#07483b] mb-1.5 tracking-wider">
                Clave de Acceso Telegram (2h) o Clave Maestra
              </label>

              <div class="flex items-center gap-2">
                <input
                  type="text"
                  [(ngModel)]="claveIngresada"
                  (keyup.enter)="desbloquear()"
                  placeholder="SEPAM-8X$9!%"
                  autocomplete="off"
                  spellcheck="false"
                  class="flex-1 px-4 py-3 bg-[#f5f4ed] border-2 border-[#d2dfd8] focus:border-[#07483b] rounded-xl font-mono text-base md:text-lg font-black text-center tracking-widest text-[#07483b] placeholder:text-[#648279]/60 outline-none transition-all uppercase"
                />

                <button
                  (click)="pegarDelPortapapeles()"
                  type="button"
                  class="px-3.5 py-3 bg-[#edece4] hover:bg-[#e2e1d7] border border-[#d2dfd8] text-[#07483b] rounded-xl text-xs font-bold cursor-pointer transition-all active:scale-95 flex items-center gap-1.5"
                  title="Pegar clave desde el portapapeles"
                >
                  <span>Pegar</span>
                </button>
              </div>
            </div>

            <button
              (click)="desbloquear()"
              [disabled]="auth.cargando() || !claveIngresada.trim()"
              class="w-full py-3.5 px-6 rounded-xl font-black text-xs tracking-wider uppercase transition-all shadow-md cursor-pointer flex items-center justify-center gap-2 text-white"
              [ngClass]="{
                'bg-[#07483b] hover:bg-[#0b5948]': !auth.cargando() && claveIngresada.trim(),
                'bg-slate-300 text-slate-500 cursor-not-allowed': auth.cargando() || !claveIngresada.trim()
              }"
            >
              @if (auth.cargando()) {
                <span class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                <span>Validando con el Servidor...</span>
              } @else {
                <span>Desbloquear Centro de Mando</span>
              }
            </button>
          </div>

          <!-- Canales Oficiales de Autorización -->
          <div class="w-full mt-4 pt-4 border-t border-[#d2dfd8] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <a
              href="https://t.me/SEPAMando_Bot"
              target="_blank"
              rel="noopener"
              class="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#07483b]/10 hover:bg-[#07483b]/20 border border-[#07483b]/30 text-[#07483b] text-xs font-bold transition-all shadow-xs"
            >
              <span>Solicitar Clave en Telegram</span>
            </a>

            <button
              type="button"
              (click)="mostrarInputPin = !mostrarInputPin"
              class="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#edece4] hover:bg-[#e2e1d7] border border-[#d2dfd8] text-[#405c54] text-xs font-bold cursor-pointer transition-all shadow-xs"
            >
              <span>Dirección (PIN Contingencia)</span>
            </button>
          </div>

          @if (mostrarInputPin) {
            <div class="w-full mt-3 bg-white p-3 rounded-xl border border-[#07483b] flex items-center gap-2 animate-fade-in">
              <input
                type="password"
                [(ngModel)]="pinDirector"
                (keyup.enter)="validarPin()"
                placeholder="PIN de Dirección Médica / Operaciones"
                class="flex-1 px-3 py-2 rounded-lg bg-[#f5f4ed] border border-[#d2dfd8] text-xs font-mono font-bold text-[#07483b] focus:outline-none"
              />
              <button
                type="button"
                (click)="validarPin()"
                class="px-3.5 py-2 rounded-lg bg-[#07483b] text-white text-xs font-black cursor-pointer"
              >
                Validar PIN
              </button>
            </div>
          }

          <div class="mt-4 text-[11px] text-[#648279]">
            ¿Brigadista sin cámara QR?
            <button
              type="button"
              (click)="auth.entrarModoBrigadistaCampo()"
              class="underline font-bold text-[#07483b] hover:text-[#0b5948] cursor-pointer ml-1"
            >
              Abrir Terminal de Campo
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    @keyframes fadeIn {
      from { opacity: 0; transform: scale(0.97); }
      to { opacity: 1; transform: scale(1); }
    }
    @keyframes shake {
      0%, 100% { transform: translateX(0); }
      20%, 60% { transform: translateX(-6px); }
      40%, 80% { transform: translateX(6px); }
    }
    .animate-fade-in { animation: fadeIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
    .animate-shake { animation: shake 0.35s ease-in-out; }
  `]
})
export class AccessGuardModalComponent implements OnInit {
  auth = inject(AccessAuthService);
  claveIngresada = '';
  mostrarInputPin = false;
  pinDirector = '';

  ngOnInit() {
    if (this.auth.claveActiva()) {
      this.claveIngresada = this.auth.claveActiva()!;
    }
  }

  desbloquear() {
    if (!this.claveIngresada.trim()) return;
    this.auth.verificarClave(this.claveIngresada.trim());
  }

  pegarDelPortapapeles() {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(text => {
        if (text) {
          this.claveIngresada = text.trim().toUpperCase();
        }
      }).catch(() => {});
    }
  }

  validarPin() {
    if (!this.pinDirector.trim()) return;
    this.auth.verificarPinDirector(this.pinDirector.trim());
    this.pinDirector = '';
  }
}
