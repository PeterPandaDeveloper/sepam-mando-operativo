import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NetworkService } from '../../services/network.service';
import { EmergencyService } from '../../services/emergency.service';
import { DatabaseService } from '../../services/database.service';
import { UiStateService } from '../../services/ui-state.service';

@Component({
  selector: 'app-network-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
      <div class="bg-white border-2 border-[#07483b] rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden font-sans">

        <!-- ENCABEZADO PLUG & PLAY -->
        <div class="bg-[#07483b] px-6 py-4 border-b border-[#d2dfd8] flex items-center justify-between text-white">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-amber-300 shadow-inner">
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
              </svg>
            </div>
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <h2 class="text-base sm:text-lg font-black tracking-wide uppercase text-white">
                  Enrolamiento Plug &amp; Play de Brigadistas (QR + Ionic APK)
                </h2>
                <span class="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950">
                  {{ db.brigadistasEnLinea().length }} EN LÍNEA AHORA
                </span>
              </div>
              <p class="text-xs text-emerald-100">
                Tus brigadistas escanean este QR desde su celular o APK Ionic, se registran en 10 segundos y transmiten al Dashboard
              </p>
            </div>
          </div>

          <button
            (click)="cerrar()"
            class="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            ✕
          </button>
        </div>

        <!-- CUERPO DEL MODAL -->
        <div class="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-[#f5f4ed]">

          <!-- TARJETAS SUPERIORES: TOKEN QR + APK ANDROID + RED -->
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <!-- Pase de Turno Activo -->
            <div class="p-3.5 rounded-xl bg-white border-2 border-[#07483b] flex items-center justify-between shadow-xs">
              <div>
                <span class="text-[10px] uppercase font-mono text-[#648279] block font-bold">Pase QR de Turno (Redis)</span>
                <span class="text-sm font-mono font-black text-[#07483b]">
                  {{ network.paseQrOnboarding()?.token || 'GENERANDO...' }}
                </span>
              </div>
              <button
                (click)="network.generarPaseQrOnboarding(12)"
                class="px-2.5 py-1.5 rounded-lg bg-[#edece4] hover:bg-[#d2dfd8] text-[#07483b] text-[11px] font-black cursor-pointer"
                title="Generar nuevo código QR de enrolamiento válido por 12 horas"
              >
                {{ network.generandoPase() ? '...' : 'Renovar QR' }}
              </button>
            </div>

            <!-- Descarga Directa APK Nativa Ionic Android -->
            <div class="p-3.5 rounded-xl bg-emerald-50 border-2 border-emerald-600 flex items-center justify-between gap-2 shadow-xs">
              <div>
                <span class="text-[10px] uppercase font-mono text-emerald-800 block font-black">App Nativa Ionic + Angular</span>
                <span class="text-xs font-black text-[#07483b]">
                  SEPAM-Brigadistas.apk {{ db.apkInfo().tamano_mb ? '(' + db.apkInfo().tamano_mb + ' MB)' : '' }}
                </span>
              </div>
              <button
                (click)="db.descargarApkAndroid()"
                class="px-3 py-1.5 rounded-lg bg-[#07483b] hover:bg-[#0b5948] text-white text-xs font-black cursor-pointer shadow-xs whitespace-nowrap"
              >
                Bajar APK
              </button>
            </div>

            <!-- Estado Red / Hotspot -->
            <div class="p-3.5 rounded-xl bg-white border border-[#d2dfd8] flex items-center justify-between shadow-xs">
              <div>
                <span class="text-[10px] uppercase font-mono text-[#648279] block font-bold">Servidor Detectado</span>
                <span class="text-xs font-mono font-black text-[#0d2822]">
                  {{ network.diagnostico()?.ip_recomendada || 'Nube HTTPS' }}
                </span>
              </div>
              <button
                (click)="network.actualizarDiagnosticoRed()"
                class="px-3 py-1.5 rounded-lg bg-[#edece4] hover:bg-[#d2dfd8] text-[#07483b] text-xs font-bold cursor-pointer"
              >
                {{ network.cargando() ? '...' : 'Detectar' }}
              </button>
            </div>
          </div>

          <!-- SELECTOR DE MODO: NUBE 4G/5G VS HOTSPOT LOCAL -->
          <div class="flex items-center justify-center gap-2 bg-[#edece4] p-1.5 rounded-xl border border-[#d2dfd8]">
            <button
              (click)="network.modoQrSeleccionado.set('nube')"
              [class.bg-[#07483b]]="network.modoQrSeleccionado() === 'nube'"
              [class.text-white]="network.modoQrSeleccionado() === 'nube'"
              class="flex-1 py-2 px-3 rounded-lg text-xs font-black cursor-pointer transition-all flex items-center justify-center gap-1.5"
            >
              <span>1. QR Nube 4G / 5G / Wi-Fi Empresarial (Plug &amp; Play Inmediato)</span>
            </button>
            <button
              (click)="network.modoQrSeleccionado.set('local')"
              [class.bg-[#07483b]]="network.modoQrSeleccionado() === 'local'"
              [class.text-white]="network.modoQrSeleccionado() === 'local'"
              class="flex-1 py-2 px-3 rounded-lg text-xs font-black cursor-pointer transition-all flex items-center justify-center gap-1.5"
            >
              <span>2. QR Hotspot Local Laptop (Sin Internet • {{ network.diagnostico()?.ip_recomendada || '192.168.137.1' }})</span>
            </button>
          </div>

          <!-- SECCIÓN CENTRAL DE CÓDIGO QR Y FLUJO EN 3 PASOS -->
          <div class="bg-white border border-[#d2dfd8] rounded-2xl p-6 flex flex-col md:flex-row items-center justify-center gap-8 shadow-sm">
            <div class="flex flex-col items-center">
              <div class="p-3 bg-white rounded-2xl shadow-md border-4 border-[#07483b] transition-transform hover:scale-105">
                <img
                  [src]="network.qrOficial()"
                  alt="Código QR de Enrolamiento SEPAM"
                  class="w-56 h-56 sm:w-60 sm:h-60 object-contain"
                />
              </div>
              <span class="mt-2.5 text-[11px] font-mono text-[#07483b] uppercase tracking-wider font-black">
                Escanear para Registrarse en {{ emergency.evento().nombre }}
              </span>
            </div>

            <div class="flex-1 max-w-md space-y-4 text-center md:text-left">
              <div>
                <span class="text-xs uppercase font-mono text-[#07483b] block font-black">
                  Enlace Directo de Enrolamiento (WhatsApp / APK):
                </span>
                <div class="mt-1 flex items-center gap-2 p-2.5 rounded-xl bg-[#edece4] border border-[#d2dfd8]">
                  <input
                    type="text"
                    readonly
                    [value]="network.urlOficial()"
                    class="bg-transparent text-[#07483b] font-mono text-xs font-black w-full focus:outline-none"
                  />
                  <button
                    (click)="copiarUrl()"
                    class="px-3 py-1.5 rounded-lg bg-[#07483b] hover:bg-[#0d2822] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    Copiar
                  </button>
                </div>

                @if (network.copiadoMensaje()) {
                  <p class="text-xs text-emerald-700 font-bold mt-1">
                    ✓ {{ network.copiadoMensaje() }}
                  </p>
                }
              </div>

              <div class="p-4 rounded-xl bg-[#f5f4ed] border border-[#d2dfd8] text-xs text-[#0d2822] space-y-2 text-left">
                <div class="font-black text-[#07483b] uppercase text-[11px]">
                  Flujo Plug &amp; Play Corporativo en 3 pasos:
                </div>
                <ol class="list-decimal list-inside space-y-1.5 text-[#405c54] text-xs font-medium leading-relaxed">
                  <li>El <strong>Administrador</strong> desbloquea este Dashboard con su clave de <strong>Telegram</strong>.</li>
                  <li>Los <strong>Brigadistas</strong> escanean este QR (o instalan <strong>SEPAM-Brigadistas.apk</strong> e ingresan el pase <strong>{{ network.paseQrOnboarding()?.token || 'OP-ACTIVO' }}</strong>).</li>
                  <li>Escriben su nombre, rol y sector en el móvil y quedan <strong>enlazados en vivo en Redis y auditados</strong> automáticamente.</li>
                </ol>
              </div>
            </div>
          </div>

          <!-- PRESENCIA EN VIVO REDIS: BRIGADISTAS CONECTADOS -->
          @if (db.brigadistasEnLinea().length > 0) {
            <div class="bg-white border border-[#d2dfd8] rounded-xl p-4 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-xs font-black uppercase text-[#07483b]">
                  Brigadistas Transmitiendo Ahora Mismo ({{ db.brigadistasEnLinea().length }})
                </span>
                <span class="text-[10px] font-mono text-emerald-700 font-bold">Redis Presence TTL 90s</span>
              </div>
              <div class="flex flex-wrap gap-2">
                @for (b of db.brigadistasEnLinea(); track b.brigadista_id) {
                  <div class="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs flex items-center gap-2">
                    <span class="w-2 h-2 rounded-full bg-emerald-600 animate-pulse"></span>
                    <span class="font-bold text-[#0d2822]">{{ b.nombre }}</span>
                    <span class="text-[10px] font-mono text-emerald-800 bg-white px-1.5 py-0.5 rounded border border-emerald-200">{{ b.sector_nombre }}</span>
                  </div>
                }
              </div>
            </div>
          }
        </div>

        <!-- PIE -->
        <div class="bg-white px-6 py-3 border-t border-[#d2dfd8] flex items-center justify-between">
          <span class="text-xs text-[#648279] font-mono">
            Operativo activo: <strong>{{ emergency.evento().nombre }}</strong>
          </span>
          <button
            (click)="cerrar()"
            class="px-5 py-2 rounded-xl bg-[#07483b] hover:bg-[#0d2822] text-white font-black text-xs cursor-pointer"
          >
            Cerrar Ventana
          </button>
        </div>
      </div>
    </div>
  `
})
export class NetworkModalComponent implements OnInit {
  network = inject(NetworkService);
  emergency = inject(EmergencyService);
  db = inject(DatabaseService);
  private ui = inject(UiStateService);

  ngOnInit() {
    this.network.actualizarDiagnosticoRed();
    this.db.cargarPresenciaActiva();
    this.db.verificarInfoApk();
    if (!this.network.paseQrOnboarding() && this.emergency.esSuperUsuario()) {
      this.network.generarPaseQrOnboarding(12);
    }
  }

  copiarUrl() {
    this.network.copiarTexto(this.network.urlOficial(), 'Enlace de enrolamiento copiado');
  }

  cerrar() {
    this.ui.cerrarModalRed();
  }
}
