import { Injectable, signal, inject, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { resolveApiBaseUrl, buildSepamHeaders } from './api-config.util';
import { RealtimeStreamService } from './realtime-stream.service';

export interface DuckDBResumen {
  evento_id?: string;
  triage: {
    total_atenciones: number;
    rojos: number;
    amarillos: number;
    verdes: number;
    negros: number;
    traslados_ambulancia: number;
    altas_en_sitio: number;
    derivados_acv: number;
    edad_promedio: number;
  };
  sectores: Array<{
    sector_nombre: string;
    atenciones: number;
    criticos: number;
  }>;
  curva_horaria: Array<{
    hora: string;
    total: number;
    rojo: number;
    amarillo: number;
    verde: number;
  }>;
  total_logs: number;
  fuente?: string;
}

export interface DuckDBEjecutiva {
  evento_id: string;
  motor_olap: string;
  embudo: {
    total_ingresos: number;
    altas_in_situ: number;
    estabilizados_acv: number;
    traslados_hospital_msp002: number;
    tasa_resolucion_sitio_pct: number;
    tasa_derivacion_hospital_pct: number;
    indice_severidad_pct: number;
  };
  pareto_motivos: Array<{
    motivo: string;
    cantidad: number;
    criticos: number;
    porcentaje: number;
    porcentaje_acumulado: number;
  }>;
  productividad_brigadistas: Array<{
    brigadista: string;
    total_atenciones: number;
    casos_rojos: number;
    traslados_msp002: number;
    zonas_cubiertas: number;
  }>;
  auditoria_top_acciones: Array<{
    accion: string;
    eventos: number;
  }>;
  total_logs: number;
}

export interface PresenciaBrigadista {
  brigadista_id: string;
  nombre: string;
  rol: string;
  sector_id?: string;
  sector_nombre: string;
  estado: string;
  modo: string;
  segundos_desde_latido: number;
}

export interface RedisAlerta {
  id: string;
  codigo: string;
  triage_color: string;
  sector_nombre: string;
  paciente_nombre: string;
  motivo: string;
  derivacion: string;
  hora: string;
  tipo_alerta: string;
}

export interface EstadoBackend {
  status: string;
  version?: string;
  evento_activo_id?: string;
  evento_activo: string;
  total_atenciones: number;
  total_logs: number;
  clientes_sse?: number;
  brigadistas_en_linea?: number;
  motores?: {
    oltp: string;
    olap: string;
    nosql: string;
    realtime?: string;
  };
  redis?: any;
}

@Injectable({
  providedIn: 'root'
})
export class DatabaseService implements OnDestroy {
  private http = inject(HttpClient);
  private stream = inject(RealtimeStreamService);

  private get baseUrl(): string {
    return resolveApiBaseUrl();
  }

  conectado = signal(false);
  cargando = signal(false);
  resumenAnalitico = signal<DuckDBResumen | null>(null);
  analiticaEjecutiva = signal<DuckDBEjecutiva | null>(null);
  brigadistasEnLinea = signal<PresenciaBrigadista[]>([]);
  integridadAuditoria = signal<{
    integra: boolean;
    algoritmo?: string;
    registros_encadenados: number;
    ultimo_hash?: string;
  } | null>(null);
  apkInfo = signal<{ disponible: boolean; nombre: string; tamano_mb?: number }>({
    disponible: false,
    nombre: 'SEPAM-Brigadistas.apk'
  });

  motoresInfo = signal<{ oltp: string; olap: string; nosql: string }>({
    oltp: 'SQLite 3 (WAL + SHA256)',
    olap: 'DuckDB 1.5 OLAP',
    nosql: 'Redis 7 (Verificando...)'
  });
  redisOnline = signal(false);
  redisDetalle = signal<any>(null);

  alertasRecientes = signal<RedisAlerta[]>([]);
  alertaActiva = signal<RedisAlerta | null>(null);
  private lastAlertId: string | null = null;
  private primeraCargaAlertas = true;
  private intervaloRespaldo: any = null;
  private streamSub?: Subscription;

  constructor() {
    this.verificarConexion();
    this.consultarAlertasRedis();
    this.cargarPresenciaActiva();
    this.verificarInfoApk();

    this.streamSub = this.stream.eventos$.subscribe(ev => {
      this.conectado.set(true);
      if (ev.event === 'alerta_critica' && ev.data) {
        const alerta = ev.data as RedisAlerta;
        if (this.lastAlertId !== alerta.id) {
          this.lastAlertId = alerta.id;
          this.alertaActiva.set(alerta);
          this.alertasRecientes.update(prev => [alerta, ...prev.slice(0, 14)]);
          this.reproducirChimeAlerta();
        }
      } else if (
        ev.event === 'atencion_actualizada' ||
        ev.event === 'evento_cambiado' ||
        ev.event === 'atenciones_reiniciadas'
      ) {
        if (ev.event === 'atenciones_reiniciadas') {
          this.alertasRecientes.set([]);
          this.alertaActiva.set(null);
        }
        this.cargarResumenDuckDB();
        this.cargarAnaliticaEjecutiva();
      } else if (ev.event === 'brigadista_enrolado') {
        this.cargarPresenciaActiva();
      }
    });

    if (typeof window !== 'undefined') {
      this.intervaloRespaldo = setInterval(() => {
        this.cargarPresenciaActiva();
        if (!this.stream.conectadoSSE()) {
          this.verificarConexion();
          this.consultarAlertasRedis();
        }
      }, 20000);
    }
  }

  ngOnDestroy() {
    this.streamSub?.unsubscribe();
    if (this.intervaloRespaldo) {
      clearInterval(this.intervaloRespaldo);
      this.intervaloRespaldo = null;
    }
  }

  verificarConexion() {
    this.http.get<EstadoBackend>(`${this.baseUrl}/api/estado`).subscribe({
      next: (res) => {
        if (res.status === 'ONLINE') {
          this.conectado.set(true);
          if (res.motores) {
            this.motoresInfo.set(res.motores);
          }
          if (res.redis) {
            this.redisOnline.set(res.redis.estado === 'ONLINE');
            this.redisDetalle.set(res.redis);
          }
          this.cargarResumenDuckDB();
          this.cargarAnaliticaEjecutiva();
          this.verificarIntegridadLogs();
        }
      },
      error: () => {
        this.conectado.set(false);
        this.redisOnline.set(false);
      }
    });
  }

  cargarResumenDuckDB(eventoId?: string) {
    this.cargando.set(true);
    const qs = eventoId ? `?evento_id=${encodeURIComponent(eventoId)}` : '';
    this.http.get<DuckDBResumen>(`${this.baseUrl}/api/analitica/resumen${qs}`).subscribe({
      next: (data) => {
        this.resumenAnalitico.set(data);
        this.cargando.set(false);
      },
      error: () => {
        this.cargando.set(false);
      }
    });
  }

  cargarAnaliticaEjecutiva(eventoId?: string) {
    const qs = eventoId ? `?evento_id=${encodeURIComponent(eventoId)}` : '';
    this.http.get<DuckDBEjecutiva>(`${this.baseUrl}/api/analitica/ejecutiva${qs}`).subscribe({
      next: (data) => this.analiticaEjecutiva.set(data),
      error: () => {}
    });
  }

  cargarPresenciaActiva() {
    this.http.get<{ total_online: number; brigadistas: PresenciaBrigadista[] }>(`${this.baseUrl}/api/presencia/activos`).subscribe({
      next: (res) => {
        if (res && Array.isArray(res.brigadistas)) {
          this.brigadistasEnLinea.set(res.brigadistas);
        }
      },
      error: () => {}
    });
  }

  verificarIntegridadLogs() {
    this.http.get<any>(`${this.baseUrl}/api/logs/integridad`).subscribe({
      next: (res) => this.integridadAuditoria.set(res),
      error: () => {}
    });
  }

  verificarInfoApk() {
    this.http.get<any>(`${this.baseUrl}/api/apk/info`).subscribe({
      next: (res) => {
        if (res) this.apkInfo.set(res);
      },
      error: () => {}
    });
  }

  consultarAlertasRedis() {
    this.http.get<RedisAlerta[]>(`${this.baseUrl}/api/alertas/recientes?limite=10`).subscribe({
      next: (alertas) => {
        this.conectado.set(true);
        this.alertasRecientes.set(alertas || []);
        if (alertas && alertas.length > 0) {
          const masReciente = alertas[0];
          if (this.primeraCargaAlertas) {
            this.lastAlertId = masReciente.id;
            this.primeraCargaAlertas = false;
          } else if (this.lastAlertId !== masReciente.id) {
            this.lastAlertId = masReciente.id;
            this.alertaActiva.set(masReciente);
            this.reproducirChimeAlerta();
          }
        } else {
          this.primeraCargaAlertas = false;
        }
      },
      error: () => {}
    });
  }

  cerrarAlertaActiva() {
    this.alertaActiva.set(null);
  }

  probarSimulacroAlerta() {
    this.http.post(`${this.baseUrl}/api/alertas/test`, {}, { headers: buildSepamHeaders() }).subscribe({
      next: () => {
        this.primeraCargaAlertas = false;
        this.consultarAlertasRedis();
      }
    });
  }

  reproducirChimeAlerta() {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const audioCtx = new AudioCtx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(587.33, audioCtx.currentTime + 0.35);
      gain.gain.setValueAtTime(0.25, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.4);
    } catch {}
  }

  descargarExcel(eventoId?: string) {
    const qs = eventoId ? `?evento_id=${encodeURIComponent(eventoId)}` : '';
    window.open(`${this.baseUrl}/api/reportes/excel${qs}`, '_blank');
  }

  descargarCSV(eventoId?: string) {
    const qs = eventoId ? `?evento_id=${encodeURIComponent(eventoId)}` : '';
    window.open(`${this.baseUrl}/api/reportes/csv${qs}`, '_blank');
  }

  descargarAuditoriaExcel() {
    this.http.get(`${this.baseUrl}/api/reportes/auditoria-excel`, {
      headers: buildSepamHeaders(),
      responseType: 'blob'
    }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Bitacora_Auditoria_SEPAM_${Date.now()}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      },
      error: () => {}
    });
  }

  descargarApkAndroid() {
    window.open(`${this.baseUrl}/api/apk/descargar`, '_blank');
  }
}
