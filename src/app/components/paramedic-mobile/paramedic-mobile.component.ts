import { Component, inject, signal, computed, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonBadge } from '@ionic/angular';
import { EmergencyService } from '../../services/emergency.service';
import { DatabaseService } from '../../services/database.service';
import { AccessAuthService } from '../../services/access-auth.service';
import { UiStateService } from '../../services/ui-state.service';
import { isNativeCapacitorApp } from '../../services/api-config.util';
import {
  MotivoAtencion,
  MedioTraslado,
  TriageColor,
  Atencion
} from '../../models/emergency.model';
import { validarCedulaEcuatoriana, evaluarAlgoritmoSTART } from '../../utils/clinical.util';

@Component({
  selector: 'app-paramedic-mobile',
  standalone: true,
  imports: [CommonModule, FormsModule, IonBadge],
  template: `
    <div class="w-full max-w-xl mx-auto py-2 px-2 sm:px-4">

      <!-- BANNER EXCLUSIVO DE ESCRITORIO: SIMULADOR WEB + DESCARGA DE APK IONIC ANDROID -->
      @if (!esAppNativa() && !auth.esModoApkBrigadista()) {
        <div class="mb-3 p-3 rounded-xl bg-white border-2 border-[#07483b] shadow-xs flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-2">
            <ion-badge color="success" class="font-mono text-[10px] px-2 py-0.5 rounded">IONIC 9 + CAPACITOR</ion-badge>
            <span class="font-bold text-[#0d2822]">Simulador Web • App Móvil de Brigadista</span>
          </div>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              (click)="ui.abrirModalRed()"
              class="px-2.5 py-1.5 rounded-lg bg-[#edece4] hover:bg-[#d2dfd8] text-[#07483b] font-black text-[11px] cursor-pointer"
            >
              Mostrar QR Enrolamiento
            </button>
            <button
              type="button"
              (click)="db.descargarApkAndroid()"
              class="px-3 py-1.5 rounded-lg bg-[#07483b] hover:bg-[#0b5948] text-white font-black text-[11px] cursor-pointer shadow-xs"
            >
              Descargar APK Android
            </button>
          </div>
        </div>
      }

      <!-- Contenedor Táctico Ionic + Angular para APK / Móvil -->
      <div class="w-full bg-[#f5f4ed] border-2 border-[#07483b] rounded-2xl shadow-xl overflow-hidden relative text-[#0d2822] flex flex-col min-h-[760px]">

        <!-- Barra Superior de Estado, Enrolamiento QR y Cola Offline -->
        <div class="px-4 py-2.5 flex items-center justify-between text-xs text-[#405c54] border-b border-[#d2dfd8] bg-[#edece4]">
          <div class="flex items-center gap-2 font-mono font-bold text-[#07483b]">
            <span class="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-pulse"></span>
            <span>{{ esAppNativa() ? 'SEPAM IONIC APK' : 'TERMINAL BRIGADISTA' }}</span>
          </div>
          <div class="flex items-center gap-1.5">
            @if (emergency.pendientesOffline() > 0) {
              <button
                type="button"
                (click)="emergency.sincronizarColaOffline()"
                class="text-[10px] bg-amber-500 hover:bg-amber-600 text-slate-950 px-2.5 py-1 rounded-full font-mono font-black shadow-xs cursor-pointer transition-all flex items-center gap-1 animate-pulse"
              >
                <span>{{ emergency.pendientesOffline() }} pendientes</span>
              </button>
            } @else {
              <span class="text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full font-mono font-bold">
                LIVE REDIS
              </span>
            }

            <button
              type="button"
              (click)="modoAutoRegistroQr.set(!modoAutoRegistroQr())"
              class="p-1 px-2 rounded-lg bg-[#07483b] text-amber-300 text-[10px] font-mono font-black cursor-pointer"
              title="Registrarse o cambiar de brigadista con Pase QR"
            >
              Enrolar QR
            </button>

            <button
              type="button"
              (click)="abrirConfiguracionIp()"
              class="p-1 px-2 rounded-lg bg-white/80 hover:bg-white text-[#07483b] border border-[#d2dfd8] text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer transition-all"
              title="Configurar IP manual del Hotspot"
            >
              <span>IP</span>
            </button>
          </div>
        </div>

        <!-- Encabezado del Brigadista Activo -->
        <div class="p-4 bg-[#07483b] text-white flex items-center justify-between shadow-sm">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-full bg-white/20 border border-white/40 flex items-center justify-center text-white font-black text-base">
              {{ emergency.paramedicoActivo().nombre.charAt(0) }}
            </div>
            <div>
              <h2 class="text-xs font-black uppercase tracking-wider text-amber-300">{{ emergency.evento().nombre }}</h2>
              <span class="text-sm font-bold text-white block">{{ emergency.paramedicoActivo().nombre }}</span>
            </div>
          </div>

          <div class="flex items-center gap-1.5 bg-[#05372d] px-3 py-1 rounded-full border border-emerald-400/30">
            <span class="w-2 h-2 rounded-full bg-emerald-300 animate-pulse"></span>
            <span class="text-xs font-mono text-emerald-100 font-bold uppercase">
              {{ emergency.paramedicoActivo().estado }}
            </span>
          </div>
        </div>

        <!-- CUERPO OPERATIVO -->
        <div class="flex-1 overflow-y-auto p-4 space-y-4 bg-[#f5f4ed]">

          <!-- TARJETA PLUG & PLAY DE AUTO-REGISTRO / CHECK-IN VÍA QR (SE ABRE AUTOMÁTICAMENTE AL ESCANEAR QR) -->
          @if (modoAutoRegistroQr()) {
            <div class="bg-white border-2 border-[#07483b] rounded-2xl p-4 shadow-md space-y-3 animate-fadeIn">
              <div class="flex items-center justify-between border-b border-[#edece4] pb-2">
                <div>
                  <span class="text-[10px] font-mono uppercase font-black text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                    Plug &amp; Play • Enrolamiento de Turno
                  </span>
                  <h3 class="text-sm font-black text-[#07483b] mt-1">Registro Rápido de Brigadista</h3>
                </div>
                <button
                  type="button"
                  (click)="modoAutoRegistroQr.set(false)"
                  class="text-xs text-[#648279] hover:text-[#0d2822] font-bold cursor-pointer"
                >
                  Cerrar ✕
                </button>
              </div>

              @if (errorEnrolamiento()) {
                <div class="p-2.5 rounded-lg bg-red-50 border border-red-300 text-red-700 text-xs font-bold">
                  {{ errorEnrolamiento() }}
                </div>
              }

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div class="sm:col-span-2">
                  <label class="block text-[10px] font-black uppercase text-[#405c54] mb-1">Nombre y Apellido Completo *</label>
                  <input
                    type="text"
                    [(ngModel)]="regNombre"
                    placeholder="Ej: Lcda. Sofía Paredes"
                    class="w-full p-2.5 rounded-xl border border-[#d2dfd8] bg-[#f5f4ed] font-bold text-[#0d2822] focus:outline-none focus:border-[#07483b]"
                  />
                </div>

                <div>
                  <label class="block text-[10px] font-black uppercase text-[#405c54] mb-1">Cédula / ID</label>
                  <input
                    type="text"
                    maxlength="10"
                    [(ngModel)]="regCedula"
                    placeholder="1710034065"
                    class="w-full p-2.5 rounded-xl border border-[#d2dfd8] bg-[#f5f4ed] font-mono font-bold text-[#0d2822]"
                  />
                </div>

                <div>
                  <label class="block text-[10px] font-black uppercase text-[#405c54] mb-1">Teléfono Celular</label>
                  <input
                    type="tel"
                    [(ngModel)]="regTelefono"
                    placeholder="0991234567"
                    class="w-full p-2.5 rounded-xl border border-[#d2dfd8] bg-[#f5f4ed] font-mono font-bold text-[#0d2822]"
                  />
                </div>

                <div>
                  <label class="block text-[10px] font-black uppercase text-[#405c54] mb-1">Rol en este Operativo</label>
                  <select
                    [(ngModel)]="regRol"
                    class="w-full p-2.5 rounded-xl border border-[#d2dfd8] bg-[#f5f4ed] font-bold text-[#07483b]"
                  >
                    <option value="PARAMEDICO_CAMPO">Brigadista de Campo</option>
                    <option value="PARAMEDICO_ACV">Médico / Triage ACV</option>
                    <option value="PARAMEDICO_AMBULANCIA">Paramédico Ambulancia</option>
                  </select>
                </div>

                <div>
                  <label class="block text-[10px] font-black uppercase text-[#405c54] mb-1">Zona Asignada</label>
                  <select
                    [(ngModel)]="regSectorId"
                    class="w-full p-2.5 rounded-xl border border-[#d2dfd8] bg-[#f5f4ed] font-bold text-[#07483b]"
                  >
                    @for (sec of emergency.sectores(); track sec.id) {
                      <option [value]="sec.id">{{ sec.codigo }} - {{ sec.nombre }}</option>
                    }
                  </select>
                </div>

                <div class="sm:col-span-2">
                  <label class="block text-[10px] font-black uppercase text-[#405c54] mb-1">Código de Pase QR (Opcional si escaneaste QR)</label>
                  <input
                    type="text"
                    [(ngModel)]="regTokenQr"
                    placeholder="OP-XXXXXX"
                    class="w-full p-2 rounded-xl border border-[#d2dfd8] bg-white font-mono text-xs font-black uppercase text-[#07483b]"
                  />
                </div>
              </div>

              <button
                type="button"
                (click)="completarAutoRegistroQr()"
                [disabled]="registrandoQr()"
                class="w-full py-3 rounded-xl bg-[#07483b] hover:bg-[#0b5948] text-white font-black text-xs uppercase tracking-wider cursor-pointer shadow-md transition-all"
              >
                {{ registrandoQr() ? 'Enlazando con el Mando...' : 'Confirmar Mi Registro e Iniciar Turno' }}
              </button>
            </div>
          }
          
          <!-- Selector de Brigadista y Cambio Rápido de Ubicación -->
          <div class="bg-white border border-[#d2dfd8] rounded-xl p-3.5 shadow-xs space-y-2.5">
            <div class="flex items-center justify-between text-xs">
              <span class="text-[#648279] font-bold uppercase text-[10px]">1. Tu Identidad en este Teléfono:</span>
              <span class="text-[11px] text-emerald-900 font-mono bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded font-bold">
                {{ emergency.paramedicoActivo().sectorNombre }}
              </span>
            </div>
            
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select 
                [ngModel]="emergency.paramedicoActivo().id" 
                (ngModelChange)="seleccionarParamedico($event)"
                class="w-full bg-[#f5f4ed] text-[#07483b] border border-[#d2dfd8] rounded-lg p-2.5 text-xs font-bold focus:outline-none"
              >
                @for (p of emergency.personal(); track p.id) {
                  <option [value]="p.id">{{ p.nombre }} ({{ p.usuario }})</option>
                }
              </select>

              <select 
                [ngModel]="emergency.paramedicoActivo().sectorActualId" 
                (ngModelChange)="cambiarMiZona($event)"
                class="w-full bg-[#edece4] text-[#0d2822] border border-[#d2dfd8] rounded-lg p-2.5 text-xs font-bold focus:outline-none"
                title="Cambiar mi zona actual"
              >
                @for (sec of emergency.sectores(); track sec.id) {
                  <option [value]="sec.id">Ubicado en: {{ sec.codigo }}</option>
                }
              </select>
            </div>
          </div>

          <!-- ESTADO 1: DISPONIBLE PARA NUEVA EMERGENCIA -->
          @if (!casoActivo()) {
            
            @if (!modoFormulario()) {
              <div class="py-8 flex flex-col items-center justify-center space-y-5">
                <div class="w-24 h-24 rounded-full bg-[#07483b]/10 border-2 border-[#07483b]/30 flex items-center justify-center shadow-inner">
                  <svg class="w-12 h-12 text-[#07483b]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z"/>
                  </svg>
                </div>

                <div class="text-center">
                  <h3 class="text-lg font-black text-[#0d2822]">Listo para Reportar Emergencia</h3>
                  <p class="text-xs text-[#648279] mt-1">
                    Zona cubierta: <strong class="text-[#07483b]">{{ emergency.paramedicoActivo().sectorNombre }}</strong>
                  </p>
                </div>

                <!-- Botón Gigante para uso con 1 pulgar en el concierto -->
                <button 
                  (click)="abrirFormularioNuevo()"
                  class="w-full py-5 px-6 rounded-2xl bg-[#07483b] hover:bg-[#0b5948] active:scale-95 text-white font-black text-base tracking-wider uppercase shadow-lg flex items-center justify-center gap-3 transition-all cursor-pointer"
                >
                  <svg class="w-7 h-7 text-amber-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M13 10V3L4 14h7v7l9-11h-7z"/>
                  </svg>
                  <span>NUEVA ATENCIÓN MÉDICA</span>
                </button>
              </div>
              <!-- HISTORIAL RÁPIDO DE MIS ATENCIONES EN ESTE TURNO -->
              @if (misAtencionesRecientes().length > 0) {
                <div class="bg-white border border-[#d2dfd8] rounded-xl p-3.5 space-y-2 shadow-xs">
                  <div class="flex items-center justify-between">
                    <span class="text-[10px] font-black uppercase text-[#07483b]">Mis Reportes en este Evento ({{ misAtencionesRecientes().length }})</span>
                    <span class="text-[10px] font-mono text-[#648279]">Toca para retomar</span>
                  </div>
                  <div class="space-y-1.5 max-h-40 overflow-y-auto">
                    @for (item of misAtencionesRecientes(); track item.id) {
                      <div
                        (click)="retomarAtencion(item)"
                        class="p-2 rounded-lg bg-[#f5f4ed] hover:bg-[#edece4] border border-[#d2dfd8] flex items-center justify-between text-xs cursor-pointer transition-all"
                      >
                        <div class="min-w-0">
                          <span class="font-mono font-black text-[#07483b] text-[11px]">{{ item.codigo }}</span>
                          <span class="ml-1.5 font-bold text-[#0d2822] truncate">{{ item.nombresPaciente || item.motivo }}</span>
                        </div>
                        <span class="text-[10px] font-mono px-2 py-0.5 rounded font-bold whitespace-nowrap"
                              [ngClass]="{
                                'bg-red-600 text-white': item.triage === 'ROJO',
                                'bg-amber-400 text-black': item.triage === 'AMARILLO',
                                'bg-emerald-600 text-white': !item.triage || item.triage === 'VERDE',
                                'bg-slate-800 text-white': item.triage === 'NEGRO'
                              }">
                          {{ item.estado }}
                        </span>
                      </div>
                    }
                  </div>
                </div>
              }
            } @else {
              
              <!-- FORMULARIO TÁCTIL DE 1 TOQUE (CERO TECLEO INNECESARIO) -->
              <div class="space-y-4 animate-fadeIn">
                <div class="flex items-center justify-between border-b border-[#d2dfd8] pb-2">
                  <h3 class="text-xs font-black uppercase tracking-wider text-[#07483b]">
                    Paso 1: ¿Qué le ocurre al paciente?
                  </h3>
                  <button (click)="modoFormulario.set(false)" class="px-2.5 py-1 rounded bg-slate-200 text-xs text-[#0d2822] font-bold cursor-pointer">
                    ✕ Cancelar
                  </button>
                </div>

                <!-- Botones Grandes de Motivo Clínico -->
                <div class="grid grid-cols-2 gap-2">
                  @for (m of motivosDisponibles; track m) {
                    <button 
                      type="button"
                      (click)="motivoSeleccionado = m"
                      [class.border-[#07483b]]="motivoSeleccionado === m"
                      [class.bg-[#07483b]]="motivoSeleccionado === m"
                      [class.text-white]="motivoSeleccionado === m"
                      [class.border-[#d2dfd8]]="motivoSeleccionado !== m"
                      [class.bg-white]="motivoSeleccionado !== m"
                      class="p-3 rounded-xl border-2 text-left text-xs font-black cursor-pointer transition-all shadow-xs"
                    >
                      {{ m }}
                    </button>
                  }
                </div>

                <!-- SELECTOR RÁPIDO + ASISTENTE CLÍNICO GUIADO TRIAGE START -->
                <div class="bg-white p-3.5 rounded-xl border border-[#d2dfd8] space-y-2.5">
                  <div class="flex items-center justify-between">
                    <label class="block text-[10px] uppercase font-black text-[#07483b]">
                      Prioridad Triage START:
                    </label>
                    <button
                      type="button"
                      (click)="modoAsistenteStart.set(!modoAsistenteStart())"
                      class="px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer border transition-all"
                      [ngClass]="modoAsistenteStart() ? 'bg-[#07483b] text-white border-[#07483b]' : 'bg-amber-50 text-amber-950 border-amber-300'"
                    >
                      {{ modoAsistenteStart() ? '✓ Asistente START Activo' : '⚡ Calcular con Asistente START' }}
                    </button>
                  </div>

                  @if (modoAsistenteStart()) {
                    <div class="bg-[#f5f4ed] border border-[#07483b]/30 rounded-xl p-3 space-y-2 text-[11px] animate-fadeIn">
                      <div class="flex items-center justify-between">
                        <span class="font-bold text-[#0d2822]">1. ¿El paciente camina solo?</span>
                        <div class="flex gap-1">
                          <button type="button" (click)="actualizarStart('camina', true)" [class.bg-emerald-600]="startCamina()" [class.text-white]="startCamina()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">Sí</button>
                          <button type="button" (click)="actualizarStart('camina', false)" [class.bg-slate-800]="!startCamina()" [class.text-white]="!startCamina()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">No</button>
                        </div>
                      </div>

                      @if (!startCamina()) {
                        <div class="flex items-center justify-between border-t border-[#d2dfd8] pt-1.5">
                          <span class="font-bold text-[#0d2822]">2. ¿Respira tras abrir vía aérea?</span>
                          <div class="flex gap-1">
                            <button type="button" (click)="actualizarStart('respira', true)" [class.bg-emerald-600]="startRespira()" [class.text-white]="startRespira()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">Sí</button>
                            <button type="button" (click)="actualizarStart('respira', false)" [class.bg-slate-900]="!startRespira()" [class.text-white]="!startRespira()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">No</button>
                          </div>
                        </div>

                        @if (startRespira()) {
                          <div class="flex items-center justify-between border-t border-[#d2dfd8] pt-1.5">
                            <span class="font-bold text-[#0d2822]">3. ¿Respira entre 10 y 30 rpm?</span>
                            <div class="flex gap-1">
                              <button type="button" (click)="actualizarStart('frNormal', true)" [class.bg-emerald-600]="startFrNormal()" [class.text-white]="startFrNormal()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">Normal</button>
                              <button type="button" (click)="actualizarStart('frNormal', false)" [class.bg-red-600]="!startFrNormal()" [class.text-white]="!startFrNormal()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">&gt;30 / &lt;10</button>
                            </div>
                          </div>

                          @if (startFrNormal()) {
                            <div class="flex items-center justify-between border-t border-[#d2dfd8] pt-1.5">
                              <span class="font-bold text-[#0d2822]">4. ¿Pulso radial / Capilar ≤ 2s?</span>
                              <div class="flex gap-1">
                                <button type="button" (click)="actualizarStart('pulso', true)" [class.bg-emerald-600]="startPulso()" [class.text-white]="startPulso()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">Sí</button>
                                <button type="button" (click)="actualizarStart('pulso', false)" [class.bg-red-600]="!startPulso()" [class.text-white]="!startPulso()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">Ausente</button>
                              </div>
                            </div>

                            @if (startPulso()) {
                              <div class="flex items-center justify-between border-t border-[#d2dfd8] pt-1.5">
                                <span class="font-bold text-[#0d2822]">5. ¿Obedece órdenes sencillas?</span>
                                <div class="flex gap-1">
                                  <button type="button" (click)="actualizarStart('ordenes', true)" [class.bg-amber-500]="startOrdenes()" [class.text-black]="startOrdenes()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">Sí</button>
                                  <button type="button" (click)="actualizarStart('ordenes', false)" [class.bg-red-600]="!startOrdenes()" [class.text-white]="!startOrdenes()" class="px-2.5 py-1 rounded bg-white border border-[#d2dfd8] font-black cursor-pointer">No</button>
                                </div>
                              </div>
                            }
                          }
                        }
                      }

                      <div class="text-[10px] font-mono font-bold text-[#07483b] bg-white px-2.5 py-1.5 rounded-lg border border-[#d2dfd8]">
                        {{ criterioStartCalculado() }}
                      </div>
                    </div>
                  }

                  <div class="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      (click)="triageSeleccionado = 'VERDE'; criterioManual()"
                      [class.ring-2]="triageSeleccionado === 'VERDE'"
                      class="py-2 px-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase cursor-pointer ring-slate-900 transition-all"
                      [class.opacity-45]="triageSeleccionado !== 'VERDE'"
                    >Verde</button>
                    <button
                      type="button"
                      (click)="triageSeleccionado = 'AMARILLO'; criterioManual()"
                      [class.ring-2]="triageSeleccionado === 'AMARILLO'"
                      class="py-2 px-1 rounded-lg bg-amber-400 text-black text-[10px] font-black uppercase cursor-pointer ring-slate-900 transition-all"
                      [class.opacity-45]="triageSeleccionado !== 'AMARILLO'"
                    >Amarillo</button>
                    <button
                      type="button"
                      (click)="triageSeleccionado = 'ROJO'; criterioManual()"
                      [class.ring-2]="triageSeleccionado === 'ROJO'"
                      class="py-2 px-1 rounded-lg bg-red-600 text-white text-[10px] font-black uppercase cursor-pointer ring-slate-900 transition-all"
                      [class.opacity-45]="triageSeleccionado !== 'ROJO'"
                    >Rojo</button>
                    <button
                      type="button"
                      (click)="triageSeleccionado = 'NEGRO'; criterioManual()"
                      [class.ring-2]="triageSeleccionado === 'NEGRO'"
                      class="py-2 px-1 rounded-lg bg-slate-800 text-white text-[10px] font-black uppercase cursor-pointer ring-amber-400 transition-all"
                      [class.opacity-45]="triageSeleccionado !== 'NEGRO'"
                    >Negro</button>
                  </div>
                </div>

                <!-- Píldoras Rápidas de Ubicación en el Sector (1 Clic) -->
                <div class="bg-white p-3 rounded-xl border border-[#d2dfd8] space-y-2">
                  <label class="block text-[10px] uppercase font-black text-[#07483b]">
                    Paso 2: Punto exacto (Toca una referencia o escribe):
                  </label>
                  <div class="flex flex-wrap gap-1.5">
                    @for (ref of referenciasRapidas; track ref) {
                      <button 
                        type="button"
                        (click)="ubicacionEspecifica = ref"
                        [class.bg-amber-400]="ubicacionEspecifica === ref"
                        [class.bg-[#edece4]]="ubicacionEspecifica !== ref"
                        class="px-2.5 py-1 rounded-lg text-[11px] font-bold text-[#0d2822] cursor-pointer transition-all"
                      >
                        {{ ref }}
                      </button>
                    }
                  </div>
                  <input 
                    type="text" 
                    [(ngModel)]="ubicacionEspecifica" 
                    placeholder="Ej. Fila 4, junto a valla derecha" 
                    class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2.5 text-xs font-bold text-[#0d2822]"
                  />
                </div>

                <!-- DATOS DEL PACIENTE CON VALIDADOR DE CÉDULA ECUATORIANA -->
                <div class="bg-white p-3.5 rounded-xl border border-[#d2dfd8] space-y-3">
                  <div class="flex items-center justify-between">
                    <span class="text-[10px] font-black text-[#07483b] uppercase">
                      Paso 3: Datos del Paciente (Opcional si es urgente):
                    </span>
                    @if (cedulaPaciente().length === 10) {
                      <span 
                        class="text-[10px] font-mono px-2 py-0.5 rounded font-bold"
                        [ngClass]="cedulaValida() ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'"
                      >
                        {{ cedulaValida() ? '✓ Cédula Ecuador Válida' : '⚠ Verificar dígitos' }}
                      </span>
                    }
                  </div>
                  
                  <div class="grid grid-cols-3 gap-2">
                    <div class="col-span-2">
                      <label class="block text-[10px] text-[#648279] uppercase font-bold mb-0.5">Cédula (10 dígitos):</label>
                      <input 
                        type="tel" 
                        [ngModel]="cedulaPaciente()" 
                        (ngModelChange)="cedulaPaciente.set($event)"
                        maxlength="10" 
                        placeholder="1712345678" 
                        class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2 text-xs font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label class="block text-[10px] text-[#648279] uppercase font-bold mb-0.5">Edad aprox.:</label>
                      <input 
                        type="number" 
                        [(ngModel)]="edadPaciente" 
                        placeholder="Años" 
                        class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2 text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div class="grid grid-cols-2 gap-2">
                    <div>
                      <label class="block text-[10px] text-[#648279] uppercase font-bold mb-0.5">Nombres:</label>
                      <input type="text" [(ngModel)]="nombresPaciente" placeholder="Nombre" class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2 text-xs font-bold"/>
                    </div>
                    <div>
                      <label class="block text-[10px] text-[#648279] uppercase font-bold mb-0.5">Apellidos:</label>
                      <input type="text" [(ngModel)]="apellidosPaciente" placeholder="Apellido" class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2 text-xs font-bold"/>
                    </div>
                  </div>

                  <!-- PÍLDORAS DE MEDICACIÓN E INSUMOS DE 1 TOQUE (CERO TECLEO) -->
                  <div>
                    <label class="block text-[10px] text-[#07483b] uppercase font-black mb-1">
                      Primeros Auxilios / Medicación Aplicada (Toca para añadir):
                    </label>
                    <div class="flex flex-wrap gap-1.5 mb-2">
                      @for (med of botiquinRapido; track med) {
                        <button 
                          type="button"
                          (click)="agregarInsumoRapido(med)"
                          class="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-950 text-[11px] font-bold cursor-pointer active:scale-95 transition-all"
                        >
                          + {{ med }}
                        </button>
                      }
                    </div>
                    <input 
                      type="text" 
                      [(ngModel)]="medicamentosPaciente" 
                      placeholder="Selecciona arriba o escribe el tratamiento..." 
                      class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2 text-xs font-semibold"
                    />
                  </div>
                </div>

                <button 
                  (click)="mostrarModalConfirmacion = true"
                  class="w-full py-4 rounded-xl bg-[#07483b] hover:bg-[#0b5948] text-white font-black text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-lg"
                >
                  <span>REGISTRAR Y NOTIFICAR AL MANDO</span>
                </button>
              </div>

            }

          } @else {
            
            <!-- ESTADO 2: PACIENTE ACTIVO EN MANOS DEL BRIGADISTA -->
            <div class="space-y-4 animate-fadeIn">
              
              <div class="bg-amber-50 border-2 border-amber-400 rounded-xl p-4 shadow-sm">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-mono font-black text-sm text-amber-900">FICHA {{ casoActivo()!.codigo }}</span>
                  <span class="bg-amber-300 text-slate-950 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase">
                    {{ casoActivo()!.estado }}
                  </span>
                </div>
                <h4 class="text-base font-black text-[#0d2822] mt-1">{{ casoActivo()!.motivo }}</h4>
                <p class="text-xs font-bold text-[#405c54]">
                  Paciente: {{ casoActivo()!.nombresPaciente || 'Sin nombre' }} {{ casoActivo()!.apellidosPaciente || '' }}
                </p>
                <p class="text-xs text-[#648279] font-mono mt-0.5">
                  C.I.: {{ casoActivo()!.cedula || 'No registrada' }} • Ubicación: {{ casoActivo()!.ubicacionEspecifica }}
                </p>
              </div>

              @if (casoActivo()!.estado === 'EN_ATENCION') {
                <div class="bg-white border border-[#d2dfd8] rounded-xl p-4 space-y-3 shadow-sm">
                  <h4 class="text-xs font-black uppercase tracking-wider text-[#0d2822]">
                    ¿Cuál es la resolución con este paciente?
                  </h4>

                  <div class="space-y-2.5">
                    <button 
                      (click)="darAltaInSitu()"
                      class="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-between cursor-pointer transition-all shadow-sm"
                    >
                      <span>1) ALTA EN EL LUGAR (Ya se estabilizó)</span>
                      <span class="text-[10px] bg-black/20 px-2 py-0.5 rounded">Cerrar Ficha</span>
                    </button>

                    <button 
                      (click)="mostrarFormularioTrasladoACV = true; mostrarFormularioAmbulancia = false"
                      class="w-full py-3.5 px-4 rounded-xl bg-[#07483b] hover:bg-[#0b5948] text-white text-xs font-black flex items-center justify-between cursor-pointer transition-all shadow-sm"
                    >
                      <span>2) LLEVAR A PUESTO MÉDICO (ACV 1 o 2)</span>
                      <span class="text-[10px] bg-white/20 px-2 py-0.5 rounded">Para Triage</span>
                    </button>

                    <button 
                      (click)="mostrarFormularioAmbulancia = true; mostrarFormularioTrasladoACV = false"
                      class="w-full py-3.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black flex items-center justify-between cursor-pointer transition-all shadow-sm"
                    >
                      <span>3) PEDIR AMBULANCIA URGENTE</span>
                      <span class="text-[10px] bg-black/25 px-2 py-0.5 rounded">Evacuación</span>
                    </button>
                  </div>
                </div>
              }

              @if (mostrarFormularioTrasladoACV && casoActivo()!.estado === 'EN_ATENCION') {
                <div class="bg-white border-2 border-[#07483b] rounded-xl p-4 space-y-3 shadow-md animate-fadeIn">
                  <h4 class="text-xs font-black uppercase text-[#07483b]">
                    Elige a qué Puesto Médico (ACV) lo llevas:
                  </h4>

                  <select [(ngModel)]="acvSeleccionadoId" class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2.5 text-xs font-bold text-[#07483b]">
                    @for (acv of emergency.acvs(); track acv.id) {
                      <option [value]="acv.id">{{ acv.codigo }} - {{ acv.nombre }}</option>
                    }
                  </select>

                  <div class="grid grid-cols-2 gap-2">
                    @for (medio of mediosTraslado; track medio) {
                      <button 
                        (click)="medioSeleccionado = medio"
                        [class.bg-[#07483b]]="medioSeleccionado === medio"
                        [class.text-white]="medioSeleccionado === medio"
                        [class.bg-[#f5f4ed]]="medioSeleccionado !== medio"
                        class="p-2.5 rounded-lg border border-[#d2dfd8] text-xs font-bold cursor-pointer"
                      >
                        {{ medio }}
                      </button>
                    }
                  </div>

                  <button 
                    (click)="confirmarTrasladoACV()"
                    class="w-full py-3.5 rounded-xl bg-[#07483b] text-white font-black text-xs uppercase cursor-pointer shadow-md"
                  >
                    Confirmar Salida hacia ACV
                  </button>
                </div>
              }

              @if (mostrarFormularioAmbulancia && casoActivo()!.estado === 'EN_ATENCION') {
                <div class="bg-white border-2 border-red-600 rounded-xl p-4 space-y-3 shadow-md animate-fadeIn">
                  <h4 class="text-xs font-black uppercase text-red-900">
                    Seleccionar Ambulancia de Evacuación:
                  </h4>

                  <select [(ngModel)]="ambulanciaSeleccionadaId" class="w-full bg-[#f5f4ed] border border-[#d2dfd8] rounded-lg p-2.5 text-xs font-bold text-red-950">
                    @for (amb of emergency.ambulancias(); track amb.id) {
                      <option [value]="amb.id">{{ amb.codigo }} ({{ amb.placa }}) - {{ amb.tipo }}</option>
                    }
                  </select>

                  <button 
                    (click)="confirmarTrasladoAmbulanciaDirecto()"
                    class="w-full py-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-xs uppercase cursor-pointer shadow-md"
                  >
                    Enviar Paciente a Ambulancia
                  </button>
                </div>
              }

              <button 
                (click)="casoActivo.set(null); modoFormulario.set(false)"
                class="w-full py-3 rounded-xl bg-white border border-[#d2dfd8] hover:bg-[#edece4] text-xs text-[#0d2822] font-bold cursor-pointer"
              >
                ← Volver y Quedar Disponible
              </button>

            </div>

          }

        </div>

        <!-- MODAL DE CONFIRMACIÓN RÁPIDA -->
        @if (mostrarModalConfirmacion) {
          <div class="absolute inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fadeIn">
            <div class="bg-white border-2 border-[#07483b] rounded-2xl p-5 w-full max-w-xs space-y-4 shadow-2xl">
              <div class="text-center">
                <span class="text-[10px] font-mono uppercase tracking-widest text-amber-700 block font-black">
                  Aviso al Puesto de Mando
                </span>
                <h3 class="text-base font-black text-[#0d2822] mt-1">
                  ¿Enviar reporte ahora?
                </h3>
              </div>

              <div class="bg-[#f5f4ed] p-3 rounded-xl border border-[#d2dfd8] text-xs space-y-1">
                <div>Causa: <strong class="text-[#0d2822]">{{ motivoSeleccionado }}</strong></div>
                <div>Zona: <strong class="text-[#07483b]">{{ emergency.paramedicoActivo().sectorNombre }}</strong></div>
                <div>Lugar: <strong>{{ ubicacionEspecifica }}</strong></div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <button (click)="mostrarModalConfirmacion = false" class="py-2.5 rounded-xl bg-[#edece4] text-xs font-bold text-[#405c54] cursor-pointer">Volver</button>
                <button (click)="confirmarAtencion()" class="py-2.5 rounded-xl bg-[#07483b] text-white font-black text-xs uppercase cursor-pointer">✓ Enviar</button>
              </div>
            </div>
          </div>
        }

        <!-- MODAL CONFIGURAR IP HOTSPOT -->
        @if (mostrarModalIp()) {
          <div class="absolute inset-0 bg-black/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div class="bg-white border-2 border-[#07483b] rounded-2xl p-5 w-full max-w-xs space-y-4 shadow-2xl">
              <div class="text-center">
                <span class="text-[10px] font-mono uppercase tracking-widest text-[#07483b] block font-black">Configuración de Red</span>
                <h3 class="text-base font-black text-[#0d2822] mt-1">IP del Hotspot / Servidor</h3>
                <p class="text-[10px] text-[#405c54] mt-1">Escribe la IP de la laptop que ejecuta el backend SEPAM (ej: http://192.168.137.1:8000)</p>
              </div>

              <div class="space-y-2">
                <label class="text-[10px] font-mono font-bold text-[#405c54] uppercase">Dirección del servidor</label>
                <input
                  type="url"
                  [(ngModel)]="ipManualInput"
                  placeholder="http://192.168.137.1:8000"
                  class="w-full px-3 py-2.5 rounded-xl border-2 border-[#d2dfd8] focus:border-[#07483b] outline-none text-sm font-mono text-[#0d2822] bg-[#f5f4ed]"
                />
                @if (ipGuardadaActual) {
                  <p class="text-[10px] text-[#07483b] font-mono">
                    Actual: <strong>{{ ipGuardadaActual }}</strong>
                  </p>
                }
              </div>

              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  (click)="mostrarModalIp.set(false)"
                  class="py-2.5 rounded-xl bg-[#edece4] text-xs font-bold text-[#405c54] cursor-pointer"
                >Cancelar</button>
                <button
                  type="button"
                  (click)="guardarIpManual()"
                  class="py-2.5 rounded-xl bg-[#07483b] text-white font-black text-xs uppercase cursor-pointer"
                >Guardar IP</button>
              </div>

              <button
                type="button"
                (click)="limpiarIpManual()"
                class="w-full py-2 rounded-xl border border-red-200 text-[10px] text-red-600 font-mono cursor-pointer hover:bg-red-50"
              >Restablecer al Hotspot por defecto (192.168.137.1)</button>
            </div>
          </div>
        }

      </div>

    </div>
  `
})
export class ParamedicMobileComponent implements OnInit, OnDestroy {
  emergency = inject(EmergencyService);
  db = inject(DatabaseService);
  auth = inject(AccessAuthService);
  ui = inject(UiStateService);

