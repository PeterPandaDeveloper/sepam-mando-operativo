import { Injectable, signal, computed, inject, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EmergencyService } from './emergency.service';
import { UiStateService } from './ui-state.service';
import { resolveApiBaseUrl, buildSepamHeaders, isNativeCapacitorApp } from './api-config.util';

export interface RespuestaVerificacion {
  valido: boolean;
  mensaje: string;
  expira_en_segundos: number;
  expira_at_timestamp?: number;
  hora_expira?: string;
  clave?: string;
  token?: string;
  datos?: any;
}

export interface RespuestaGeneracion {
  mensaje: string;
  clave: string;
  expira_en_segundos: number;
  expira_at_timestamp: number;
  hora_expira: string;
  fecha_expira: string;
  enlace_directo: string;
}

@Injectable({
  providedIn: 'root'
})
export class AccessAuthService implements OnDestroy {
  private http = inject(HttpClient);
  private emergency = inject(EmergencyService);
  private ui = inject(UiStateService);

  private get baseUrl(): string {
    return resolveApiBaseUrl();
  }

  accesoAutorizado = signal<boolean>(false);
  claveActiva = signal<string | null>(null);
  expiraAtTimestamp = signal<number | null>(null);
  segundosRestantes = signal<number>(0);
  cargando = signal<boolean>(false);
  errorMensaje = signal<string | null>(null);

  esModoApkBrigadista = signal<boolean>(false);
  esAppNativaIonic = signal<boolean>(isNativeCapacitorApp());
  tokenEnrolamientoQr = signal<string | null>(null);

  tiempoRestanteFormateado = computed(() => {
    const totalSegundos = this.segundosRestantes();
    if (totalSegundos <= 0) return '00:00:00';
    const h = Math.floor(totalSegundos / 3600);
    const m = Math.floor((totalSegundos % 3600) / 60);
    const s = totalSegundos % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  });

  private intervalTimer: any = null;

  constructor() {
    this.inicializarAutenticacion();
  }

  ngOnDestroy() {
    this.detenerTimer();
  }

  private activarSuperUsuarioAutomatico() {
    const adminPrincipal = this.emergency.superUsuarios()[1] || this.emergency.superUsuarios()[0];
    if (adminPrincipal) {
      this.emergency.setUsuarioSesion(adminPrincipal, false);
    }
  }

  private inicializarAutenticacion() {
    if (typeof window === 'undefined') return;

    const urlParams = new URLSearchParams(window.location.search);
    const path = window.location.pathname.toLowerCase();
    const enrolarParam = urlParams.get('enrolar');

    if (enrolarParam) {
      const cleanToken = enrolarParam.trim().toUpperCase();
      this.tokenEnrolamientoQr.set(cleanToken);
      localStorage.setItem('sepam_pending_enrol_token', cleanToken);
      localStorage.removeItem('sepam_brigadista_enrolado');
    } else {
      const savedPending = localStorage.getItem('sepam_pending_enrol_token');
      if (savedPending) this.tokenEnrolamientoQr.set(savedPending);
    }

    if (
      isNativeCapacitorApp() ||
      Boolean(enrolarParam) ||
      urlParams.get('modo') === 'apk' ||
      sessionStorage.getItem('sepam_modo_brigadista') === '1'
    ) {
      sessionStorage.setItem('sepam_modo_brigadista', '1');
      this.esModoApkBrigadista.set(true);
      this.accesoAutorizado.set(true);
      const param = this.emergency.paramedicoActivo();
      if (param) {
        this.emergency.setUsuarioSesion(param, false);
      }
      if (path === '/' || path === '') {
        this.ui.navegarAVista('movil', true);
      }
      return;
    }

    const keyParam = urlParams.get('key') || urlParams.get('clave');
    if (keyParam) {
      try {
        window.history.replaceState({}, document.title, path || '/');
      } catch {}
      this.verificarClave(keyParam.trim());
      return;
    }

    const savedKey = localStorage.getItem('sepam_pmu_access_key');
    const savedExpira = localStorage.getItem('sepam_pmu_access_expira_at');

    if (savedKey && savedExpira) {
      const expiraMs = parseInt(savedExpira, 10);
      const restantes = Math.floor((expiraMs - Date.now()) / 1000);

      if (restantes > 0) {
        this.claveActiva.set(savedKey);
        this.expiraAtTimestamp.set(expiraMs);
        this.segundosRestantes.set(restantes);
        this.accesoAutorizado.set(true);
        this.activarSuperUsuarioAutomatico();
        this.iniciarTimer();

        this.http.post<RespuestaVerificacion>(`${this.baseUrl}/api/auth/verificar-key`, { key: savedKey }).subscribe({
          next: (res) => {
            if (res.valido) {
              this.segundosRestantes.set(res.expira_en_segundos);
              if (res.token) {
                localStorage.setItem('sepam_session_token', res.token);
              }
              if (res.expira_at_timestamp) {
                this.expiraAtTimestamp.set(res.expira_at_timestamp);
                localStorage.setItem('sepam_pmu_access_expira_at', res.expira_at_timestamp.toString());
              }
            } else {
              this.cerrarSesionAcceso('Tu sesión de 2 horas ha expirado.');
            }
          },
          error: () => {}
        });
      } else {
        this.cerrarSesionAcceso();
      }
    }
  }

