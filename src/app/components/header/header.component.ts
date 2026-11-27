import { Component, inject, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EmergencyService } from '../../services/emergency.service';
import { CustomizerService } from '../../services/customizer.service';
import { DatabaseService } from '../../services/database.service';
import { AccessAuthService } from '../../services/access-auth.service';
import { UiStateService, VistaOperativa } from '../../services/ui-state.service';
import { RealtimeStreamService } from '../../services/realtime-stream.service';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (db.alertaActiva()) {
      <div class="bg-red-600 text-white px-4 py-2.5 flex items-center justify-between text-xs font-bold animate-pulse shadow-xl border-b-2 border-red-300 select-none z-50">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="bg-white text-red-800 px-2 py-0.5 rounded font-black text-[10px] tracking-wider uppercase">
            EMERGENCIA {{ db.alertaActiva()?.tipo_alerta }}
          </span>
          <span class="bg-black/30 px-2 py-0.5 rounded font-black text-[11px]">
            Prioridad {{ db.alertaActiva()?.triage_color }}
          </span>
          <span class="font-bold underline text-amber-200">{{ db.alertaActiva()?.sector_nombre }}</span>
          <span class="opacity-95">• {{ db.alertaActiva()?.motivo }}</span>
          <span class="opacity-80 font-mono text-[11px]">({{ db.alertaActiva()?.paciente_nombre }})</span>
        </div>
        <button
          (click)="db.cerrarAlertaActiva()"
          class="bg-black/40 hover:bg-black/60 text-white px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-all ml-2 whitespace-nowrap"
        >
          Entendido ✕
        </button>
      </div>
    }

    <header
      class="border-b px-3 sm:px-4 py-2.5 sm:py-3 select-none shadow-md transition-all duration-300 sticky top-0 z-30"
      [style.backgroundColor]="customizer.config().tema.colorHeader"
      [style.borderColor]="customizer.config().tema.colorBorde"
      [style.color]="customizer.config().tema.colorHeaderTexto"
    >
      <div class="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <!-- Identidad y Semáforo SSE Tiempo Real -->
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="relative flex-shrink-0">
            <img
              src="logo-sepam.png"
              alt="SEPAM Ecuador"
              class="w-10 h-10 sm:w-11 sm:h-11 rounded-full border-2 border-[#f59e0b] shadow-md object-contain bg-black"
            />
            <span
              class="absolute bottom-0 right-0 w-3 h-3 border-2 rounded-full"
              [ngClass]="db.conectado() ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'"
              [style.borderColor]="customizer.config().tema.colorHeader"
            ></span>
          </div>

          <div class="min-w-0">
            <h1 class="text-xs sm:text-base font-black tracking-wider truncate">
              <span class="text-[#fbbf24]">{{ (customizer.config().textos.nombreInstitucion || 'SEPAM').split(' ')[0] }}</span>
              {{ (customizer.config().textos.nombreInstitucion || 'SEPAM MANDO OPERATIVO').split(' ').slice(1).join(' ') }}
            </h1>

            <div class="flex items-center gap-1.5 text-[11px] mt-0.5 truncate">
              <span class="opacity-90 font-semibold truncate">{{ emergency.evento().nombre }}</span>
              <span class="opacity-40">•</span>
              @if (stream.conectadoSSE()) {
                <span class="inline-flex items-center gap-1 text-emerald-300 font-bold whitespace-nowrap" title="Conectado vía Server-Sent Events (<20ms)">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <span>Push SSE Vivo</span>
                </span>
              } @else if (db.conectado()) {
                <span class="inline-flex items-center gap-1 text-emerald-300 font-bold whitespace-nowrap">
                  <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <span>Sincronizado</span>
                </span>
              } @else {
                <span class="inline-flex items-center gap-1 text-amber-300 font-bold whitespace-nowrap">
                  <span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                  <span>Cola Offline</span>
                </span>
              }
            </div>
          </div>
        </div>

        <!-- Selector de Módulos Operativos -->
        <div class="hidden md:flex items-center p-1 rounded-xl bg-black/40 border border-white/20 shadow-inner gap-1">
          @if (!auth.esModoApkBrigadista()) {
            <button
              (click)="cambiarVista('dashboard')"
              [class.bg-emerald-500]="vistaActiva === 'dashboard'"
              [class.text-white]="vistaActiva === 'dashboard'"
              [class.font-black]="vistaActiva === 'dashboard'"
              class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white/85 hover:text-white transition-all cursor-pointer whitespace-nowrap"
            >
              <span>Centro de Mando</span>
              @if (emergency.atencionesActivas() > 0) {
                <span class="bg-amber-400 text-black text-[10px] px-1.5 rounded-full font-black">
                  {{ emergency.atencionesActivas() }}
                </span>
              }
            </button>
          }

          <button
            (click)="cambiarVista('movil')"
            [class.bg-emerald-500]="vistaActiva === 'movil'"
            [class.text-white]="vistaActiva === 'movil'"
            [class.font-black]="vistaActiva === 'movil'"
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white/85 hover:text-white transition-all cursor-pointer whitespace-nowrap"
          >
            <span>Brigadista (Campo)</span>
          </button>

          <button
            (click)="cambiarVista('acv')"
            [class.bg-emerald-500]="vistaActiva === 'acv'"
            [class.text-white]="vistaActiva === 'acv'"
            [class.font-black]="vistaActiva === 'acv'"
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white/85 hover:text-white transition-all cursor-pointer whitespace-nowrap"
          >
            <span>Puestos ACV</span>
            @if (emergency.trasladosActivosACV() > 0) {
              <span class="bg-red-500 text-white text-[10px] px-1.5 rounded-full font-bold animate-pulse">
                {{ emergency.trasladosActivosACV() }}
              </span>
            }
          </button>

          <button
            (click)="cambiarVista('ambulancia')"
            [class.bg-emerald-500]="vistaActiva === 'ambulancia'"
            [class.text-white]="vistaActiva === 'ambulancia'"
            [class.font-black]="vistaActiva === 'ambulancia'"
            class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white/85 hover:text-white transition-all cursor-pointer whitespace-nowrap"
          >
            <span>Ambulancias</span>
            @if (emergency.pacientesEnAmbulancia().length > 0) {
              <span class="bg-cyan-400 text-black text-[10px] px-1.5 rounded-full font-black">
                {{ emergency.pacientesEnAmbulancia().length }}
              </span>
            }
          </button>

          @if (!auth.esModoApkBrigadista() && emergency.esSuperUsuario()) {
            <button
              (click)="cambiarVista('admin')"
              [class.bg-emerald-500]="vistaActiva === 'admin'"
              [class.text-white]="vistaActiva === 'admin'"
              [class.font-black]="vistaActiva === 'admin'"
              class="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white/85 hover:text-white transition-all cursor-pointer whitespace-nowrap"
            >
              <span>Personal y Eventos</span>
            </button>
          }
        </div>

        <!-- Botones de Acción Directa -->
        <div class="flex items-center gap-1.5 sm:gap-2 text-xs flex-shrink-0">
          @if (!auth.esModoApkBrigadista()) {
            <button
              (click)="ui.abrirModalRed()"
              class="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#05372d] hover:bg-[#0b5948] text-white text-[11px] sm:text-xs font-bold border border-emerald-400/50 cursor-pointer shadow-xs transition-all"
              title="Mostrar Código QR para conectar celulares de brigadistas"
            >
              <span>QR Móvil</span>
            </button>

            <button
              (click)="ui.abrirModalLogin()"
              class="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold border border-white/20 cursor-pointer transition-all"
              title="Iniciar sesión individual cifrada (SuperUsuario o Paramédico)"
            >
              <span>{{ emergency.esSuperUsuario() ? 'Rol: Admin' : 'Cuenta' }}</span>
            </button>

            @if (emergency.esSuperUsuario()) {
              <button
                (click)="customizer.toggleSidebar()"
                class="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f59e0b] hover:bg-amber-400 text-black text-xs font-black cursor-pointer shadow-sm transition-all"
                title="Cambiar colores y apariencia de la pantalla"
              >
                <span>Temas</span>
              </button>
            }

            @if (auth.accesoAutorizado()) {
              <div
                class="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-black/35 border border-amber-400/40 text-white text-[11px] font-mono"
                title="Tiempo restante de sesión activa"
              >
                <span class="text-amber-300 font-bold hidden sm:inline">{{ auth.tiempoRestanteFormateado() }}</span>
                <button
                  (click)="auth.cerrarSesionAcceso()"
                  class="text-red-300 hover:text-red-100 cursor-pointer font-sans font-bold text-[11px]"
                  title="Bloquear pantalla"
                >
                  Salir
                </button>
              </div>
            }
          } @else {
            <button
              (click)="auth.salirModoBrigadistaAPmu()"
              class="px-2.5 py-1.5 rounded-lg bg-black/35 hover:bg-black/50 border border-white/25 text-[11px] font-bold text-amber-200 cursor-pointer"
              title="Ir al acceso del Puesto de Mando Central"
            >
              Mando PMU
            </button>
          }
        </div>
      </div>
    </header>
  `
})
export class HeaderComponent {
  emergency = inject(EmergencyService);
  customizer = inject(CustomizerService);
  db = inject(DatabaseService);
  auth = inject(AccessAuthService);
  ui = inject(UiStateService);
  stream = inject(RealtimeStreamService);

  @Input() vistaActiva: VistaOperativa = 'dashboard';

  cambiarVista(vista: VistaOperativa) {
    this.ui.navegarAVista(vista, this.auth.esModoApkBrigadista());
  }
}