  esAppNativa = signal(isNativeCapacitorApp());

  // -- Auto-Registro Plug & Play vía QR --
  modoAutoRegistroQr = signal(false);
  registrandoQr = signal(false);
  errorEnrolamiento = signal('');
  regNombre = '';
  regCedula = '';
  regTelefono = '';
  regRol: 'PARAMEDICO_CAMPO' | 'PARAMEDICO_ACV' | 'PARAMEDICO_AMBULANCIA' = 'PARAMEDICO_CAMPO';
  regSectorId = 'sec-a';
  regTokenQr = '';
  private heartbeatTimer: any = null;

  modoFormulario = signal(false);
  casoActivo = signal<Atencion | null>(null);
  mostrarModalConfirmacion = false;
  mostrarFormularioTrasladoACV = false;
  mostrarFormularioAmbulancia = false;

  // -- Configuración IP Manual --
  mostrarModalIp = signal(false);
  ipManualInput = '';
  ipGuardadaActual = typeof localStorage !== 'undefined' ? (localStorage.getItem('sepam_server_host') ?? '') : '';

  ngOnInit() {
    this.regSectorId = this.emergency.sectores()[0]?.id || 'sec-a';
    const pendingToken = this.auth.tokenEnrolamientoQr();
    const yaEnrolado = typeof localStorage !== 'undefined' && localStorage.getItem('sepam_brigadista_enrolado') === '1';

    if (pendingToken) {
      this.regTokenQr = pendingToken;
      this.modoAutoRegistroQr.set(true);
    } else if ((this.esAppNativa() || this.auth.esModoApkBrigadista()) && !yaEnrolado) {
      this.modoAutoRegistroQr.set(true);
    }

    const etiquetaModo = this.esAppNativa() ? 'IONIC_ANDROID_APK' : 'WEB_MOVIL_QR';
    this.emergency.enviarHeartbeatPresencia(etiquetaModo);
    if (typeof window !== 'undefined') {
      this.heartbeatTimer = setInterval(() => {
        this.emergency.enviarHeartbeatPresencia(etiquetaModo);
      }, 25000);
    }
  }

