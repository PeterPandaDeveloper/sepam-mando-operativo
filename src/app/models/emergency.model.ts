export type TriageColor = 'ROJO' | 'AMARILLO' | 'VERDE' | 'NEGRO';

export type AtencionEstado =
  | 'DISPONIBLE'
  | 'EN_ATENCION'
  | 'TRASLADO_AL_ACV'
  | 'PENDIENTE_TRIAGE'
  | 'EN_SALA_ESPERA'
  | 'EN_CONSULTA'
  | 'OBSERVACION'
  | 'TRASLADO_AMBULANCIA'
  | 'EN_AMBULANCIA'
  | 'ALTA_IN_SITU'
  | 'ALTA_ACV'
  | 'ALTA_AMBULANCIA'
  | 'TRASLADO_HOSPITALARIO';

export type MotivoAtencion =
  | 'Trauma o caída'
  | 'Malestar general'
  | 'Dolor torácico'
  | 'Dificultad respiratoria'
  | 'Síncope o convulsión'
  | 'Intoxicación'
  | 'Lesión leve'
  | 'Crisis de ansiedad'
  | 'Herida cortante'
  | 'Otro motivo';

export type MedioTraslado =
  | 'Marcha asistida'
  | 'Silla de ruedas'
  | 'Camilla'
  | 'Ambulancia';

export type CondicionAparente =
  | 'Aparentemente estable'
  | 'Requiere vigilancia continua'
  | 'Compromiso vital / Inestable';

export type EstadoPupilar =
  | 'Isocóricas normorreactivas (2mm)'
  | 'Midriáticas (dilatadas)'
  | 'Mióticas (puntiformes)'
  | 'Anisocóricas (asimétricas)';

export interface Sector {
  id: string;
  codigo: string;
  nombre: string;
  capacidadPersonal: number;
  personalAsignado: string[];
  totalAtenciones: number;
  alertasActivas: number;
}

export interface ACV {
  id: string;
  codigo: string;
  nombre: string;
  ubicacion: string;
  encargado: string;
  capacidadCamillas: number;
  activo: boolean;
}

export interface Ambulancia {
  id: string;
  codigo: string;
  placa: string;
  tipo: 'Soporte Vital Avanzado' | 'Soporte Vital Básico';
  paramedicoResponsable: string;
  conductor?: string;
  estado: 'DISPONIBLE' | 'EN_TRASLADO' | 'EN_SITIO' | 'EN_HOSPITAL';
  hospitalActual?: string;
  activo: boolean;
}

export interface SuperUsuario {
  id: string;
  nombre: string;
  usuario: string;
  passwordTemporal?: string;
  rol: 'SUPER_ADMIN' | 'DIRECTOR_MEDICO' | 'JEFE_OPERACIONES';
  telefono: string;
  email: string;
}

export interface Paramedico {
  id: string;
  nombre: string;
  usuario: string;
  passwordTemporal: string;
  rol: 'PARAMEDICO_CAMPO' | 'PARAMEDICO_ACV' | 'PARAMEDICO_AMBULANCIA';
  sectorActualId: string;
  sectorNombre: string;
  estado: 'DISPONIBLE' | 'EN_ATENCION' | 'EN_TRASLADO' | 'EN_DESCANSO';
  atencionActualId?: string;
  telefono: string;
  activo: boolean;
}

export interface InvitadoUsuario {
  id: string;
  nombre: string;
  usuario: string;
  rol: 'INVITADO';
}

export type UsuarioSesion = SuperUsuario | Paramedico | InvitadoUsuario;

export interface SignosVitales {
  fc: number;
  paSistolica: number;
  paDiastolica: number;
  fr: number;
  spo2: number;
  temperatura: number;
  glasgow: number;
  glasgowOcular?: number; // 1-4
  glasgowVerbal?: number; // 1-5
  glasgowMotora?: number; // 1-6
  pupilas?: EstadoPupilar;
  glucometria?: number;
}

export interface Atencion {
  id: string;
  codigo: string;
  eventoId: string;
  sectorId: string;
  sectorNombre: string;
  ubicacionEspecifica: string;
  paramedicoId: string;
  paramedicoNombre: string;
  motivo: MotivoAtencion;
  motivoDetalle?: string;
  estado: AtencionEstado;
  horaInicio: string;
  version?: number;

  // Datos Filiares del Paciente
  cedula?: string;
  nombresPaciente?: string;
  apellidosPaciente?: string;
  edadPaciente?: number;
  generoPaciente?: 'M' | 'F' | 'OTRO';
  alergiasAntecedentes?: string;

  // Medicación administrada
  medicamentosInSitu?: string;

  // Traslado hacia ACV o Ambulancia
  destinoInicial?: 'ACV' | 'AMBULANCIA' | 'IN_SITU';
  acvDestinoId?: string;
  acvDestinoNombre?: string;
  medioTraslado?: MedioTraslado;
  condicionAparente?: CondicionAparente;
  observacionesTraslado?: string;
  horaInicioTraslado?: string;
  horaLlegadaACV?: string;

  // Triage START
  triage?: TriageColor;
  triageHora?: string;
  triageEvaluador?: string;
  criterioStart?: string;

  // Consulta en ACV
  medicoAsignado?: string;
  signosVitales?: SignosVitales;
  anamnesis?: string;
  examenFisico?: string;
  diagnostico?: string;
  tratamiento?: string;
  resolucionACV?: 'ALTA_ACV' | 'OBSERVACION' | 'TRASLADO_AMBULANCIA';
  horaResolucionACV?: string;

  // Módulo de Ambulancia y Formulario MSP-002
  ambulanciaId?: string;
  ambulanciaCodigo?: string;
  paramedicoAmbulancia?: string;
  horaDespachoAmbulancia?: string;
  horaLlegadaAmbulancia?: string;
  resolucionAmbulancia?: 'ALTA_AMBULATORIA' | 'TRASLADO_HOSPITAL';
  hojaAtencionNumero?: string;
  casaSaludDestino?: string;
  medicoReceptorHospital?: string;
  firmaMedicoBase64?: string;
  horaEntregaHospital?: string;
  observacionesAmbulancia?: string;
}

export interface EventoOperativo {
  id: string;
  nombre: string;
  tipo: string;
  ciudad: string;
  lugar: string;
  fecha: string;
  horario: string;
  riesgo: 'Bajo' | 'Medio' | 'Alto' | 'Extremo';
  aforoEstimado: number;
  estado?: 'ACTIVO' | 'CERRADO';
  totalAtenciones?: number;
  totalRojos?: number;
}

export interface LogAuditoria {
  id: string;
  timestamp: string;
  fecha: string;
  usuario: string;
  nombreUsuario: string;
  rol: string;
  modulo?: string;
  severidad?: 'INFO' | 'WARN' | 'CRITICO' | 'SEGURIDAD' | string;
  accion: string;
  detalles: string;
  dispositivo: string;
  ipOrigen?: string;
  eventoId?: string;
  hashIntegridad?: string;
}
