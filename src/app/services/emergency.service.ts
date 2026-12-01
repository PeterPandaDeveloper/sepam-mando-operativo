import { Injectable, signal, computed, inject, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import {
  Atencion,
  Sector,
  Paramedico,
  EventoOperativo,
  TriageColor,
  MotivoAtencion,
  MedioTraslado,
  CondicionAparente,
  SignosVitales,
  ACV,
  Ambulancia,
  SuperUsuario,
  UsuarioSesion,
  LogAuditoria
} from '../models/emergency.model';
import { CustomizerService } from './customizer.service';
import { OfflineQueueService } from './offline-queue.service';
import { RealtimeStreamService } from './realtime-stream.service';
import { resolveApiBaseUrl, buildSepamHeaders, horaActual24h, fechaActualDMY } from './api-config.util';

@Injectable({
  providedIn: 'root'
})
export class EmergencyService implements OnDestroy {
  private http = inject(HttpClient);
  private customizer = inject(CustomizerService);
  private offlineQueue = inject(OfflineQueueService);
  private realtime = inject(RealtimeStreamService);

  private intervaloRespaldo: any = null;
  private syncEnProgreso = false;
  private streamSub?: Subscription;

  private get baseUrl(): string {
    return resolveApiBaseUrl();
  }

  logsAuditoria = signal<LogAuditoria[]>([]);

  // 3 Super Usuarios Maestros (sin contraseñas en texto plano en cliente; la autenticación es PBKDF2 en servidor)
  superUsuarios = signal<SuperUsuario[]>([
    {
      id: 'su-1',
      nombre: 'admin1 (Administrador General SEPAM)',
      usuario: 'admin1',
      rol: 'SUPER_ADMIN',
      telefono: '0990001122',
      email: 'admin1@sepamecuador.com'
    },
    {
      id: 'su-2',
      nombre: 'Pedro Zavala (Director de Operaciones)',
      usuario: 'pedro.zavala',
      rol: 'JEFE_OPERACIONES',
      telefono: '0993334455',
      email: 'pedro.zavala@sepamecuador.com'
    },
    {
      id: 'su-3',
      nombre: 'Sebastian Zavala (Director Médico)',
      usuario: 'sebastian.zavala',
      rol: 'DIRECTOR_MEDICO',
      telefono: '0995556677',
      email: 'sebastian.zavala@sepamecuador.com'
    }
  ]);

  usuarioSesion = signal<UsuarioSesion>({
    id: 'invitado',
    nombre: 'Invitado (Acceso Público)',
    usuario: 'invitado',
    rol: 'INVITADO'
  });

  esSuperUsuario = computed(() => {
    const u = this.usuarioSesion();
    return 'rol' in u && ['SUPER_ADMIN', 'DIRECTOR_MEDICO', 'JEFE_OPERACIONES'].includes(u.rol as string);
  });

  esInvitado = computed(() => this.usuarioSesion().rol === 'INVITADO');

  // Evento activo + Historial Multi-Evento
  evento = signal<EventoOperativo>({
    id: 'evt-001',
    nombre: 'OPERATIVO MASIVO SEPAM',
    tipo: 'Evento de Concentración Masiva',
    ciudad: 'QUITO',
    lugar: 'Estadio Olímpico Atahualpa / Explanada',
    fecha: '30 de septiembre de 2026',
    horario: '16:00 - 23:30',
    riesgo: 'Alto',
    aforoEstimado: 28000,
    estado: 'ACTIVO'
  });

  historialEventos = signal<EventoOperativo[]>([]);

  sectoresBase = signal<Sector[]>([
    { id: 'sec-a', codigo: 'ZONA A', nombre: 'ZONA A - GRADAS', capacidadPersonal: 5, personalAsignado: [], totalAtenciones: 0, alertasActivas: 0 },
    { id: 'sec-b', codigo: 'ZONA B', nombre: 'ZONA B - PUERTA Y ACCESOS', capacidadPersonal: 4, personalAsignado: [], totalAtenciones: 0, alertasActivas: 0 },
    { id: 'sec-c', codigo: 'ZONA C', nombre: 'ZONA C - ESCENARIO Y FOSO', capacidadPersonal: 6, personalAsignado: [], totalAtenciones: 0, alertasActivas: 0 },
    { id: 'sec-d', codigo: 'ZONA D', nombre: 'ZONA D - GENERAL Y CANCHA', capacidadPersonal: 5, personalAsignado: [], totalAtenciones: 0, alertasActivas: 0 }
  ]);

  acvs = signal<ACV[]>([
    {
      id: 'acv-1',
      codigo: 'ACV-1',
      nombre: 'ACV 1 - TRIBUNA NORTE (PMA Principal)',
      ubicacion: 'Túnel Norte, Puerta 3',
      encargado: 'Dr. Josué Andrés (Médico)',
      capacidadCamillas: 8,
      activo: true
    },
    {
      id: 'acv-2',
      codigo: 'ACV-2',
      nombre: 'ACV 2 - GENERAL SUR (PMA Secundario)',
      ubicacion: 'Explanada Sur, Vía Perimetral',
      encargado: 'Lcdo. Marcos Cevallos (Paramédico Avanzado)',
      capacidadCamillas: 6,
      activo: true
    }
  ]);

  ambulancias = signal<Ambulancia[]>([
    {
      id: 'amb-1',
      codigo: 'ALFA-01',
      placa: 'PBA-4501',
      tipo: 'Soporte Vital Avanzado',
      paramedicoResponsable: 'Paramed. Carlos Mendoza',
      conductor: 'Sgto. Byron Toapanta',
      estado: 'DISPONIBLE',
      activo: true
    },
    {
      id: 'amb-2',
      codigo: 'BRAVO-02',
      placa: 'PBA-8922',
      tipo: 'Soporte Vital Básico',
      paramedicoResponsable: 'Paramed. Diana Morales',
      conductor: 'Cabo Luis Villacís',
      estado: 'DISPONIBLE',
      activo: true
    }
  ]);

  personal = signal<Paramedico[]>([
    { id: 'param-1', nombre: 'Zuleyka Lara', usuario: 'param01', passwordTemporal: '••••••••', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-b', sectorNombre: 'ZONA B - PUERTA Y ACCESOS', estado: 'DISPONIBLE', telefono: '0991112201', activo: true },
    { id: 'param-2', nombre: 'Aldahir Lara', usuario: 'param02', passwordTemporal: '••••••••', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-a', sectorNombre: 'ZONA A - GRADAS', estado: 'DISPONIBLE', telefono: '0991112202', activo: true },
    { id: 'param-3', nombre: 'Carlos Mendoza', usuario: 'param03', passwordTemporal: '••••••••', rol: 'PARAMEDICO_AMBULANCIA', sectorActualId: 'sec-c', sectorNombre: 'ZONA C - ESCENARIO Y FOSO', estado: 'DISPONIBLE', telefono: '0991112203', activo: true },
    { id: 'param-4', nombre: 'Diana Morales', usuario: 'param04', passwordTemporal: '••••••••', rol: 'PARAMEDICO_AMBULANCIA', sectorActualId: 'sec-c', sectorNombre: 'ZONA C - ESCENARIO Y FOSO', estado: 'DISPONIBLE', telefono: '0991112204', activo: true },
    { id: 'param-5', nombre: 'Bryan Cajas', usuario: 'param05', passwordTemporal: '••••••••', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-a', sectorNombre: 'ZONA A - GRADAS', estado: 'DISPONIBLE', telefono: '0991112205', activo: true }
  ]);

  paramedicoActivo = signal<Paramedico>(this.personal()[0]);
  atenciones = signal<Atencion[]>([]);
  notificacionActiva = signal<{ mensaje: string; tipo: 'info' | 'alerta' | 'exito' } | null>(null);

  // Exponer conteo reactivo desde el servicio cohesivo OfflineQueueService
  pendientesOffline = this.offlineQueue.pendientes;

  personalOperativoTotal = computed(() => this.personal().filter(p => p.activo).length);
  personalDisponible = computed(() => this.personal().filter(p => p.activo && p.estado === 'DISPONIBLE').length);
  personalEnAtencion = computed(() => this.personal().filter(p => p.activo && p.estado === 'EN_ATENCION').length);

  atencionesActivas = computed(() =>
    this.atenciones().filter(a =>
      a.estado !== 'ALTA_ACV' &&
      a.estado !== 'ALTA_IN_SITU' &&
      a.estado !== 'ALTA_AMBULANCIA' &&
      a.estado !== 'TRASLADO_HOSPITALARIO'
    ).length
  );

  trasladosActivosACV = computed(() =>
    this.atenciones().filter(a => a.estado === 'TRASLADO_AL_ACV' || a.estado === 'PENDIENTE_TRIAGE').length
  );

  pacientesEnAmbulancia = computed(() =>
    this.atenciones().filter(a => a.estado === 'EN_AMBULANCIA' || a.estado === 'TRASLADO_AMBULANCIA')
  );

  sectores = computed<Sector[]>(() => {
    const atencionesActuales = this.atenciones();
    const personalActual = this.personal();
    return this.sectoresBase().map(sec => {
      const atencionesSector = atencionesActuales.filter(a =>
        a.sectorId === sec.id ||
        (a.sectorNombre && a.sectorNombre.toLowerCase().includes(sec.codigo.toLowerCase()))
      );

      const brigadistasSector = personalActual
        .filter(p => p.activo && p.sectorActualId === sec.id)
        .map(p => p.id);

      const alertasActivas = atencionesSector.filter(a =>
        (a.triage === 'ROJO' || a.triage === 'AMARILLO') &&
        a.estado !== 'ALTA_ACV' &&
        a.estado !== 'ALTA_IN_SITU' &&
        a.estado !== 'ALTA_AMBULANCIA' &&
        a.estado !== 'TRASLADO_HOSPITALARIO'
      ).length;

      return {
        ...sec,
        personalAsignado: brigadistasSector,
        totalAtenciones: atencionesSector.length,
        alertasActivas
      };
    });
  });

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const cachedAtenciones = localStorage.getItem('sepam_cached_atenciones');
        if (cachedAtenciones) {
          this.atenciones.set(JSON.parse(cachedAtenciones));
        }

        const savedParamId = localStorage.getItem('sepam_active_param_id');
        if (savedParamId) {
          const found = this.personal().find(p => p.id === savedParamId);
          if (found) this.paramedicoActivo.set(found);
        }
      } catch {}

      window.addEventListener('online', () => {
        this.sincronizarColaOffline();
        this.sincronizarTodoDesdeBackend();
      });
    }

    // Suscribirse al bus de eventos en tiempo real SSE (<20ms)
    this.streamSub = this.realtime.eventos$.subscribe(ev => {
      if (ev.event === 'atencion_actualizada' || ev.event === 'atenciones_reiniciadas') {
        if (ev.event === 'atenciones_reiniciadas') {
          this.atenciones.set([]);
          this.persistirCacheLocalAtenciones([]);
        }
        this.cargarAtencionesDesdeBackend();
        this.cargarHistorialEventos();
        this.cargarLogsDesdeBackend();
      } else if (ev.event === 'evento_cambiado') {
        this.cargarEventoDesdeBackend();
        this.cargarHistorialEventos();
        this.cargarAtencionesDesdeBackend();
        this.cargarLogsDesdeBackend();
      } else if (ev.event === 'recursos_actualizados') {
        this.cargarRecursosDesdeBackend();
      } else if (ev.event === 'brigadista_enrolado' && ev.data) {
        this.cargarRecursosDesdeBackend();
        this.cargarLogsDesdeBackend();
        this.playTacticalAlertTone(920, 0.15);
        this.mostrarNotificacion(
          `📲 Brigadista ${ev.data.nombre || ''} enlazado en ${ev.data.sectorNombre || 'terreno'}`,
          'exito'
        );
      } else if (ev.event === 'config_ui_actualizada') {
        this.customizer.cargarDesdeServidor();
      }
    });

    this.iniciarSincronizacionBackend();
  }

  ngOnDestroy() {
    this.streamSub?.unsubscribe();
    if (this.intervaloRespaldo) {
      clearInterval(this.intervaloRespaldo);
      this.intervaloRespaldo = null;
    }
  }

  // ==================== AUTENTICACIÓN CRIPTOGRÁFICA INDIVIDUAL ====================

  autenticarUsuarioBackend(usuario: string, password: string) {
    return this.http.post<{
      autenticado: boolean;
      token: string;
      tipo: 'SUPER_USUARIO' | 'PARAMEDICO';
      usuario: any;
    }>(`${this.baseUrl}/api/auth/login`, { usuario, password });
  }

  // ==================== MAPEO Y PERSISTENCIA BACKEND ====================

  private mapearAtencionABackend(a: Atencion) {
    const fecha = fechaActualDMY();
    const timestamp = a.horaInicio || horaActual24h(true);

    let derivacion = 'ALTA';
    if (
      a.estado === 'TRASLADO_HOSPITALARIO' ||
      a.estado === 'EN_AMBULANCIA' ||
      a.estado === 'TRASLADO_AMBULANCIA' ||
      a.resolucionAmbulancia === 'TRASLADO_HOSPITAL'
    ) {
      derivacion = 'AMBULANCIA';
    } else if (
      a.acvDestinoId ||
      a.estado === 'TRASLADO_AL_ACV' ||
      a.estado === 'PENDIENTE_TRIAGE' ||
      a.estado === 'EN_CONSULTA' ||
      a.estado === 'EN_SALA_ESPERA' ||
      a.estado === 'OBSERVACION'
    ) {
      derivacion = 'ACV';
    }

    return {
      id: a.id,
      codigo: a.codigo || a.id,
      evento_id: a.eventoId || this.evento().id,
      timestamp,
      fecha,
      sector_id: a.sectorId || '',
      sector_nombre: a.sectorNombre || '',
      paramedico_id: a.paramedicoId || '',
      paramedico_nombre: a.paramedicoNombre || '',
      triage_color: a.triage || 'VERDE',
      paciente_nombre: (a.nombresPaciente || a.apellidosPaciente)
        ? `${a.nombresPaciente || ''} ${a.apellidosPaciente || ''}`.trim()
        : 'No identificado',
      paciente_edad: a.edadPaciente || 0,
      paciente_genero: a.generoPaciente || 'M',
      motivo: a.motivo || 'Malestar general',
      derivacion,
      ambulancia_codigo: a.ambulanciaCodigo || '',
      hospital: a.casaSaludDestino || '',
      detalles: {
        cedula: a.cedula,
        nombresPaciente: a.nombresPaciente,
        apellidosPaciente: a.apellidosPaciente,
        edadPaciente: a.edadPaciente,
        generoPaciente: a.generoPaciente,
        alergiasAntecedentes: a.alergiasAntecedentes,
        medicamentosInSitu: a.medicamentosInSitu,
        motivoDetalle: a.motivoDetalle,
        ubicacionEspecifica: a.ubicacionEspecifica,
        estado: a.estado,
        acvDestinoId: a.acvDestinoId,
        acvDestinoNombre: a.acvDestinoNombre,
        medioTraslado: a.medioTraslado,
        condicionAparente: a.condicionAparente,
        observacionesTraslado: a.observacionesTraslado,
        horaInicioTraslado: a.horaInicioTraslado,
        horaLlegadaACV: a.horaLlegadaACV,
        triageHora: a.triageHora,
        triageEvaluador: a.triageEvaluador,
        criterioStart: a.criterioStart,
        medicoAsignado: a.medicoAsignado,
        signosVitales: a.signosVitales,
        anamnesis: a.anamnesis,
        examenFisico: a.examenFisico,
        diagnostico: a.diagnostico,
        tratamiento: a.tratamiento,
        resolucionACV: a.resolucionACV,
        horaResolucionACV: a.horaResolucionACV,
        ambulanciaId: a.ambulanciaId,
        paramedicoAmbulancia: a.paramedicoAmbulancia,
        horaDespachoAmbulancia: a.horaDespachoAmbulancia,
        horaLlegadaAmbulancia: a.horaLlegadaAmbulancia,
        resolucionAmbulancia: a.resolucionAmbulancia,
        hojaAtencionNumero: a.hojaAtencionNumero,
        medicoReceptorHospital: a.medicoReceptorHospital,
        firmaMedicoBase64: a.firmaMedicoBase64,
        observacionesAmbulancia: a.observacionesAmbulancia,
        horaEntregaHospital: a.horaEntregaHospital
      }
    };
  }

  private mapearBackendAAtencion(row: any): Atencion {
    const d = row.detalles || {};
    const estadoInferido = d.estado || (
      row.derivacion === 'AMBULANCIA'
        ? (row.hospital ? 'TRASLADO_HOSPITALARIO' : 'TRASLADO_AMBULANCIA')
        : row.derivacion === 'ACV'
          ? 'PENDIENTE_TRIAGE'
          : 'ALTA_IN_SITU'
    );

    let signosNormalizados: SignosVitales | undefined = d.signosVitales;
    if (!signosNormalizados && d.fc) {
      const partesPa = typeof d.pa === 'string' ? d.pa.split('/') : ['120', '80'];
      signosNormalizados = {
        fc: Number(d.fc) || 80,
        paSistolica: Number(partesPa[0]) || 120,
        paDiastolica: Number(partesPa[1]) || 80,
        fr: Number(d.fr) || 16,
        spo2: Number(d.sao2 || d.spo2) || 98,
        temperatura: Number(d.temperatura) || 36.6,
        glasgow: Number(d.glasgow) || 15
      };
    }

    return {
      id: row.id || row.codigo,
      codigo: row.codigo,
      eventoId: row.evento_id || this.evento().id,
      version: row.version || 1,
      sectorId: row.sector_id || d.sectorId || 'sec-a',
      sectorNombre: row.sector_nombre || d.sectorNombre || 'ZONA GENERAL',
      ubicacionEspecifica: d.ubicacionEspecifica || d.ubicacion || row.sector_nombre || 'En terreno',
      paramedicoId: row.paramedico_id || d.paramedicoId || 'param-1',
      paramedicoNombre: row.paramedico_nombre || d.paramedicoNombre || 'Brigadista',
      motivo: (row.motivo as MotivoAtencion) || 'Malestar general',
      motivoDetalle: d.motivoDetalle || row.motivo,
      estado: estadoInferido,
      horaInicio: row.timestamp || '16:00',
      cedula: d.cedula,
      nombresPaciente: d.nombresPaciente || (row.paciente_nombre !== 'No identificado' ? row.paciente_nombre : undefined),
      apellidosPaciente: d.apellidosPaciente,
      edadPaciente: row.paciente_edad || d.edadPaciente,
      generoPaciente: row.paciente_genero || d.generoPaciente || 'M',
      alergiasAntecedentes: d.alergiasAntecedentes,
      medicamentosInSitu: d.medicamentosInSitu || d.medicacion || d.tratamiento || d.curacion || d.inmovilizacion,
      destinoInicial: d.destinoInicial,
      acvDestinoId: d.acvDestinoId,
      acvDestinoNombre: d.acvDestinoNombre,
      medioTraslado: d.medioTraslado,
      condicionAparente: d.condicionAparente,
      observacionesTraslado: d.observacionesTraslado,
      horaInicioTraslado: d.horaInicioTraslado,
      horaLlegadaACV: d.horaLlegadaACV,
      triage: (row.triage_color as TriageColor) || d.triage,
      triageHora: d.triageHora || row.timestamp,
      triageEvaluador: d.triageEvaluador,
      criterioStart: d.criterioStart,
      medicoAsignado: d.medicoAsignado,
      signosVitales: signosNormalizados,
      anamnesis: d.anamnesis,
      examenFisico: d.examenFisico,
      diagnostico: d.diagnostico,
      tratamiento: d.tratamiento,
      resolucionACV: d.resolucionACV,
      horaResolucionACV: d.horaResolucionACV,
      ambulanciaId: d.ambulanciaId,
      ambulanciaCodigo: row.ambulancia_codigo || d.ambulanciaCodigo,
      paramedicoAmbulancia: d.paramedicoAmbulancia,
      horaDespachoAmbulancia: d.horaDespachoAmbulancia,
      horaLlegadaAmbulancia: d.horaLlegadaAmbulancia,
      resolucionAmbulancia: d.resolucionAmbulancia,
      hojaAtencionNumero: d.hojaAtencionNumero,
      casaSaludDestino: row.hospital || d.casaSaludDestino,
      medicoReceptorHospital: d.medicoReceptorHospital,
      firmaMedicoBase64: d.firmaMedicoBase64,
      horaEntregaHospital: d.horaEntregaHospital,
      observacionesAmbulancia: d.observacionesAmbulancia
    };
  }

  private persistirCacheLocalAtenciones(lista: Atencion[]) {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('sepam_cached_atenciones', JSON.stringify(lista));
    } catch {}
  }

  guardarAtencionEnBackend(atencion: Atencion) {
    this.persistirCacheLocalAtenciones(this.atenciones());
    const payload = this.mapearAtencionABackend(atencion);
    this.http.post(`${this.baseUrl}/api/atenciones`, payload).subscribe({
      next: () => {
        this.sincronizarColaOffline();
      },
      error: () => {
        this.offlineQueue.encolar(payload);
      }
    });
  }

  sincronizarColaOffline() {
    this.offlineQueue.sincronizar(item => this.http.post(`${this.baseUrl}/api/atenciones`, item));
  }

  guardarLogEnBackend(log: LogAuditoria) {
    const payload = {
      id: log.id,
      timestamp: log.timestamp,
      fecha: log.fecha,
      usuario: log.usuario,
      nombre_usuario: log.nombreUsuario,
      rol: log.rol,
      accion: log.accion,
      detalles: log.detalles,
      dispositivo: log.dispositivo
    };
    this.http.post(`${this.baseUrl}/api/logs`, payload).subscribe({ error: () => {} });
  }

  // ==================== GESTIÓN MULTIEVENTO CON HISTORIAL AISLADO ====================

  private mapearFilaEvento(row: any): EventoOperativo {
    return {
      id: row.id || 'evt-001',
      nombre: row.nombre,
      tipo: row.tipo || 'Evento Masivo',
      ciudad: row.ciudad || 'QUITO',
      lugar: row.lugar || '',
      fecha: row.fecha || '',
      horario: row.horario || '',
      riesgo: (row.riesgo as EventoOperativo['riesgo']) || 'Alto',
      aforoEstimado: Number(row.aforo_estimado) || 10000,
      estado: row.estado || 'ACTIVO',
      totalAtenciones: Number(row.total_atenciones || 0),
      totalRojos: Number(row.total_rojos || 0)
    };
  }

  cargarEventoDesdeBackend() {
    this.http.get<any>(`${this.baseUrl}/api/evento`).subscribe({
      next: (row) => {
        if (row && row.nombre) {
          const ev = this.mapearFilaEvento(row);
          this.evento.set(ev);
          this.customizer.sincronizarTextosConEvento(ev);
        }
      },
      error: () => {}
    });
  }

  cargarHistorialEventos() {
    this.http.get<any[]>(`${this.baseUrl}/api/eventos`).subscribe({
      next: (rows) => {
        if (Array.isArray(rows)) {
          this.historialEventos.set(rows.map(r => this.mapearFilaEvento(r)));
        }
      },
      error: () => {}
    });
  }

  crearNuevoOperativo(datos: Omit<EventoOperativo, 'id' | 'estado' | 'totalAtenciones' | 'totalRojos'>) {
    const payload = {
      nombre: datos.nombre,
      tipo: datos.tipo || 'Evento Masivo',
      ciudad: datos.ciudad,
      lugar: datos.lugar,
      fecha: datos.fecha,
      horario: datos.horario,
      riesgo: datos.riesgo,
      aforo_estimado: datos.aforoEstimado,
      activar: true
    };
    this.http.post<any>(`${this.baseUrl}/api/eventos`, payload, { headers: buildSepamHeaders() }).subscribe({
      next: (res) => {
        if (res?.evento) {
          const ev = this.mapearFilaEvento(res.evento);
          this.evento.set(ev);
          this.customizer.sincronizarTextosConEvento(ev);
          this.atenciones.set([]);
          this.persistirCacheLocalAtenciones([]);
          this.cargarHistorialEventos();
          this.cargarRecursosDesdeBackend();
          this.mostrarNotificacion(`Nuevo operativo "${ev.nombre}" creado y activado (anterior archivado)`, 'exito');
        }
      },
      error: () => this.mostrarNotificacion('Error al crear nuevo operativo', 'alerta')
    });
  }

  activarOperativoExistente(eventoId: string) {
    this.http.post<any>(`${this.baseUrl}/api/eventos/${eventoId}/activar`, {}, { headers: buildSepamHeaders() }).subscribe({
      next: (res) => {
        if (res?.evento) {
          const ev = this.mapearFilaEvento(res.evento);
          this.evento.set(ev);
          this.customizer.sincronizarTextosConEvento(ev);
          this.cargarHistorialEventos();
          this.cargarAtencionesDesdeBackend();
          this.mostrarNotificacion(`Operativo cambiado a: ${ev.nombre}`, 'info');
        }
      },
      error: () => this.mostrarNotificacion('No se pudo activar el evento seleccionado', 'alerta')
    });
  }

  cargarRecursosDesdeBackend() {
    this.http.get<any>(`${this.baseUrl}/api/recursos`).subscribe({
      next: (res) => {
        if (!res) return;
        if (Array.isArray(res.sectores) && res.sectores.length > 0) {
          this.sectoresBase.set(
            res.sectores.map((s: any) => ({
              id: s.id,
              codigo: s.codigo,
              nombre: s.nombre,
              capacidadPersonal: s.capacidadPersonal || 4,
              personalAsignado: [],
              totalAtenciones: 0,
              alertasActivas: 0
            }))
          );
        }
        if (Array.isArray(res.acvs) && res.acvs.length > 0) {
          this.acvs.set(res.acvs);
        }
        if (Array.isArray(res.ambulancias) && res.ambulancias.length > 0) {
          this.ambulancias.set(res.ambulancias);
        }
        if (Array.isArray(res.personal) && res.personal.length > 0) {
          this.personal.set(res.personal);
          const actual = this.paramedicoActivo();
          const actualizado = res.personal.find((p: Paramedico) => p.id === actual.id) || res.personal[0];
          if (actualizado) {
            this.paramedicoActivo.set(actualizado);
          }
        }
      },
      error: () => {}
    });
  }

  cargarAtencionesDesdeBackend() {
    if (this.syncEnProgreso) return;
    this.syncEnProgreso = true;
    this.sincronizarColaOffline();

    this.http.get<any[]>(`${this.baseUrl}/api/atenciones`).subscribe({
      next: (rows) => {
        this.syncEnProgreso = false;
        if (Array.isArray(rows)) {
          const atencionesRemotas = rows.map(r => this.mapearBackendAAtencion(r));
          const idsPendientes = this.offlineQueue.obtenerIdsPendientes();
          const pendientesLocales = this.atenciones().filter(
            loc => idsPendientes.has(loc.id) && !atencionesRemotas.some(r => r.id === loc.id)
          );
          const consolidado = [...pendientesLocales, ...atencionesRemotas];
          this.atenciones.set(consolidado);
          this.persistirCacheLocalAtenciones(consolidado);
        }
      },
      error: () => {
        this.syncEnProgreso = false;
      }
    });
  }

  sincronizarTodoDesdeBackend() {
    this.cargarEventoDesdeBackend();
    this.cargarHistorialEventos();
    this.cargarRecursosDesdeBackend();
    this.cargarAtencionesDesdeBackend();
    this.cargarLogsDesdeBackend();
  }

  iniciarSincronizacionBackend() {
    if (typeof window === 'undefined') return;
    this.sincronizarTodoDesdeBackend();
    if (this.intervaloRespaldo) clearInterval(this.intervaloRespaldo);
    // Con SSE conectado solo hace reconciliación ligera cada 15s; sin SSE hace fallback cada 5s
    this.intervaloRespaldo = setInterval(() => {
      if (!this.realtime.conectadoSSE()) {
        this.cargarAtencionesDesdeBackend();
        this.cargarRecursosDesdeBackend();
      }
    }, 5000);
  }

  reiniciarAtencionesOperativo() {
    this.http.delete(`${this.baseUrl}/api/atenciones/reiniciar-operativo`, { headers: buildSepamHeaders() }).subscribe({
      next: () => {
        this.atenciones.set([]);
        this.persistirCacheLocalAtenciones([]);
        this.cargarHistorialEventos();
        this.mostrarNotificacion('Fichas del operativo actual limpiadas', 'exito');
      },
      error: () => {
        this.mostrarNotificacion('Error al reiniciar atenciones en servidor', 'alerta');
      }
    });
  }

  playTacticalAlertTone(freq: number = 880, duration: number = 0.15) {
    try {
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch {}
  }

  // ==================== CRUD PERSISTENTE DE SUPER USUARIO ====================

  agregarParamedico(nuevo: Omit<Paramedico, 'id'>) {
    const id = `param-${Date.now().toString(36)}`;
    const p: Paramedico = { ...nuevo, id };
    this.personal.update(list => [...list, { ...p, passwordTemporal: '••••••••' }]);
    this.http.post(`${this.baseUrl}/api/personal`, p, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Brigadista ${p.nombre} cifrado y guardado (${p.usuario})`, 'exito');
  }

  editarParamedico(id: string, cambios: Partial<Paramedico>) {
    let payloadEnvio: Paramedico | undefined;
    this.personal.update(list =>
      list.map(p => {
        if (p.id === id) {
          payloadEnvio = { ...p, ...cambios };
          return { ...payloadEnvio, passwordTemporal: '••••••••' };
        }
        return p;
      })
    );
    if (payloadEnvio) {
      this.http.post(`${this.baseUrl}/api/personal`, payloadEnvio, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    }
    this.mostrarNotificacion('Brigadista actualizado correctamente', 'info');
  }

  eliminarParamedico(id: string) {
    this.personal.update(list => list.filter(p => p.id !== id));
    this.http.delete(`${this.baseUrl}/api/personal/${id}`, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion('Brigadista eliminado del sistema', 'alerta');
  }

  agregarSector(nuevo: Omit<Sector, 'id' | 'personalAsignado' | 'totalAtenciones' | 'alertasActivas'>) {
    const id = `sec-${Date.now().toString(36)}`;
    const sec: Sector = { ...nuevo, id, personalAsignado: [], totalAtenciones: 0, alertasActivas: 0 };
    this.sectoresBase.update(list => [...list, sec]);
    this.http.post(
      `${this.baseUrl}/api/sectores`,
      { id: sec.id, codigo: sec.codigo, nombre: sec.nombre, capacidadPersonal: sec.capacidadPersonal },
      { headers: buildSepamHeaders() }
    ).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Sector ${sec.nombre} añadido`, 'exito');
  }

  editarSector(id: string, cambios: Partial<Sector>) {
    let actualizado: Sector | undefined;
    this.sectoresBase.update(list =>
      list.map(s => {
        if (s.id === id) {
          actualizado = { ...s, ...cambios };
          return actualizado;
        }
        return s;
      })
    );
    if (actualizado) {
      this.http.post(
        `${this.baseUrl}/api/sectores`,
        { id: actualizado.id, codigo: actualizado.codigo, nombre: actualizado.nombre, capacidadPersonal: actualizado.capacidadPersonal },
        { headers: buildSepamHeaders() }
      ).subscribe({ error: () => {} });
    }
    this.mostrarNotificacion('Sector operativo modificado exitosamente', 'info');
  }

  eliminarSector(id: string) {
    this.sectoresBase.update(list => list.filter(s => s.id !== id));
    this.http.delete(`${this.baseUrl}/api/sectores/${id}`, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion('Sector eliminado', 'alerta');
  }

  agregarACV(nuevo: Omit<ACV, 'id'>) {
    const id = `acv-${Date.now().toString(36)}`;
    const item: ACV = { ...nuevo, id };
    this.acvs.update(list => [...list, item]);
    this.http.post(`${this.baseUrl}/api/acvs`, item, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Puesto Médico ${item.nombre} registrado`, 'exito');
  }

  editarACV(id: string, cambios: Partial<ACV>) {
    let actualizado: ACV | undefined;
    this.acvs.update(list =>
      list.map(a => {
        if (a.id === id) {
          actualizado = { ...a, ...cambios };
          return actualizado;
        }
        return a;
      })
    );
    if (actualizado) {
      this.http.post(`${this.baseUrl}/api/acvs`, actualizado, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    }
    this.mostrarNotificacion('Puesto Médico (ACV) actualizado', 'info');
  }

  eliminarACV(id: string) {
    this.acvs.update(list => list.filter(a => a.id !== id));
    this.http.delete(`${this.baseUrl}/api/acvs/${id}`, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion('Puesto ACV eliminado', 'alerta');
  }

  agregarAmbulancia(nuevo: Omit<Ambulancia, 'id'>) {
    const id = `amb-${Date.now().toString(36)}`;
    const item: Ambulancia = { ...nuevo, id };
    this.ambulancias.update(list => [...list, item]);
    this.http.post(`${this.baseUrl}/api/ambulancias`, item, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Ambulancia ${item.codigo} registrada`, 'exito');
  }

  editarAmbulancia(id: string, cambios: Partial<Ambulancia>) {
    let actualizado: Ambulancia | undefined;
    this.ambulancias.update(list =>
      list.map(amb => {
        if (amb.id === id) {
          actualizado = { ...amb, ...cambios };
          return actualizado;
        }
        return amb;
      })
    );
    if (actualizado) {
      this.http.post(`${this.baseUrl}/api/ambulancias`, actualizado, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    }
    this.mostrarNotificacion('Unidad de ambulancia actualizada', 'info');
  }

  eliminarAmbulancia(id: string) {
    this.ambulancias.update(list => list.filter(a => a.id !== id));
    this.http.delete(`${this.baseUrl}/api/ambulancias/${id}`, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion('Ambulancia eliminada', 'alerta');
  }

  importarParamedicos(lista: Paramedico[]) {
    this.personal.update(prev => [...prev, ...lista.map(p => ({ ...p, passwordTemporal: '••••••••' }))]);
    this.http.post(`${this.baseUrl}/api/personal/lote`, lista, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Se importaron ${lista.length} brigadistas cifrados al servidor`, 'exito');
  }

  importarAmbulancias(lista: Ambulancia[]) {
    this.ambulancias.update(prev => [...prev, ...lista]);
    this.http.post(`${this.baseUrl}/api/ambulancias/lote`, lista, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Se importaron ${lista.length} ambulancias al servidor`, 'exito');
  }

  importarACVs(lista: ACV[]) {
    this.acvs.update(prev => [...prev, ...lista]);
    this.http.post(`${this.baseUrl}/api/acvs/lote`, lista, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Se importaron ${lista.length} áreas ACV al servidor`, 'exito');
  }

  actualizarEvento(datos: Partial<EventoOperativo>) {
    this.evento.update(e => ({ ...e, ...datos }));
    const ev = this.evento();
    this.customizer.sincronizarTextosConEvento(ev);
    const payload = {
      id: ev.id,
      nombre: ev.nombre,
      tipo: ev.tipo,
      ciudad: ev.ciudad,
      lugar: ev.lugar,
      fecha: ev.fecha,
      horario: ev.horario,
      riesgo: ev.riesgo,
      aforo_estimado: ev.aforoEstimado
    };
    this.http.post(`${this.baseUrl}/api/evento`, payload, { headers: buildSepamHeaders() }).subscribe({
      next: () => this.cargarHistorialEventos(),
      error: () => {}
    });
    this.mostrarNotificacion('Datos del operativo actualizados en servidor', 'exito');
  }

  // ==================== FLUJO CLÍNICO CAMPO → ACV → AMBULANCIA ====================

  iniciarAtencion(
    motivo: MotivoAtencion,
    ubicacion: string,
    datosPaciente?: {
      cedula?: string;
      nombres?: string;
      apellidos?: string;
      edad?: number;
      genero?: 'M' | 'F' | 'OTRO';
      medicamentos?: string;
      triageInicial?: TriageColor;
      criterioStart?: string;
    }
  ): Atencion {
    const param = this.paramedicoActivo();
    const count = this.atenciones().length + 1;
    const sufijoUnico = Date.now().toString().slice(-3);
    const numParam = param.usuario.replace(/\D/g, '') || '01';
    const nuevoId = `AT-${count.toString().padStart(2, '0')}-P${numParam}-${sufijoUnico}`;
    const horaFormateada = horaActual24h(true);

    const nuevaAtencion: Atencion = {
      id: nuevoId,
      codigo: nuevoId,
      eventoId: this.evento().id,
      sectorId: param.sectorActualId,
      sectorNombre: param.sectorNombre,
      ubicacionEspecifica: ubicacion || `Sector asignado ${param.sectorNombre}`,
      paramedicoId: param.id,
      paramedicoNombre: param.nombre,
      motivo,
      estado: 'EN_ATENCION',
      horaInicio: horaFormateada,
      triage: datosPaciente?.triageInicial || 'VERDE',
      triageHora: datosPaciente?.triageInicial ? horaFormateada : undefined,
      criterioStart: datosPaciente?.criterioStart,
      cedula: datosPaciente?.cedula,
      nombresPaciente: datosPaciente?.nombres,
      apellidosPaciente: datosPaciente?.apellidos,
      edadPaciente: datosPaciente?.edad,
      generoPaciente: datosPaciente?.genero || 'M',
      medicamentosInSitu: datosPaciente?.medicamentos
    };

    this.actualizarEstadoParamedico(param.id, 'EN_ATENCION', nuevoId);
    this.atenciones.update(list => [nuevaAtencion, ...list]);
    this.guardarAtencionEnBackend(nuevaAtencion);
    this.playTacticalAlertTone(nuevaAtencion.triage === 'ROJO' ? 1150 : 800, 0.22);
    this.mostrarNotificacion(`Nueva atención ${nuevoId} enviada en tiempo real`, 'alerta');

    return nuevaAtencion;
  }

  altaInSitu(atencionId: string, medicamentos: string) {
    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? { ...a, estado: 'ALTA_IN_SITU', medicamentosInSitu: medicamentos || a.medicamentosInSitu }
          : a
      )
    );

    const param = this.paramedicoActivo();
    this.actualizarEstadoParamedico(param.id, 'DISPONIBLE');
    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) this.guardarAtencionEnBackend(act);
    this.mostrarNotificacion(`Atención ${atencionId} resuelta in situ. Alta médica otorgada.`, 'exito');
  }

  iniciarTrasladoACV(
    atencionId: string,
    acvId: string,
    medio: MedioTraslado,
    condicion: CondicionAparente,
    observaciones: string
  ) {
    const acv = this.acvs().find(a => a.id === acvId);
    const hora = horaActual24h(false);

    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              estado: 'TRASLADO_AL_ACV',
              acvDestinoId: acvId,
              acvDestinoNombre: acv?.nombre || 'ACV',
              medioTraslado: medio,
              condicionAparente: condicion,
              observacionesTraslado: observaciones,
              horaInicioTraslado: hora
            }
          : a
      )
    );

    const param = this.paramedicoActivo();
    this.actualizarEstadoParamedico(param.id, 'EN_TRASLADO', atencionId);
    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) this.guardarAtencionEnBackend(act);
    this.playTacticalAlertTone(650, 0.2);
    this.mostrarNotificacion(`Traslado iniciado para ${atencionId} hacia ${acv?.codigo || 'ACV'}`, 'info');
  }

  recibirEnACV(
    atencionId: string,
    datos?: { cedula?: string; nombres?: string; apellidos?: string; edad?: number; genero?: 'M' | 'F' | 'OTRO'; medicamentos?: string }
  ) {
    const hora = horaActual24h(false);

    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              estado: 'PENDIENTE_TRIAGE',
              horaLlegadaACV: hora,
              cedula: datos?.cedula || a.cedula,
              nombresPaciente: datos?.nombres || a.nombresPaciente,
              apellidosPaciente: datos?.apellidos || a.apellidosPaciente,
              edadPaciente: datos?.edad || a.edadPaciente,
              generoPaciente: datos?.genero || a.generoPaciente,
              medicamentosInSitu: datos?.medicamentos || a.medicamentosInSitu
            }
          : a
      )
    );

    const atencion = this.atenciones().find(a => a.id === atencionId);
    if (atencion) {
      this.actualizarEstadoParamedico(atencion.paramedicoId, 'DISPONIBLE');
      this.guardarAtencionEnBackend(atencion);
    }

    this.playTacticalAlertTone(900, 0.1);
    this.mostrarNotificacion(`Paciente ${atencionId} recibido en ACV. Listo para Triage START.`, 'info');
  }

  clasificarTriage(atencionId: string, color: TriageColor, evaluador: string, criterioStart?: string) {
    const hora = horaActual24h(false);

    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              triage: color,
              triageHora: hora,
              triageEvaluador: evaluador,
              criterioStart: criterioStart || a.criterioStart,
              estado: 'EN_SALA_ESPERA'
            }
          : a
      )
    );

    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) {
      this.guardarAtencionEnBackend(act);
    }

    this.playTacticalAlertTone(color === 'ROJO' ? 1200 : 700, 0.25);
    this.mostrarNotificacion(`Triage ${color} asignado a ${atencionId}`, color === 'ROJO' ? 'alerta' : 'exito');
  }

  llamarAConsultaACV(atencionId: string, medicoNombre: string) {
    this.atenciones.update(list =>
      list.map(a => (a.id === atencionId ? { ...a, estado: 'EN_CONSULTA', medicoAsignado: medicoNombre } : a))
    );
    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) this.guardarAtencionEnBackend(act);
    this.mostrarNotificacion(`Paciente ${atencionId} ingresó a consulta con ${medicoNombre}`, 'info');
  }

  finalizarConsultaACV(
    atencionId: string,
    resolucion: 'ALTA_ACV' | 'OBSERVACION' | 'TRASLADO_AMBULANCIA',
    signos: SignosVitales,
    anamnesis: string,
    diagnostico: string,
    tratamiento: string,
    ambulanciaIdDestino?: string
  ) {
    const hora = horaActual24h(false);
    const amb = ambulanciaIdDestino ? this.ambulancias().find(x => x.id === ambulanciaIdDestino) : undefined;

    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              resolucionACV: resolucion,
              estado:
                resolucion === 'OBSERVACION'
                  ? 'OBSERVACION'
                  : resolucion === 'ALTA_ACV'
                    ? 'ALTA_ACV'
                    : 'TRASLADO_AMBULANCIA',
              horaResolucionACV: hora,
              horaDespachoAmbulancia: resolucion === 'TRASLADO_AMBULANCIA' ? hora : a.horaDespachoAmbulancia,
              signosVitales: { ...signos },
              anamnesis,
              diagnostico,
              tratamiento,
              ambulanciaId: ambulanciaIdDestino || a.ambulanciaId,
              ambulanciaCodigo: amb?.codigo || a.ambulanciaCodigo
            }
          : a
      )
    );

    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) this.guardarAtencionEnBackend(act);
    this.mostrarNotificacion(`Resolución ACV registrada para ${atencionId}`, 'exito');
  }

  derivarDirectoAmbulancia(atencionId: string, ambulanciaId: string) {
    const amb = this.ambulancias().find(a => a.id === ambulanciaId);
    const hora = horaActual24h(false);
    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              estado: 'TRASLADO_AMBULANCIA',
              triage: a.triage === 'VERDE' ? 'ROJO' : (a.triage || 'ROJO'),
              ambulanciaId,
              ambulanciaCodigo: amb?.codigo,
              horaDespachoAmbulancia: hora
            }
          : a
      )
    );

    const param = this.paramedicoActivo();
    this.actualizarEstadoParamedico(param.id, 'DISPONIBLE');
    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) this.guardarAtencionEnBackend(act);
    this.mostrarNotificacion(`Paciente ${atencionId} derivado urgente a ambulancia ${amb?.codigo}`, 'alerta');
  }

  recibirEnAmbulancia(atencionId: string, ambulanciaId: string) {
    const amb = this.ambulancias().find(a => a.id === ambulanciaId);
    const hora = horaActual24h(false);

    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              estado: 'EN_AMBULANCIA',
              ambulanciaId,
              ambulanciaCodigo: amb?.codigo,
              paramedicoAmbulancia: amb?.paramedicoResponsable,
              horaLlegadaAmbulancia: hora
            }
          : a
      )
    );

    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) this.guardarAtencionEnBackend(act);
    this.mostrarNotificacion(`Paciente ${atencionId} abordó la ambulancia ${amb?.codigo}`, 'info');
  }

  finalizarEnAmbulancia(
    atencionId: string,
    resolucion: 'ALTA_AMBULATORIA' | 'TRASLADO_HOSPITAL',
    hojaAtencion: string,
    casaSalud: string,
    medicoReceptor: string,
    observaciones: string,
    datosMsp002?: {
      signosVitales?: SignosVitales;
      alergiasAntecedentes?: string;
      firmaMedicoBase64?: string;
    }
  ) {
    const hora = horaActual24h(false);

    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              estado: resolucion === 'ALTA_AMBULATORIA' ? 'ALTA_AMBULANCIA' : 'TRASLADO_HOSPITALARIO',
              resolucionAmbulancia: resolucion,
              hojaAtencionNumero: hojaAtencion,
              casaSaludDestino: resolucion === 'TRASLADO_HOSPITAL' ? casaSalud : undefined,
              medicoReceptorHospital: resolucion === 'TRASLADO_HOSPITAL' ? medicoReceptor : undefined,
              horaEntregaHospital: hora,
              observacionesAmbulancia: observaciones,
              alergiasAntecedentes: datosMsp002?.alergiasAntecedentes || a.alergiasAntecedentes,
              firmaMedicoBase64: datosMsp002?.firmaMedicoBase64 || a.firmaMedicoBase64,
              signosVitales: datosMsp002?.signosVitales ? { ...a.signosVitales, ...datosMsp002.signosVitales } : a.signosVitales
            }
          : a
      )
    );

    const act = this.atenciones().find(a => a.id === atencionId);
    if (act) this.guardarAtencionEnBackend(act);
    this.playTacticalAlertTone(500, 0.4);
    const msj =
      resolucion === 'ALTA_AMBULATORIA'
        ? `Alta ambulatoria emitida en unidad móvil para ${atencionId}`
        : `Formulario MSP-002 cerrado: ${atencionId} entregado en ${casaSalud}`;
    this.mostrarNotificacion(msj, 'exito');
  }

  cambiarSectorParamedico(paramedicoId: string, nuevoSectorId: string) {
    const sector = this.sectores().find(s => s.id === nuevoSectorId);
    if (!sector) return;

    let actualizado: Paramedico | undefined;
    this.personal.update(list =>
      list.map(p => {
        if (p.id === paramedicoId) {
          actualizado = { ...p, sectorActualId: nuevoSectorId, sectorNombre: sector.nombre };
          return actualizado;
        }
        return p;
      })
    );
    if (this.paramedicoActivo().id === paramedicoId && actualizado) {
      this.paramedicoActivo.set(actualizado);
    }
    if (actualizado) {
      this.http.post(`${this.baseUrl}/api/personal`, actualizado).subscribe({ error: () => {} });
    }
    this.mostrarNotificacion(`Brigadista reubicado a ${sector.nombre}`, 'info');
  }

  setParamedicoActivo(param: Paramedico) {
    this.paramedicoActivo.set(param);
    if (typeof window !== 'undefined') {
      localStorage.setItem('sepam_active_param_id', param.id);
    }
  }

  registrarLog(accion: string, detalles: string) {
    const timestamp = horaActual24h(true);
    const fecha = fechaActualDMY();
    const u = this.usuarioSesion();

    const nuevoLog: LogAuditoria = {
      id: `log-${Date.now()}`,
      timestamp,
      fecha,
      usuario: u.usuario,
      nombreUsuario: u.nombre,
      rol: u.rol,
      accion,
      detalles,
      dispositivo: this.esSuperUsuario() ? 'PC Mando Central (Web)' : 'Terminal Móvil Brigadista'
    };

    this.logsAuditoria.update(logs => [nuevoLog, ...logs]);
    this.guardarLogEnBackend(nuevoLog);
  }

  setUsuarioSesion(usr: UsuarioSesion, registrarEnBitacora: boolean = true) {
    this.usuarioSesion.set(usr);
    if (registrarEnBitacora) {
      this.registrarLog('INICIO_SESION', `Sesión activa: ${usr.nombre} (${usr.rol})`);
      this.mostrarNotificacion(`Sesión iniciada como: ${usr.nombre}`, 'info');
    }
  }

  cerrarSesionAInvitado() {
    this.usuarioSesion.set({
      id: 'invitado',
      nombre: 'Invitado (Acceso Público)',
      usuario: 'invitado',
      rol: 'INVITADO'
    });
  }

  private actualizarEstadoParamedico(
    paramId: string,
    estado: 'DISPONIBLE' | 'EN_ATENCION' | 'EN_TRASLADO' | 'EN_DESCANSO',
    atencionId?: string
  ) {
    let actualizado: Paramedico | undefined;
    this.personal.update(list =>
      list.map(p => {
        if (p.id === paramId) {
          actualizado = { ...p, estado, atencionActualId: atencionId };
          return actualizado;
        }
        return p;
      })
    );
    if (this.paramedicoActivo().id === paramId && actualizado) {
      this.paramedicoActivo.set(actualizado);
    }
    if (actualizado) {
      this.http.post(`${this.baseUrl}/api/personal`, actualizado).subscribe({ error: () => {} });
    }
  }

  mostrarNotificacion(mensaje: string, tipo: 'info' | 'alerta' | 'exito') {
    this.notificacionActiva.set({ mensaje, tipo });
    setTimeout(() => {
      this.notificacionActiva.set(null);
    }, 4500);
  }

  // ==================== V5.0 PLUG & PLAY QR, LIMPIEZA TOTAL Y AUDITORÍA SHA-256 ====================

  limpiarDashboardCompleto(archivarAntes: boolean = false, motivo: string = 'Limpieza integral del Dashboard desde PMU') {
    return this.http.post<any>(
      `${this.baseUrl}/api/operativo/limpiar`,
      { archivar_antes: archivarAntes, motivo },
      { headers: buildSepamHeaders() }
    ).subscribe({
      next: (res) => {
        this.atenciones.set([]);
        this.persistirCacheLocalAtenciones([]);
        this.cargarRecursosDesdeBackend();
        this.cargarHistorialEventos();
        this.cargarLogsDesdeBackend();
        const extra = res?.evento_archivado_id ? ' (respaldo histórico guardado)' : '';
        this.mostrarNotificacion(`Dashboard limpiado y unidades listas${extra}`, 'exito');
      },
      error: () => {
        this.mostrarNotificacion('No se pudo limpiar el Dashboard. Verifica tu clave de Mando.', 'alerta');
      }
    });
  }

  autoRegistrarBrigadistaQR(payload: {
    token?: string;
    personal_id?: string;
    nombre: string;
    cedula?: string;
    telefono?: string;
    rol?: string;
    sector_id?: string;
    sector_nombre?: string;
    dispositivo?: string;
  }) {
    return this.http.post<{
      mensaje: string;
      token: string;
      brigadista: Paramedico;
    }>(`${this.baseUrl}/api/onboarding/registrar`, payload);
  }

  enviarHeartbeatPresencia(modo: string = 'IONIC_MOVIL') {
    const p = this.paramedicoActivo();
    if (!p?.id) return;
    this.http.post(`${this.baseUrl}/api/presencia/heartbeat`, {
      brigadista_id: p.id,
      nombre: p.nombre,
      rol: p.rol,
      sector_id: p.sectorActualId,
      sector_nombre: p.sectorNombre,
      estado: p.estado,
      modo
    }).subscribe({ error: () => {} });
  }

  cargarLogsDesdeBackend(filtros?: { modulo?: string; severidad?: string; busqueda?: string; limite?: number }) {
    const params: string[] = [];
    if (filtros?.modulo && filtros.modulo !== 'TODOS') params.push(`modulo=${encodeURIComponent(filtros.modulo)}`);
    if (filtros?.severidad && filtros.severidad !== 'TODAS') params.push(`severidad=${encodeURIComponent(filtros.severidad)}`);
    if (filtros?.busqueda) params.push(`busqueda=${encodeURIComponent(filtros.busqueda)}`);
    params.push(`limite=${filtros?.limite || 250}`);
    const qs = params.length ? `?${params.join('&')}` : '';

    this.http.get<any[]>(`${this.baseUrl}/api/logs${qs}`).subscribe({
      next: (rows) => {
        if (Array.isArray(rows)) {
          this.logsAuditoria.set(
            rows.map(r => ({
              id: r.id,
              timestamp: r.timestamp,
              fecha: r.fecha,
              usuario: r.usuario,
              nombreUsuario: r.nombre_usuario || r.usuario,
              rol: r.rol,
              modulo: r.modulo || 'SISTEMA',
              severidad: r.severidad || 'INFO',
              accion: r.accion,
              detalles: r.detalles,
              dispositivo: r.dispositivo || 'Web',
              ipOrigen: r.ip_origen || '',
              eventoId: r.evento_id || '',
              hashIntegridad: r.hash_integridad || ''
            }))
          );
        }
      },
      error: () => {}
    });
  }
}