  ngOnDestroy() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  completarAutoRegistroQr() {
    this.errorEnrolamiento.set('');
    if (this.regNombre.trim().length < 3) {
      this.errorEnrolamiento.set('Ingresa tu nombre y apellido completos para registrarte.');
      return;
    }
    if (this.regCedula.trim() && !validarCedulaEcuatoriana(this.regCedula.trim())) {
      this.errorEnrolamiento.set('La cédula ingresada no es válida (Módulo 10). Déjala vacía o corrígela.');
      return;
    }

    const sectorObj = this.emergency.sectores().find(s => s.id === this.regSectorId);
    this.registrandoQr.set(true);
    this.emergency.autoRegistrarBrigadistaQR({
      token: this.regTokenQr.trim() || undefined,
      nombre: this.regNombre.trim(),
      cedula: this.regCedula.trim() || undefined,
      telefono: this.regTelefono.trim() || '0990000000',
      rol: this.regRol,
      sector_id: this.regSectorId,
      sector_nombre: sectorObj?.nombre || 'ZONA GENERAL',
      dispositivo: this.esAppNativa() ? 'Ionic Android APK' : 'Móvil QR Plug & Play'
    }).subscribe({
      next: (res) => {
        this.registrandoQr.set(false);
        if (typeof localStorage !== 'undefined') {
          if (res.token) localStorage.setItem('sepam_session_token', res.token);
          localStorage.setItem('sepam_brigadista_enrolado', '1');
          localStorage.removeItem('sepam_pending_enrol_token');
        }
        this.auth.tokenEnrolamientoQr.set(null);
        this.emergency.cargarRecursosDesdeBackend();
        this.emergency.setParamedicoActivo(res.brigadista);
        this.emergency.setUsuarioSesion(res.brigadista, false);
        this.emergency.mostrarNotificacion(res.mensaje, 'exito');
        this.modoAutoRegistroQr.set(false);
      },
      error: (err) => {
        this.registrandoQr.set(false);
        this.errorEnrolamiento.set(err?.error?.detail || 'No se pudo completar el registro. Verifica el pase QR o la conexión.');
      }
    });
  }

