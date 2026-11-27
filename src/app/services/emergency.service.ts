import { Injectable, signal, computed, inject, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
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
import { resolveApiBaseUrl, buildSepamHeaders, horaActual24h, fechaActualDMY } from './api-config.util';

@Injectable({
  providedIn: 'root'
})
export class EmergencyService implements OnDestroy {
  private http = inject(HttpClient);
  private customizer = inject(CustomizerService);
  private intervaloSync: any = null;
  private syncEnProgreso = false;

  private get baseUrl(): string {
    return resolveApiBaseUrl();
  }

  logsAuditoria = signal<LogAuditoria[]>([]);

  // 3 Super Usuarios Maestros
  superUsuarios = signal<SuperUsuario[]>([
    {
      id: 'su-1',
      nombre: 'admin1 (Administrador General SEPAM)',
      usuario: 'admin1',
      passwordTemporal: 'admin2026*',
      rol: 'SUPER_ADMIN',
      telefono: '0990001122',
      email: 'admin1@sepamecuador.com'
    },
    {
      id: 'su-2',
      nombre: 'Pedro Zavala (Director de Operaciones)',
      usuario: 'pedro.zavala',
      passwordTemporal: 'zavala2026*',
      rol: 'JEFE_OPERACIONES',
      telefono: '0993334455',
      email: 'pedro.zavala@sepamecuador.com'
    },
    {
      id: 'su-3',
      nombre: 'Sebastian Zavala (Director Médico)',
      usuario: 'sebastian.zavala',
      passwordTemporal: 'zavala2026*',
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

  evento = signal<EventoOperativo>({
    id: 'evt-001',
    nombre: 'OPERATIVO MASIVO SEPAM',
    tipo: 'Evento de Concentración Masiva',
    ciudad: 'QUITO',
    lugar: 'Estadio Olímpico Atahualpa / Explanada',
    fecha: '30 de septiembre de 2026',
    horario: '16:00 - 23:30',
    riesgo: 'Alto',
    aforoEstimado: 28000
  });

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
    { id: 'param-1', nombre: 'Zuleyka Lara', usuario: 'param01', passwordTemporal: 'sepam01*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-b', sectorNombre: 'ZONA B - PUERTA Y ACCESOS', estado: 'DISPONIBLE', telefono: '0991112201', activo: true },
    { id: 'param-2', nombre: 'Aldahir Lara', usuario: 'param02', passwordTemporal: 'sepam02*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-a', sectorNombre: 'ZONA A - GRADAS', estado: 'DISPONIBLE', telefono: '0991112202', activo: true },
    { id: 'param-3', nombre: 'Carlos Mendoza', usuario: 'param03', passwordTemporal: 'sepam03*', rol: 'PARAMEDICO_AMBULANCIA', sectorActualId: 'sec-c', sectorNombre: 'ZONA C - ESCENARIO Y FOSO', estado: 'DISPONIBLE', telefono: '0991112203', activo: true },
    { id: 'param-4', nombre: 'Diana Morales', usuario: 'param04', passwordTemporal: 'sepam04*', rol: 'PARAMEDICO_AMBULANCIA', sectorActualId: 'sec-c', sectorNombre: 'ZONA C - ESCENARIO Y FOSO', estado: 'DISPONIBLE', telefono: '0991112204', activo: true },
    { id: 'param-5', nombre: 'Bryan Cajas', usuario: 'param05', passwordTemporal: 'sepam05*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-a', sectorNombre: 'ZONA A - GRADAS', estado: 'DISPONIBLE', telefono: '0991112205', activo: true },
    { id: 'param-6', nombre: 'Estefanía Quishpe', usuario: 'param06', passwordTemporal: 'sepam06*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-a', sectorNombre: 'ZONA A - GRADAS', estado: 'DISPONIBLE', telefono: '0991112206', activo: true },
    { id: 'param-7', nombre: 'Mateo Guanoluisa', usuario: 'param07', passwordTemporal: 'sepam07*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-b', sectorNombre: 'ZONA B - PUERTA Y ACCESOS', estado: 'DISPONIBLE', telefono: '0991112207', activo: true },
    { id: 'param-8', nombre: 'Gabriela Tipán', usuario: 'param08', passwordTemporal: 'sepam08*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-c', sectorNombre: 'ZONA C - ESCENARIO Y FOSO', estado: 'DISPONIBLE', telefono: '0991112208', activo: true },
    { id: 'param-9', nombre: 'Kevin Sornoza', usuario: 'param09', passwordTemporal: 'sepam09*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-d', sectorNombre: 'ZONA D - GENERAL Y CANCHA', estado: 'DISPONIBLE', telefono: '0991112209', activo: true },
    { id: 'param-10', nombre: 'Valeria Chimbo', usuario: 'param10', passwordTemporal: 'sepam10*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-d', sectorNombre: 'ZONA D - GENERAL Y CANCHA', estado: 'DISPONIBLE', telefono: '0991112210', activo: true },
    { id: 'param-11', nombre: 'Javier Paucar', usuario: 'param11', passwordTemporal: 'sepam11*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-d', sectorNombre: 'ZONA D - GENERAL Y CANCHA', estado: 'DISPONIBLE', telefono: '0991112211', activo: true },
    { id: 'param-12', nombre: 'Lorena Moncayo', usuario: 'param12', passwordTemporal: 'sepam12*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-d', sectorNombre: 'ZONA D - GENERAL Y CANCHA', estado: 'DISPONIBLE', telefono: '0991112212', activo: true },
    { id: 'param-13', nombre: 'Paulina Barreno', usuario: 'param13', passwordTemporal: 'sepam13*', rol: 'PARAMEDICO_ACV', sectorActualId: 'sec-c', sectorNombre: 'ACV-1 TRIBUNA NORTE', estado: 'DISPONIBLE', telefono: '0991112213', activo: true },
    { id: 'param-14', nombre: 'David Chiluisa', usuario: 'param14', passwordTemporal: 'sepam14*', rol: 'PARAMEDICO_ACV', sectorActualId: 'sec-c', sectorNombre: 'ACV-2 GENERAL SUR', estado: 'DISPONIBLE', telefono: '0991112214', activo: true },
    { id: 'param-15', nombre: 'Evelyn Sarzosa', usuario: 'param15', passwordTemporal: 'sepam15*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-a', sectorNombre: 'ZONA A - GRADAS', estado: 'DISPONIBLE', telefono: '0991112215', activo: true },
    { id: 'param-16', nombre: 'Santiago Benalcázar', usuario: 'param16', passwordTemporal: 'sepam16*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-b', sectorNombre: 'ZONA B - PUERTA Y ACCESOS', estado: 'DISPONIBLE', telefono: '0991112216', activo: true },
    { id: 'param-17', nombre: 'Camila Villalba', usuario: 'param17', passwordTemporal: 'sepam17*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-c', sectorNombre: 'ZONA C - ESCENARIO Y FOSO', estado: 'DISPONIBLE', telefono: '0991112217', activo: true },
    { id: 'param-18', nombre: 'Diego Pillajo', usuario: 'param18', passwordTemporal: 'sepam18*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-d', sectorNombre: 'ZONA D - GENERAL Y CANCHA', estado: 'DISPONIBLE', telefono: '0991112218', activo: true },
    { id: 'param-19', nombre: 'Tatiana Galarza', usuario: 'param19', passwordTemporal: 'sepam19*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-b', sectorNombre: 'ZONA B - PUERTA Y ACCESOS', estado: 'DISPONIBLE', telefono: '0991112219', activo: true },
    { id: 'param-20', nombre: 'Andrés Alomoto', usuario: 'param20', passwordTemporal: 'sepam20*', rol: 'PARAMEDICO_CAMPO', sectorActualId: 'sec-a', sectorNombre: 'ZONA A - GRADAS', estado: 'DISPONIBLE', telefono: '0991112220', activo: true }
  ]);

  paramedicoActivo = signal<Paramedico>(this.personal()[0]);

  // Sin pacientes ficticios quemados: se hidrata desde el backend (o caché offline local)
  atenciones = signal<Atencion[]>([]);

  notificacionActiva = signal<{ mensaje: string; tipo: 'info' | 'alerta' | 'exito' } | null>(null);
  pendientesOffline = signal<number>(0);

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

  trasladosActivos = computed(() => this.trasladosActivosACV());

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
        const rawQueue = localStorage.getItem('sepam_offline_queue') || '[]';
        this.pendientesOffline.set(JSON.parse(rawQueue).length);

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
    this.iniciarSincronizacionBackend();
  }

  ngOnDestroy() {
    if (this.intervaloSync) {
      clearInterval(this.intervaloSync);
      this.intervaloSync = null;
    }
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
        horaLlegadaAmbulancia: a.horaLlegadaAmbulancia,
        resolucionAmbulancia: a.resolucionAmbulancia,
        hojaAtencionNumero: a.hojaAtencionNumero,
        medicoReceptorHospital: a.medicoReceptorHospital,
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

    // Soportar signos vitales heredados de SQLite ({fc, pa: '120/80', sao2, glasgow})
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
      eventoId: 'evt-001',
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
      horaLlegadaAmbulancia: d.horaLlegadaAmbulancia,
      resolucionAmbulancia: d.resolucionAmbulancia,
      hojaAtencionNumero: d.hojaAtencionNumero,
      casaSaludDestino: row.hospital || d.casaSaludDestino,
      medicoReceptorHospital: d.medicoReceptorHospital,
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
        this.encolarAtencionOffline(payload);
      }
    });
  }

  private encolarAtencionOffline(payload: any) {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('sepam_offline_queue') || '[]';
      const cola: any[] = JSON.parse(raw);
      const idx = cola.findIndex(item => item.id === payload.id);
      if (idx >= 0) {
        cola[idx] = payload;
      } else {
        cola.push(payload);
      }
      localStorage.setItem('sepam_offline_queue', JSON.stringify(cola));
      this.pendientesOffline.set(cola.length);
    } catch {}
  }

  sincronizarColaOffline() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('sepam_offline_queue');
      if (!raw) return;
      const cola: any[] = JSON.parse(raw);
      if (cola.length === 0) {
        this.pendientesOffline.set(0);
        return;
      }
      const lote = [...cola];
      localStorage.removeItem('sepam_offline_queue');
      this.pendientesOffline.set(0);

      lote.forEach(item => {
        this.http.post(`${this.baseUrl}/api/atenciones`, item).subscribe({
          error: () => this.encolarAtencionOffline(item)
        });
      });
    } catch {}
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
    this.http.post(`${this.baseUrl}/api/logs`, payload).subscribe({
      next: () => {},
      error: () => {}
    });
  }

  guardarEventoEnBackend(evt: EventoOperativo) {
    const payload = {
      nombre: evt.nombre,
      tipo: evt.tipo,
      ciudad: evt.ciudad,
      lugar: evt.lugar,
      fecha: evt.fecha,
      horario: evt.horario,
      riesgo: evt.riesgo,
      aforo_estimado: evt.aforoEstimado
    };
    this.http.post(`${this.baseUrl}/api/evento`, payload, { headers: buildSepamHeaders() }).subscribe({
      next: () => {},
      error: () => {}
    });
  }

  cargarEventoDesdeBackend() {
    this.http.get<any>(`${this.baseUrl}/api/evento`).subscribe({
      next: (row) => {
        if (row && row.nombre) {
          const ev: EventoOperativo = {
            id: row.id || 'evt-001',
            nombre: row.nombre,
            tipo: row.tipo || 'Evento Masivo',
            ciudad: row.ciudad || 'QUITO',
            lugar: row.lugar || '',
            fecha: row.fecha || '',
            horario: row.horario || '',
            riesgo: (row.riesgo as EventoOperativo['riesgo']) || 'Alto',
            aforoEstimado: Number(row.aforo_estimado) || 10000
          };
          this.evento.set(ev);
          this.customizer.sincronizarTextosConEvento(ev);
        }
      },
      error: () => {}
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
          // Conservar únicamente fichas que aún estén pendientes en la cola offline local
          let idsPendientes = new Set<string>();
          if (typeof window !== 'undefined') {
            try {
              const q: any[] = JSON.parse(localStorage.getItem('sepam_offline_queue') || '[]');
              idsPendientes = new Set(q.map(x => x.id));
            } catch {}
          }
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

  cargarLogsDesdeBackend() {
    this.http.get<any[]>(`${this.baseUrl}/api/logs`).subscribe({
      next: (rows) => {
        if (Array.isArray(rows)) {
          const logsRemotos: LogAuditoria[] = rows.map(r => ({
            id: r.id,
            timestamp: r.timestamp,
            fecha: r.fecha,
            usuario: r.usuario,
            nombreUsuario: r.nombre_usuario || r.usuario,
            rol: r.rol,
            accion: r.accion,
            detalles: r.detalles,
            dispositivo: r.dispositivo || 'Web'
          }));
          this.logsAuditoria.set(logsRemotos);
        }
      },
      error: () => {}
    });
  }

  sincronizarTodoDesdeBackend() {
    this.cargarEventoDesdeBackend();
    this.cargarRecursosDesdeBackend();
    this.cargarAtencionesDesdeBackend();
    this.cargarLogsDesdeBackend();
  }

  iniciarSincronizacionBackend() {
    if (typeof window === 'undefined') return;
    this.sincronizarTodoDesdeBackend();
    if (this.intervaloSync) clearInterval(this.intervaloSync);
    this.intervaloSync = setInterval(() => {
      this.cargarAtencionesDesdeBackend();
      this.cargarRecursosDesdeBackend();
    }, 4000);
  }

  reiniciarAtencionesOperativo() {
    this.http.delete(`${this.baseUrl}/api/atenciones/reiniciar-operativo`, { headers: buildSepamHeaders() }).subscribe({
      next: () => {
        this.atenciones.set([]);
        this.persistirCacheLocalAtenciones([]);
        this.mostrarNotificacion('Operativo reiniciado: fichas de pacientes limpiadas', 'exito');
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
    this.personal.update(list => [...list, p]);
    this.http.post(`${this.baseUrl}/api/personal`, p, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Brigadista ${p.nombre} guardado en servidor (${p.usuario})`, 'exito');
  }

  editarParamedico(id: string, cambios: Partial<Paramedico>) {
    let actualizado: Paramedico | undefined;
    this.personal.update(list =>
      list.map(p => {
        if (p.id === id) {
          actualizado = { ...p, ...cambios };
          return actualizado;
        }
        return p;
      })
    );
    if (actualizado) {
      this.http.post(`${this.baseUrl}/api/personal`, actualizado, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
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
    const sec: Sector = {
      ...nuevo,
      id,
      personalAsignado: [],
      totalAtenciones: 0,
      alertasActivas: 0
    };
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
    this.personal.update(prev => [...prev, ...lista]);
    this.http.post(`${this.baseUrl}/api/personal/lote`, lista, { headers: buildSepamHeaders() }).subscribe({ error: () => {} });
    this.mostrarNotificacion(`Se importaron ${lista.length} brigadistas al servidor`, 'exito');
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
    this.guardarEventoEnBackend(ev);
    this.mostrarNotificacion('Datos del evento masivo actualizados en servidor', 'exito');
  }

  // ==================== FLUJO DE CAMPO, ACV Y AMBULANCIA ====================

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
    this.mostrarNotificacion(`Nueva atención ${nuevoId} enviada al Mando Central`, 'alerta');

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

  clasificarTriage(atencionId: string, color: TriageColor, evaluador: string) {
    const hora = horaActual24h(false);

    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              triage: color,
              triageHora: hora,
              triageEvaluador: evaluador,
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
    this.atenciones.update(list =>
      list.map(a =>
        a.id === atencionId
          ? {
              ...a,
              estado: 'TRASLADO_AMBULANCIA',
              triage: a.triage === 'VERDE' ? 'ROJO' : (a.triage || 'ROJO'),
              ambulanciaId,
              ambulanciaCodigo: amb?.codigo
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
    observaciones: string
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
              observacionesAmbulancia: observaciones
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
        : `Traslado hospitalario completado: ${atencionId} entregado en ${casaSalud}`;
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

  registrarLog(accion: LogAuditoria['accion'], detalles: string) {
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
}
