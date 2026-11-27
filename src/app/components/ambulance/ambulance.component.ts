import { Component, inject, signal, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EmergencyService } from '../../services/emergency.service';
import { Atencion, Ambulancia, EstadoPupilar, SignosVitales } from '../../models/emergency.model';
import { calcularEscalaGlasgow } from '../../utils/clinical.util';
import { horaActual24h } from '../../services/api-config.util';

@Component({
  selector: 'app-ambulance',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-6 animate-fadeIn">
      <!-- Encabezado y Control de Estado de la Ambulancia -->
      <div class="bg-white border border-[#d2dfd8] rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
        <div>
          <div class="flex items-center gap-2 mb-1">
            <span class="text-[10px] font-mono px-2.5 py-0.5 rounded bg-cyan-100 text-cyan-900 border border-cyan-300 uppercase font-black">
              Unidad de Soporte Vital Móvil
            </span>
            <span class="text-xs font-mono font-bold text-[#07483b]">
              Estado actual: {{ ambulanciaActiva().estado }}
            </span>
          </div>
          <h2 class="text-xl md:text-2xl font-black text-[#0d2822]">
            Control de Ambulancia ({{ ambulanciaActiva().codigo }} • {{ ambulanciaActiva().placa }})
          </h2>
          <p class="text-xs text-[#405c54] mt-1">
            Tripulación: <strong>{{ ambulanciaActiva().paramedicoResponsable }}</strong> • Conductor: <strong>{{ ambulanciaActiva().conductor || 'Asignado' }}</strong>
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="bg-[#f5f4ed] border border-[#d2dfd8] p-2 rounded-xl text-xs">
            <label class="block text-[9px] font-black text-[#648279] uppercase mb-1">Unidad Activa:</label>
            <select
              [ngModel]="ambulanciaActiva().id"
              (ngModelChange)="cambiarAmbulancia($event)"
              class="bg-white border border-[#d2dfd8] rounded-lg px-2.5 py-1 text-xs font-black text-[#07483b] focus:outline-none"
            >
              @for (amb of emergency.ambulancias(); track amb.id) {
                <option [value]="amb.id">{{ amb.codigo }} ({{ amb.placa }})</option>
              }
            </select>
          </div>

          <div class="bg-[#f5f4ed] border border-[#d2dfd8] p-2 rounded-xl text-xs">
            <label class="block text-[9px] font-black text-[#648279] uppercase mb-1">Estado Operativo:</label>
            <div class="flex gap-1">
              <button (click)="cambiarEstadoUnidad('DISPONIBLE')" [class.bg-emerald-600]="ambulanciaActiva().estado === 'DISPONIBLE'" [class.text-white]="ambulanciaActiva().estado === 'DISPONIBLE'" class="px-2 py-1 rounded bg-white border border-[#d2dfd8] text-[10px] font-bold cursor-pointer">Disponible</button>
              <button (click)="cambiarEstadoUnidad('EN_TRASLADO')" [class.bg-amber-500]="ambulanciaActiva().estado === 'EN_TRASLADO'" [class.text-black]="ambulanciaActiva().estado === 'EN_TRASLADO'" class="px-2 py-1 rounded bg-white border border-[#d2dfd8] text-[10px] font-bold cursor-pointer">En Ruta</button>
              <button (click)="cambiarEstadoUnidad('EN_HOSPITAL')" [class.bg-cyan-700]="ambulanciaActiva().estado === 'EN_HOSPITAL'" [class.text-white]="ambulanciaActiva().estado === 'EN_HOSPITAL'" class="px-2 py-1 rounded bg-white border border-[#d2dfd8] text-[10px] font-bold cursor-pointer">En Hospital</button>
            </div>
          </div>
        </div>
      </div>

      <!-- COLA Y FORMULARIO PREHOSPITALARIO MSP 002 EXTENDIDO -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <!-- Cola izquierda -->
        <div class="bg-white border border-[#d2dfd8] rounded-xl p-4 shadow-sm space-y-4 print:hidden">
          <div class="flex items-center justify-between border-b border-[#edece4] pb-3">
            <h3 class="text-xs font-black uppercase tracking-wider text-[#0d2822]">
              Pacientes Derivados a Ambulancia
            </h3>
            <span class="text-xs text-cyan-900 font-mono font-black bg-cyan-50 px-2 py-0.5 rounded border border-cyan-200">
              {{ pacientesParaAmbulancia().length }} pendientes
            </span>
          </div>

          @if (pacientesParaAmbulancia().length === 0) {
            <div class="p-8 text-center text-xs text-[#648279]">
              No hay traslados pendientes para las ambulancias.
            </div>
          } @else {
            <div class="space-y-3">
              @for (item of pacientesParaAmbulancia(); track item.id) {
                <div
                  (click)="seleccionarCaso(item)"
                  [class.border-[#07483b]]="casoSeleccionado?.id === item.id"
                  [class.bg-[#edf5f2]]="casoSeleccionado?.id === item.id"
                  [class.border-[#d2dfd8]]="casoSeleccionado?.id !== item.id"
                  class="p-3.5 rounded-xl border-2 hover:border-[#07483b] cursor-pointer transition-all space-y-2 shadow-xs"
                >
                  <div class="flex items-center justify-between">
                    <span class="font-mono font-black text-[#07483b] text-xs">{{ item.codigo }}</span>
                    <span class="text-[10px] bg-amber-100 text-amber-900 px-2 py-0.5 rounded font-mono font-bold">
                      {{ item.estado === 'TRASLADO_AMBULANCIA' ? 'Esperando Abordaje' : 'A Bordo de Unidad' }}
                    </span>
                  </div>

                  <div>
                    <h4 class="text-xs font-black text-[#0d2822]">
                      {{ item.nombresPaciente ? (item.nombresPaciente + ' ' + (item.apellidosPaciente || '')) : 'Paciente Sin Identificar' }}
                    </h4>
                    <p class="text-[11px] text-[#405c54]">C.I.: {{ item.cedula || 'S/N' }} • {{ item.motivo }}</p>
                  </div>

                  @if (item.estado === 'TRASLADO_AMBULANCIA') {
                    <button
                      (click)="confirmarRecepcionEnAmbulancia(item); $event.stopPropagation()"
                      class="w-full mt-2 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-black uppercase cursor-pointer shadow-xs"
                    >
                      ✓ Subir Paciente a {{ ambulanciaActiva().codigo }}
                    </button>
                  }
                </div>
              }
            </div>
          }
        </div>

        <!-- Formulario Oficial MSP 002 con Desglose Glasgow, Pupilas y Firma Digital -->
        <div class="lg:col-span-2 bg-white border border-[#d2dfd8] rounded-xl p-5 shadow-sm space-y-4 print:col-span-3 print:border-black">
          <div class="flex items-center justify-between border-b border-[#edece4] pb-3">
            <div>
              <h3 class="text-xs font-black uppercase tracking-wider text-[#07483b]">
                Anexo Táctico Prehospitalario y Entrega Hospitalaria (Norma MSP-002)
              </h3>
              <p class="text-[10px] text-[#648279]">Incluye cronometría, desglose neurológico Glasgow (O+V+M), pupilas, AMPLE y firma receptora</p>
            </div>
            @if (casoSeleccionado) {
              <div class="flex items-center gap-2">
                <span class="text-xs font-mono font-black text-[#07483b] bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-300">
                  {{ hojaAtencionNumero }}
                </span>
                <button
                  type="button"
                  (click)="imprimirHoja002()"
                  class="px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-300 text-black text-[10px] font-black cursor-pointer print:hidden"
                >
                  Imprimir 002
                </button>
              </div>
            }
          </div>

          @if (!casoSeleccionado) {
            <div class="py-16 text-center text-xs text-[#648279]">
              Selecciona un paciente de la lista izquierda para completar su ficha prehospitalaria MSP-002 y registrar entrega en hospital.
            </div>
          } @else {
            <div class="space-y-4 animate-fadeIn">
              <!-- Resumen Paciente + Cronometría -->
              <div class="bg-[#f5f4ed] p-3.5 rounded-xl border border-[#d2dfd8] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span class="text-[10px] text-[#648279] uppercase font-bold block">Paciente</span>
                  <span class="font-black text-[#0d2822]">{{ casoSeleccionado.nombresPaciente || 'Paciente' }} {{ casoSeleccionado.apellidosPaciente || '' }}</span>
                  <span class="text-[11px] text-[#405c54] block font-mono">C.I.: {{ casoSeleccionado.cedula || 'N/A' }}</span>
                </div>
                <div>
                  <span class="text-[10px] text-[#648279] uppercase font-bold block">Causa / Triage</span>
                  <span class="font-bold text-amber-900">{{ casoSeleccionado.motivo }}</span>
                  <span class="text-[10px] font-mono font-black text-red-700 block">{{ casoSeleccionado.triage || 'ROJO' }}</span>
                </div>
                <div>
                  <span class="text-[10px] text-[#648279] uppercase font-bold block">Despacho / Abordaje</span>
                  <span class="font-mono font-bold text-[#07483b]">{{ casoSeleccionado.horaDespachoAmbulancia || casoSeleccionado.horaInicio }}</span>
                  <span class="text-[10px] font-mono text-[#405c54] block">Abordó: {{ casoSeleccionado.horaLlegadaAmbulancia || horaActual }}</span>
                </div>
                <div>
                  <span class="text-[10px] text-[#648279] uppercase font-bold block">Soporte Previo</span>
                  <span class="font-semibold text-[#07483b]">{{ casoSeleccionado.medicamentosInSitu || 'Soporte Vital Básico' }}</span>
                </div>
              </div>

              <!-- Evaluación Neurológica MSP-002: Glasgow O+V+M + Pupilas + Alergias -->
              <div class="bg-[#fbfbfa] border border-[#d2dfd8] rounded-xl p-4 space-y-3 text-xs">
                <div class="flex items-center justify-between">
                  <span class="font-black uppercase text-[#07483b] text-[11px]">Evaluación Neurológica y Antecedentes (MSP-002):</span>
                  <span class="font-mono font-black px-2.5 py-0.5 rounded text-[11px]"
                        [ngClass]="{
                          'bg-emerald-100 text-emerald-900': glasgowCalculado().severidad === 'LEVE',
                          'bg-amber-100 text-amber-900': glasgowCalculado().severidad === 'MODERADO',
                          'bg-red-100 text-red-900': glasgowCalculado().severidad === 'GRAVE'
                        }">
                    Glasgow Total: {{ glasgowCalculado().total }}/15 ({{ glasgowCalculado().severidad }})
                  </span>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label class="block text-[10px] font-bold text-[#648279] uppercase mb-1">Ocular (O: 1-4)</label>
                    <select [ngModel]="glasgowOcular()" (ngModelChange)="glasgowOcular.set(+$event)" class="w-full bg-white border border-[#d2dfd8] rounded-lg p-2 font-bold">
                      <option [value]="4">4 - Espontánea</option>
                      <option [value]="3">3 - A la voz</option>
                      <option [value]="2">2 - Al dolor</option>
                      <option [value]="1">1 - Ninguna</option>
                    </select>
                  </div>
                  <div>
                    <label class="block text-[10px] font-bold text-[#648279] uppercase mb-1">Verbal (V: 1-5)</label>
                    <select [ngModel]="glasgowVerbal()" (ngModelChange)="glasgowVerbal.set(+$event)" class="w-full bg-white border border-[#d2dfd8] rounded-lg p-2 font-bold">
                      <option [value]="5">5 - Orientado</option>
                      <option [value]="4">4 - Confuso</option>
                      <option [value]="3">3 - Inapropiado</option>
                      <option [value]="2">2 - Incomprensible</option>
                      <option [value]="1">1 - Ninguna</option>
                    </select>
                  </div>
                  <div>
                    <label class="block text-[10px] font-bold text-[#648279] uppercase mb-1">Motora (M: 1-6)</label>
                    <select [ngModel]="glasgowMotora()" (ngModelChange)="glasgowMotora.set(+$event)" class="w-full bg-white border border-[#d2dfd8] rounded-lg p-2 font-bold">
                      <option [value]="6">6 - Obedece órdenes</option>
                      <option [value]="5">5 - Localiza dolor</option>
                      <option [value]="4">4 - Retira al dolor</option>
                      <option [value]="3">3 - Flexión anormal</option>
                      <option [value]="2">2 - Extensión</option>
                      <option [value]="1">1 - Ninguna</option>
                    </select>
                  </div>
                  <div>
                    <label class="block text-[10px] font-bold text-[#648279] uppercase mb-1">Reacción Pupilar</label>
                    <select [(ngModel)]="pupilasSeleccionadas" class="w-full bg-white border border-[#d2dfd8] rounded-lg p-2 font-bold">
                      <option value="Isocóricas normorreactivas (2mm)">Isocóricas 2mm</option>
                      <option value="Midriáticas (dilatadas)">Midriáticas</option>
                      <option value="Mióticas (puntiformes)">Mióticas</option>
                      <option value="Anisocóricas (asimétricas)">Anisocóricas</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label class="block text-[10px] font-bold text-[#648279] uppercase mb-1">Alergias / Antecedentes Patológicos (AMPLE):</label>
                  <input
                    type="text"
                    [(ngModel)]="alergiasAntecedentes"
                    placeholder="Ej: Sin alergias conocidas (RAM negadas) / Hipertensión..."
                    class="w-full bg-white border border-[#d2dfd8] rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              <!-- Resolución en Unidad -->
              <div class="grid grid-cols-2 gap-3 print:hidden">
                <button
                  type="button"
                  (click)="tipoResolucion = 'ALTA_AMBULATORIA'"
                  [class.border-[#07483b]]="tipoResolucion === 'ALTA_AMBULATORIA'"
                  [class.bg-[#edf5f2]]="tipoResolucion === 'ALTA_AMBULATORIA'"
                  [class.border-[#d2dfd8]]="tipoResolucion !== 'ALTA_AMBULATORIA'"
                  class="p-3 rounded-xl border-2 text-left cursor-pointer transition-all"
                >
                  <span class="font-black text-xs text-[#07483b] block">A) Alta Médica en Ambulancia</span>
                  <p class="text-[11px] text-[#648279] mt-0.5">Estabilizado en unidad móvil sin traslado.</p>
                </button>

                <button
                  type="button"
                  (click)="tipoResolucion = 'TRASLADO_HOSPITAL'"
                  [class.border-red-600]="tipoResolucion === 'TRASLADO_HOSPITAL'"
                  [class.bg-red-50]="tipoResolucion === 'TRASLADO_HOSPITAL'"
                  [class.border-[#d2dfd8]]="tipoResolucion !== 'TRASLADO_HOSPITAL'"
                  class="p-3 rounded-xl border-2 text-left cursor-pointer transition-all"
                >
                  <span class="font-black text-xs text-red-900 block">B) Recepción Hospitalaria (MSP-002)</span>
                  <p class="text-[11px] text-red-800 mt-0.5">Entrega formal con firma digital del médico receptor.</p>
                </button>
              </div>

              @if (tipoResolucion === 'TRASLADO_HOSPITAL') {
                <div class="bg-red-50/60 border border-red-300 rounded-xl p-4 space-y-3 animate-fadeIn">
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label class="block text-[10px] text-red-900 uppercase font-black mb-1">Casa de Salud Receptora:</label>
                      <select [(ngModel)]="casaSaludDestino" class="w-full bg-white border border-red-300 rounded-lg p-2 text-xs font-bold text-[#0d2822]">
                        <option value="Hospital de Especialidades Eugenio Espejo">Hospital Eugenio Espejo</option>
                        <option value="Hospital General San Francisco (IESS)">Hospital San Francisco IESS</option>
                        <option value="Hospital Pablo Arturo Suárez">Hospital Pablo Arturo Suárez</option>
                        <option value="Hospital Pediátrico Baca Ortiz">Hospital Baca Ortiz</option>
                        <option value="Hospital Enrique Garcés">Hospital Enrique Garcés</option>
                        <option value="Hospital Carlos Andrade Marín (HCAM)">Hospital HCAM (IESS)</option>
                        <option value="Clínica Privada / Centro Tipo C">Clínica / Centro de Salud Tipo C</option>
                      </select>
                    </div>

                    <div>
                      <label class="block text-[10px] text-red-900 uppercase font-black mb-1">Folio MSP Form. 002:</label>
                      <input type="text" [(ngModel)]="hojaAtencionNumero" class="w-full bg-white border border-red-300 rounded-lg p-2 text-xs font-mono font-black text-[#0d2822]"/>
                    </div>

                    <div>
                      <label class="block text-[10px] text-red-900 uppercase font-black mb-1">Médico Receptor + Cód. MSP:</label>
                      <input type="text" [(ngModel)]="medicoReceptorHospital" placeholder="Dr. Nombre Apellido" class="w-full bg-white border border-red-300 rounded-lg p-2 text-xs font-bold text-[#0d2822]"/>
                    </div>
                  </div>

                  <div>
                    <label class="block text-[10px] text-red-900 uppercase font-black mb-1">Condición Clínica de Entrega en Emergencias:</label>
                    <input type="text" [(ngModel)]="observacionesEntrega" class="w-full bg-white border border-red-300 rounded-lg p-2 text-xs text-[#0d2822]"/>
                  </div>

                  <!-- PANEL TÁCTIL DE FIRMA DIGITAL DEL MÉDICO RECEPTOR -->
                  <div class="space-y-1.5">
                    <div class="flex items-center justify-between">
                      <label class="text-[10px] text-red-900 uppercase font-black">
                        Firma Digital de Recepción Hospitalaria (Traza con el dedo o puntero):
                      </label>
                      <button
                        type="button"
                        (click)="limpiarFirma()"
                        class="text-[10px] font-bold text-red-700 hover:underline cursor-pointer print:hidden"
                      >
                        Limpiar Firma
                      </button>
                    </div>
                    <div class="bg-white border-2 border-dashed border-red-300 rounded-xl overflow-hidden touch-none">
                      <canvas
                        #firmaCanvas
                        width="560"
                        height="120"
                        (pointerdown)="iniciarTrazo($event)"
                        (pointermove)="dibujarTrazo($event)"
                        (pointerup)="terminarTrazo()"
                        (pointerleave)="terminarTrazo()"
                        class="w-full h-28 cursor-crosshair block"
                      ></canvas>
                    </div>
                  </div>
                </div>
              }

              <button
                type="button"
                (click)="finalizarCasoAmbulancia()"
                class="w-full py-4 rounded-xl bg-[#07483b] hover:bg-[#0b5948] text-white font-black text-xs uppercase tracking-wider cursor-pointer shadow-md print:hidden"
              >
                ✓ Cerrar Ficha MSP-002 y Liberar Unidad {{ ambulanciaActiva().codigo }}
              </button>
            </div>
          }
        </div>
      </div>
    </div>
  `
})
export class AmbulanceComponent {
  emergency = inject(EmergencyService);

  @ViewChild('firmaCanvas') firmaCanvas?: ElementRef<HTMLCanvasElement>;
  private dibujando = false;
  private tieneTrazo = false;

  ambulanciaActiva = signal<Ambulancia>(this.emergency.ambulancias()[0]);
  casoSeleccionado: Atencion | null = null;
  horaActual = horaActual24h(false);

  glasgowOcular = signal(4);
  glasgowVerbal = signal(5);
  glasgowMotora = signal(6);
  pupilasSeleccionadas: EstadoPupilar = 'Isocóricas normorreactivas (2mm)';
  alergiasAntecedentes = 'Sin alergias medicamentosas conocidas';

  glasgowCalculado = () => calcularEscalaGlasgow(this.glasgowOcular(), this.glasgowVerbal(), this.glasgowMotora());

  tipoResolucion: 'ALTA_AMBULATORIA' | 'TRASLADO_HOSPITAL' = 'TRASLADO_HOSPITAL';
  casaSaludDestino = 'Hospital de Especialidades Eugenio Espejo';
  hojaAtencionNumero = 'MSP-002-2026-0001';
  medicoReceptorHospital = 'Dr. Xavier Viteri (Emergencias)';
  observacionesEntrega = 'Paciente entregado consciente, vía periférica permeable y hemodinámicamente estable.';

  cambiarAmbulancia(id: string) {
    const amb = this.emergency.ambulancias().find(a => a.id === id);
    if (amb) this.ambulanciaActiva.set(amb);
  }

  cambiarEstadoUnidad(nuevoEstado: 'DISPONIBLE' | 'EN_TRASLADO' | 'EN_SITIO' | 'EN_HOSPITAL') {
    this.emergency.editarAmbulancia(this.ambulanciaActiva().id, { estado: nuevoEstado });
    const actualizada = this.emergency.ambulancias().find(a => a.id === this.ambulanciaActiva().id);
    if (actualizada) this.ambulanciaActiva.set(actualizada);
  }

  pacientesParaAmbulancia(): Atencion[] {
    return this.emergency.atenciones().filter(a =>
      a.estado === 'TRASLADO_AMBULANCIA' || a.estado === 'EN_AMBULANCIA'
    );
  }

  seleccionarCaso(item: Atencion) {
    this.casoSeleccionado = item;
    this.horaActual = horaActual24h(false);
    const numSecuencia = item.codigo.replace(/[^0-9]/g, '').slice(0, 4).padStart(4, '0') || '0001';
    this.hojaAtencionNumero = item.hojaAtencionNumero || `MSP-002-2026-${numSecuencia}`;
    this.glasgowOcular.set(item.signosVitales?.glasgowOcular || 4);
    this.glasgowVerbal.set(item.signosVitales?.glasgowVerbal || 5);
    this.glasgowMotora.set(item.signosVitales?.glasgowMotora || 6);
    this.pupilasSeleccionadas = item.signosVitales?.pupilas || 'Isocóricas normorreactivas (2mm)';
    this.alergiasAntecedentes = item.alergiasAntecedentes || 'Sin alergias medicamentosas conocidas';
    this.tieneTrazo = false;
  }

  confirmarRecepcionEnAmbulancia(item: Atencion) {
    this.emergency.recibirEnAmbulancia(item.id, this.ambulanciaActiva().id);
    this.cambiarEstadoUnidad('EN_TRASLADO');
    this.seleccionarCaso(item);
  }

  iniciarTrazo(ev: PointerEvent) {
    const canvas = this.firmaCanvas?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    this.dibujando = true;
    this.tieneTrazo = true;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    ctx.strokeStyle = '#07483b';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo((ev.clientX - rect.left) * scaleX, (ev.clientY - rect.top) * scaleY);
  }

  dibujarTrazo(ev: PointerEvent) {
    if (!this.dibujando) return;
    const canvas = this.firmaCanvas?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    ctx.lineTo((ev.clientX - rect.left) * scaleX, (ev.clientY - rect.top) * scaleY);
    ctx.stroke();
  }

  terminarTrazo() {
    this.dibujando = false;
  }

  limpiarFirma() {
    const canvas = this.firmaCanvas?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      this.tieneTrazo = false;
    }
  }

  imprimirHoja002() {
    window.print();
  }

  finalizarCasoAmbulancia() {
    if (!this.casoSeleccionado) return;

    let firmaB64: string | undefined;
    if (this.tieneTrazo && this.firmaCanvas?.nativeElement) {
      try {
        firmaB64 = this.firmaCanvas.nativeElement.toDataURL('image/png');
      } catch {}
    }

    const gCalc = this.glasgowCalculado();
    const signosActualizados: SignosVitales = {
      fc: this.casoSeleccionado.signosVitales?.fc || 84,
      paSistolica: this.casoSeleccionado.signosVitales?.paSistolica || 120,
      paDiastolica: this.casoSeleccionado.signosVitales?.paDiastolica || 80,
      fr: this.casoSeleccionado.signosVitales?.fr || 18,
      spo2: this.casoSeleccionado.signosVitales?.spo2 || 97,
      temperatura: this.casoSeleccionado.signosVitales?.temperatura || 36.6,
      glasgow: gCalc.total,
      glasgowOcular: this.glasgowOcular(),
      glasgowVerbal: this.glasgowVerbal(),
      glasgowMotora: this.glasgowMotora(),
      pupilas: this.pupilasSeleccionadas
    };

    this.emergency.finalizarEnAmbulancia(
      this.casoSeleccionado.id,
      this.tipoResolucion,
      this.hojaAtencionNumero,
      this.casaSaludDestino,
      this.medicoReceptorHospital,
      this.observacionesEntrega,
      {
        signosVitales: signosActualizados,
        alergiasAntecedentes: this.alergiasAntecedentes,
        firmaMedicoBase64: firmaB64
      }
    );
    this.cambiarEstadoUnidad('DISPONIBLE');
    this.casoSeleccionado = null;
  }
}