  abrirConfiguracionIp() {
    this.ipGuardadaActual = localStorage.getItem('sepam_server_host') ?? '';
    this.ipManualInput = this.ipGuardadaActual;
    this.mostrarModalIp.set(true);
  }

  guardarIpManual() {
    const ip = this.ipManualInput.trim();
    if (ip) {
      localStorage.setItem('sepam_server_host', ip);
      this.ipGuardadaActual = ip;
    }
    this.mostrarModalIp.set(false);
  }

  limpiarIpManual() {
    localStorage.removeItem('sepam_server_host');
    this.ipGuardadaActual = '';
    this.ipManualInput = '';
    this.mostrarModalIp.set(false);
  }

  motivosDisponibles: MotivoAtencion[] = [
    'Trauma o caída',
    'Malestar general',
    'Dolor torácico',
    'Dificultad respiratoria',
    'Síncope o convulsión',
    'Intoxicación',
    'Lesión leve',
    'Herida cortante',
    'Crisis de ansiedad',
    'Otro motivo'
  ];

  referenciasRapidas: string[] = [
    'Frente a Tarima / Valla',
    'Grada Central',
    'Puerta de Ingreso',
    'Zona Baños / Hidratación',
    'Cancha General'
  ];

  botiquinRapido: string[] = [
    'Suero Oral',
    'Paracetamol 1g',
    'Hielo / Crioterapia',
    'Vendaje / Curación',
    'Oxígeno 3L',
    'Control de Presión',
    'Reposo Vocal/Físico'
  ];