  entrarModoBrigadistaCampo() {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('sepam_modo_brigadista', '1');
    }
    this.esModoApkBrigadista.set(true);
    this.accesoAutorizado.set(true);
    const param = this.emergency.paramedicoActivo();
    if (param) {
      this.emergency.setUsuarioSesion(param, false);
    }
    this.ui.navegarAVista('movil', true);
  }

  salirModoBrigadistaAPmu() {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('sepam_modo_brigadista');
    }
    this.esModoApkBrigadista.set(false);
    const savedKey = typeof window !== 'undefined' ? localStorage.getItem('sepam_pmu_access_key') : null;
    if (!savedKey) {
      this.accesoAutorizado.set(false);
    }
    this.ui.navegarAVista('dashboard');
  }

  private aplicarSesionAutorizada(res: RespuestaVerificacion, claveFallback: string, onSuccess?: () => void) {
    const claveReal = res.clave || claveFallback;
    const expiraMs = res.expira_at_timestamp || (Date.now() + (res.expira_en_segundos * 1000));
    this.claveActiva.set(claveReal);
    this.expiraAtTimestamp.set(expiraMs);
    this.segundosRestantes.set(res.expira_en_segundos);
    this.esModoApkBrigadista.set(false);
    this.accesoAutorizado.set(true);
    this.errorMensaje.set(null);

    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('sepam_modo_brigadista');
      localStorage.setItem('sepam_pmu_access_key', claveReal);
      localStorage.setItem('sepam_pmu_access_expira_at', expiraMs.toString());
      if (res.token) {
        localStorage.setItem('sepam_session_token', res.token);
      }
    }

    this.activarSuperUsuarioAutomatico();
    this.iniciarTimer();
    if (onSuccess) onSuccess();
  }

  verificarClave(clave: string, onSuccess?: () => void) {
    if (!clave || !clave.trim()) {
      this.errorMensaje.set('Ingresa la clave de 2 horas enviada por el Bot de Telegram.');
      return;
    }

    this.cargando.set(true);
    this.errorMensaje.set(null);
    const claveNormalizada = clave.trim();

    this.http.post<RespuestaVerificacion>(`${this.baseUrl}/api/auth/verificar-key`, { key: claveNormalizada }).subscribe({
      next: (res) => {
        this.cargando.set(false);
        if (res.valido) {
          this.aplicarSesionAutorizada(res, claveNormalizada, onSuccess);
        } else {
          this.errorMensaje.set(res.mensaje || 'Clave incorrecta o vencida.');
        }
      },
      error: () => {
        this.cargando.set(false);
        this.errorMensaje.set('Sin conexión con el servidor de validación. Verifica la red del Puesto de Mando.');
      }
    });
  }

  verificarPinDirector(pin: string, onSuccess?: () => void) {
    if (!pin || !pin.trim()) return;
    this.cargando.set(true);
    this.errorMensaje.set(null);

    this.http.post<RespuestaVerificacion>(`${this.baseUrl}/api/auth/verificar-pin`, { pin: pin.trim() }).subscribe({
      next: (res) => {
        this.cargando.set(false);
        if (res.valido) {
          this.aplicarSesionAutorizada(res, res.clave || '', onSuccess);
        } else {
          this.errorMensaje.set(res.mensaje || 'PIN de Dirección incorrecto.');
        }
      },
      error: () => {
        this.cargando.set(false);
        this.errorMensaje.set('No se pudo validar el PIN con el servidor.');
      }
    });
  }

  generarClaveEmergencia(solicitadoPor: string = 'SuperAdmin PMU') {
    return this.http.post<RespuestaGeneracion>(
      `${this.baseUrl}/api/auth/generar-key`,
      { solicitado_por: solicitadoPor, duracion_horas: 2 },
      { headers: buildSepamHeaders() }
    );
  }

  cerrarSesionAcceso(motivo?: string) {
    this.detenerTimer();
    this.accesoAutorizado.set(false);
    this.esModoApkBrigadista.set(false);
    this.claveActiva.set(null);
    this.expiraAtTimestamp.set(null);
    this.segundosRestantes.set(0);
    this.ui.modoEdicionLego.set(false);
    this.emergency.cerrarSesionAInvitado();

    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('sepam_modo_brigadista');
      localStorage.removeItem('sepam_pmu_access_key');
      localStorage.removeItem('sepam_pmu_access_expira_at');
      localStorage.removeItem('sepam_session_token');
    }

    if (motivo) {
      this.errorMensaje.set(motivo);
    }
  }

  private iniciarTimer() {
    this.detenerTimer();
    this.intervalTimer = setInterval(() => {
      const exp = this.expiraAtTimestamp();
      if (!exp) return;
      const restantes = Math.floor((exp - Date.now()) / 1000);

      if (restantes <= 0) {
        this.cerrarSesionAcceso('Tiempo de sesión agotado (2 horas). Solicita una nueva clave en Telegram.');
      } else {
        this.segundosRestantes.set(restantes);
      }
    }, 1000);
  }

  private detenerTimer() {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }
}