  mediosTraslado: MedioTraslado[] = ['Marcha asistida', 'Silla de ruedas', 'Camilla', 'Ambulancia'];

  motivoSeleccionado: MotivoAtencion = 'Trauma o caída';
  triageSeleccionado: TriageColor = 'VERDE';
  ubicacionEspecifica = 'Frente a Tarima / Valla';
  cedulaPaciente = signal('');
  nombresPaciente = '';
  apellidosPaciente = '';
  edadPaciente?: number;
  generoPaciente: 'M' | 'F' | 'OTRO' = 'M';
  medicamentosPaciente = '';

  acvSeleccionadoId = 'acv-1';
  medioSeleccionado: MedioTraslado = 'Camilla';
  ambulanciaSeleccionadaId = 'amb-1';

  misAtencionesRecientes = computed(() => {
    const paramId = this.emergency.paramedicoActivo().id;
    return this.emergency.atenciones().filter(a => a.paramedicoId === paramId).slice(0, 6);
  });

  retomarAtencion(item: Atencion) {
    if (item.estado === 'EN_ATENCION') {
      this.casoActivo.set(item);
    }
  }

  // -- Asistente Clínico START --
  modoAsistenteStart = signal(false);
  startCamina = signal(true);
  startRespira = signal(true);
  startFrNormal = signal(true);
  startPulso = signal(true);
  startOrdenes = signal(true);
  criterioStartCalculado = signal('Selección directa en terreno');

  actualizarStart(campo: 'camina' | 'respira' | 'frNormal' | 'pulso' | 'ordenes', valor: boolean) {
    if (campo === 'camina') this.startCamina.set(valor);
    if (campo === 'respira') this.startRespira.set(valor);
    if (campo === 'frNormal') this.startFrNormal.set(valor);
    if (campo === 'pulso') this.startPulso.set(valor);
    if (campo === 'ordenes') this.startOrdenes.set(valor);

    const evalStart = evaluarAlgoritmoSTART({
      camina: this.startCamina(),
      respira: this.startRespira(),
      frecuenciaRespiratoria: this.startFrNormal() ? 18 : 34,
      pulsoRadialPresente: this.startPulso(),
      obedeceOrdenes: this.startOrdenes()
    });
    this.triageSeleccionado = evalStart.color;
    this.criterioStartCalculado.set(evalStart.criterio);
  }

  criterioManual() {
    this.criterioStartCalculado.set(`Clasificación directa en campo: ${this.triageSeleccionado}`);
  }

  // Algoritmo Oficial Módulo 10 centralizado y testeado unitariamente
  cedulaValida = computed(() => validarCedulaEcuatoriana(this.cedulaPaciente()));

  seleccionarParamedico(id: string) {
    const p = this.emergency.personal().find(item => item.id === id);
    if (p) this.emergency.setParamedicoActivo(p);
  }

  cambiarMiZona(sectorId: string) {
    this.emergency.cambiarSectorParamedico(this.emergency.paramedicoActivo().id, sectorId);
  }

  agregarInsumoRapido(insumo: string) {
    if (!this.medicamentosPaciente) {
      this.medicamentosPaciente = insumo;
    } else if (!this.medicamentosPaciente.includes(insumo)) {
      this.medicamentosPaciente = `${this.medicamentosPaciente} + ${insumo}`;
    }
  }

  abrirFormularioNuevo() {
    this.cedulaPaciente.set('');
    this.nombresPaciente = '';
    this.apellidosPaciente = '';
    this.edadPaciente = undefined;
    this.medicamentosPaciente = '';
    this.triageSeleccionado = 'VERDE';
    this.modoFormulario.set(true);
  }

  confirmarAtencion() {
    this.mostrarModalConfirmacion = false;
    const nueva = this.emergency.iniciarAtencion(
      this.motivoSeleccionado,
      this.ubicacionEspecifica,
      {
        cedula: this.cedulaPaciente() || undefined,
        nombres: this.nombresPaciente || undefined,
        apellidos: this.apellidosPaciente || undefined,
        edad: this.edadPaciente,
        genero: this.generoPaciente,
        medicamentos: this.medicamentosPaciente || undefined,
        triageInicial: this.triageSeleccionado,
        criterioStart: this.criterioStartCalculado()
      }
    );
    this.casoActivo.set(nueva);
    this.modoFormulario.set(false);
  }

  darAltaInSitu() {
    if (!this.casoActivo()) return;
    this.emergency.altaInSitu(this.casoActivo()!.id, this.medicamentosPaciente);
    this.casoActivo.set(null);
  }

  confirmarTrasladoACV() {
    if (!this.casoActivo()) return;
    this.emergency.iniciarTrasladoACV(
      this.casoActivo()!.id,
      this.acvSeleccionadoId,
      this.medioSeleccionado,
      'Requiere vigilancia continua',
      'Traslado al puesto médico'
    );
    this.mostrarFormularioTrasladoACV = false;
    this.casoActivo.set(null);
  }

  confirmarTrasladoAmbulanciaDirecto() {
    if (!this.casoActivo()) return;
    this.emergency.derivarDirectoAmbulancia(this.casoActivo()!.id, this.ambulanciaSeleccionadaId);
    this.mostrarFormularioAmbulancia = false;
    this.casoActivo.set(null);
  }
}
