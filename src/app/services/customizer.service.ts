import { Injectable, signal, effect, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { resolveApiBaseUrl, buildSepamHeaders } from './api-config.util';

export interface ThemeConfig {
  nombrePreset: string;
  colorHeader: string;
  colorHeaderTexto: string;
  colorFondo: string;
  colorTarjeta: string;
  colorTarjetaSecundaria: string;
  colorBorde: string;
  colorPrimario: string;
  colorPrimarioHover: string;
  colorTexto: string;
  colorTextoSecundario: string;
}

export type VisualType =
  | 'grafico_dona'
  | 'grafico_barras'
  | 'curva_tendencia'
  | 'gauge_radial'
  | 'tarjeta_kpi'
  | 'texto_markdown';

export type VisualDataSource =
  | 'triage_distribucion'
  | 'sectores_atenciones'
  | 'capacidad_camillas'
  | 'curva_horaria'
  | 'motivos_clinicos'
  | 'aforo_ocupacion'
  | 'manual';

export interface CustomWidget {
  id: string;
  titulo: string;
  subtitulo?: string;
  contenido: string;
  colorBorde: string;
  icono: string;
  visualType?: VisualType;
  dataSource?: VisualDataSource;
  colSpan?: 1 | 2 | 3;
  orden?: number;
}

export interface DynamicKpi {
  id: string;
  titulo: string;
  badgeTexto: string;
  badgeColor: 'emerald' | 'amber' | 'cyan' | 'red' | 'purple';
  tipoValor: 'metrica_personal' | 'metrica_atenciones' | 'metrica_traslados' | 'metrica_ambulancias' | 'manual';
  valorManual?: string;
  subtitulo1: string;
  subtitulo2: string;
  colorValor?: string;
}

export interface AppConfig {
  tema: ThemeConfig;
  textos: {
    nombreInstitucion: string;
    subtituloHeader: string;
    nombreEvento: string;
    ciudadSede: string;
    lugarRecinto: string;
    fechaHorario: string;
    nivelRiesgo: string;
    aforoTexto: string;
  };
  visibilidad: {
    bannerEvento: boolean;
    tarjetasKPI: boolean;
    lienzoPowerBI: boolean;
    sectoresOperativos: boolean;
    tablaActividad: boolean;
    graficaTriage: boolean;
  };
  kpis: DynamicKpi[];
  recuadrosPersonalizados: CustomWidget[];
}

@Injectable({
  providedIn: 'root'
})
export class CustomizerService {
  private http = inject(HttpClient);

  private get baseUrl(): string {
    return resolveApiBaseUrl();
  }

  presets: Record<string, ThemeConfig> = {
    'beige-verde': {
      nombrePreset: 'Clínico Beige & Verde (Oficial SEPAM)',
      colorHeader: '#07483b',
      colorHeaderTexto: '#ffffff',
      colorFondo: '#f5f4ed',
      colorTarjeta: '#ffffff',
      colorTarjetaSecundaria: '#edece4',
      colorBorde: '#d2dfd8',
      colorPrimario: '#07483b',
      colorPrimarioHover: '#0b5948',
      colorTexto: '#0d2822',
      colorTextoSecundario: '#405c54'
    },
    'tactico-dark': {
      nombrePreset: 'Táctico Militar / Concierto Dark (Modo Noche)',
      colorHeader: '#0b241e',
      colorHeaderTexto: '#f4f3ea',
      colorFondo: '#061814',
      colorTarjeta: '#0f2e27',
      colorTarjetaSecundaria: '#164036',
      colorBorde: '#1d5447',
      colorPrimario: '#10b981',
      colorPrimarioHover: '#059669',
      colorTexto: '#f4f3ea',
      colorTextoSecundario: '#94b8a8'
    },
    'hospital-azul': {
      nombrePreset: 'Hospitalario Azul & Blanco (MSP/911)',
      colorHeader: '#0f3c6e',
      colorHeaderTexto: '#ffffff',
      colorFondo: '#f0f4f8',
      colorTarjeta: '#ffffff',
      colorTarjetaSecundaria: '#e2e8f0',
      colorBorde: '#cbd5e1',
      colorPrimario: '#0284c7',
      colorPrimarioHover: '#0369a1',
      colorTexto: '#0f172a',
      colorTextoSecundario: '#475569'
    },
    'alto-contraste': {
      nombrePreset: 'Alto Contraste Hazard (Amarillo & Negro)',
      colorHeader: '#09090b',
      colorHeaderTexto: '#facc15',
      colorFondo: '#18181b',
      colorTarjeta: '#27272a',
      colorTarjetaSecundaria: '#3f3f46',
      colorBorde: '#facc15',
      colorPrimario: '#eab308',
      colorPrimarioHover: '#ca8a04',
      colorTexto: '#fafafa',
      colorTextoSecundario: '#d4d4d8'
    },
    'viper-neon': {
      nombrePreset: 'Cyberpunk Concierto (Neon & Magenta)',
      colorHeader: '#1e112a',
      colorHeaderTexto: '#38bdf8',
      colorFondo: '#0d0714',
      colorTarjeta: '#180e22',
      colorTarjetaSecundaria: '#271738',
      colorBorde: '#86198f',
      colorPrimario: '#d946ef',
      colorPrimarioHover: '#c026d3',
      colorTexto: '#fdf4ff',
      colorTextoSecundario: '#e879f9'
    },
    'rojo-cruzroja': {
      nombrePreset: 'Cruz Roja & Paramédicos 131',
      colorHeader: '#991b1b',
      colorHeaderTexto: '#ffffff',
      colorFondo: '#fef2f2',
      colorTarjeta: '#ffffff',
      colorTarjetaSecundaria: '#fee2e2',
      colorBorde: '#fca5a5',
      colorPrimario: '#dc2626',
      colorPrimarioHover: '#b91c1c',
      colorTexto: '#450a0a',
      colorTextoSecundario: '#7f1d1d'
    },
    'slate-titanium': {
      nombrePreset: 'Titanio Slate & Minimalista Operativo',
      colorHeader: '#1e293b',
      colorHeaderTexto: '#ffffff',
      colorFondo: '#f8fafc',
      colorTarjeta: '#ffffff',
      colorTarjetaSecundaria: '#f1f5f9',
      colorBorde: '#e2e8f0',
      colorPrimario: '#334155',
      colorPrimarioHover: '#1e293b',
      colorTexto: '#0f172a',
      colorTextoSecundario: '#64748b'
    }
  };

  kpisPorDefecto: DynamicKpi[] = [
    {
      id: 'kpi-personal',
      titulo: 'PERSONAL EN TERRENO',
      badgeTexto: 'ACTIVO',
      badgeColor: 'emerald',
      tipoValor: 'metrica_personal',
      subtitulo1: 'disponibles',
      subtitulo2: 'en atención',
      colorValor: '#07483b'
    },
    {
      id: 'kpi-atenciones',
      titulo: 'PACIENTES ATENDIDOS',
      badgeTexto: 'FILTRABLE',
      badgeColor: 'amber',
      tipoValor: 'metrica_atenciones',
      subtitulo1: 'Según filtro actual',
      subtitulo2: 'En seguimiento',
      colorValor: '#d97706'
    },
    {
      id: 'kpi-traslados',
      titulo: 'RUMBO A PUESTO MÉDICO',
      badgeTexto: 'ACV 1 y 2',
      badgeColor: 'cyan',
      tipoValor: 'metrica_traslados',
      subtitulo1: 'En camilla o silla',
      subtitulo2: 'Para clasificación',
      colorValor: '#0284c7'
    },
    {
      id: 'kpi-ambulancias',
      titulo: 'AMBULANCIAS LISTAS',
      badgeTexto: 'FLOTA MÓVIL',
      badgeColor: 'red',
      tipoValor: 'metrica_ambulancias',
      subtitulo1: 'Unidades operativas',
      subtitulo2: 'Traslado hospitalario',
      colorValor: '#dc2626'
    }
  ];

  widgetsPorDefecto: CustomWidget[] = [
    {
      id: 'w-triage-donut',
      titulo: 'Gravedad de Pacientes (Triage START)',
      subtitulo: 'Toca un color para filtrar toda la pantalla',
      contenido: 'Proporción en vivo según prioridad médica',
      colorBorde: '#07483b',
      icono: '',
      visualType: 'grafico_dona',
      dataSource: 'triage_distribucion',
      colSpan: 1
    },
    {
      id: 'w-sector-bars',
      titulo: 'Emergencias por Zona del Evento',
      subtitulo: 'Toca una barra para ver solo esa zona',
      contenido: 'Comparativa de carga operativa por ubicación',
      colorBorde: '#f59e0b',
      icono: '',
      visualType: 'grafico_barras',
      dataSource: 'sectores_atenciones',
      colSpan: 1
    },
    {
      id: 'w-beds-gauge',
      titulo: 'Ocupación de Camillas (ACV 1 y 2)',
      subtitulo: 'Capacidad disponible en carpas médicas',
      contenido: 'Medidor de saturación de puestos médicos',
      colorBorde: '#10b981',
      icono: '',
      visualType: 'gauge_radial',
      dataSource: 'capacidad_camillas',
      colSpan: 1
    },
    {
      id: 'w-hourly-spark',
      titulo: 'Evolución de Ingresos por Hora y Causa',
      subtitulo: 'Toca un motivo clínico para filtrar pacientes',
      contenido: 'Tendencia horaria real y principales diagnósticos',
      colorBorde: '#0284c7',
      icono: '',
      visualType: 'curva_tendencia',
      dataSource: 'curva_horaria',
      colSpan: 2
    },
    {
      id: 'w-consigna',
      titulo: 'Avisos e Instrucciones del Mando',
      subtitulo: 'Notas importantes para supervisores',
      contenido: '• Prioridad máxima en Zona C (Escenario y Foso).\n• Ambulancia ALFA-01 lista en Puerta Norte.\n• Para emergencias críticas presionar botón rojo superior.',
      colorBorde: '#07483b',
      icono: '',
      visualType: 'texto_markdown',
      dataSource: 'manual',
      colSpan: 1
    }
  ];

  private crearConfigPorDefecto(): AppConfig {
    return {
      tema: { ...this.presets['beige-verde'] },
      textos: {
        nombreInstitucion: 'SEPAM SISTEMA DE MANDO',
        subtituloHeader: 'ECUADOR',
        nombreEvento: 'OPERATIVO MASIVO SEPAM',
        ciudadSede: 'QUITO',
        lugarRecinto: 'Estadio Olímpico Atahualpa',
        fechaHorario: '30 de septiembre de 2026 • 16:00 - 23:30',
        nivelRiesgo: 'Alto',
        aforoTexto: '~28,000 pers.'
      },
      visibilidad: {
        bannerEvento: true,
        tarjetasKPI: true,
        lienzoPowerBI: true,
        sectoresOperativos: true,
        tablaActividad: true,
        graficaTriage: true
      },
      kpis: [...this.kpisPorDefecto],
      recuadrosPersonalizados: [...this.widgetsPorDefecto]
    };
  }

  config = signal<AppConfig>(this.crearConfigPorDefecto());
  sidebarAbierto = signal(false);

  constructor() {
    this.cargarConfiguracionGuardada();

    effect(() => {
      this.aplicarVariablesCSS(this.config().tema);
    });

    this.cargarDesdeServidor();
  }

  /** Normaliza cualquier JSON parcial o heredado garantizando cero errores de propiedades undefined */
  private sanitizarConfig(raw: any): AppConfig | null {
    if (!raw || typeof raw !== 'object') return null;
    const base = this.crearConfigPorDefecto();

    let temaFinal: ThemeConfig = { ...base.tema };
    if (typeof raw.tema === 'string') {
      const claveMapa: Record<string, string> = {
        tactico_oscuro: 'tactico-dark',
        'tactico-dark': 'tactico-dark',
        'beige-verde': 'beige-verde',
        'hospital-azul': 'hospital-azul',
        'alto-contraste': 'alto-contraste',
        'viper-neon': 'viper-neon',
        'rojo-cruzroja': 'rojo-cruzroja',
        'slate-titanium': 'slate-titanium'
      };
      const presetKey = claveMapa[raw.tema] || 'beige-verde';
      temaFinal = { ...this.presets[presetKey] };
    } else if (raw.tema && typeof raw.tema === 'object' && raw.tema.colorHeader) {
      temaFinal = { ...base.tema, ...raw.tema };
    } else {
      return null;
    }

    const textosFinal = {
      ...base.textos,
      ...(raw.textos && typeof raw.textos === 'object' ? raw.textos : {})
    };

    const visibilidadFinal = {
      ...base.visibilidad,
      ...(raw.visibilidad && typeof raw.visibilidad === 'object' ? raw.visibilidad : {})
    };

    const kpisValidos = Array.isArray(raw.kpis) && raw.kpis.length > 0 && raw.kpis[0]?.tipoValor
      ? raw.kpis
      : [...this.kpisPorDefecto];

    const widgetsValidos = Array.isArray(raw.recuadrosPersonalizados)
      && raw.recuadrosPersonalizados.length > 0
      && raw.recuadrosPersonalizados.every((w: any) => w && typeof w.titulo === 'string' && ('visualType' in w || 'contenido' in w))
      ? raw.recuadrosPersonalizados
      : [...this.widgetsPorDefecto];

    return {
      tema: temaFinal,
      textos: textosFinal,
      visibilidad: visibilidadFinal,
      kpis: kpisValidos,
      recuadrosPersonalizados: widgetsValidos
    };
  }

  sincronizarTextosConEvento(ev: {
    nombre: string;
    ciudad: string;
    lugar: string;
    fecha: string;
    horario: string;
    riesgo: string;
    aforoEstimado: number;
  }) {
    this.config.update(c => ({
      ...c,
      textos: {
        ...c.textos,
        nombreEvento: ev.nombre || c.textos.nombreEvento,
        ciudadSede: ev.ciudad || c.textos.ciudadSede,
        lugarRecinto: ev.lugar || c.textos.lugarRecinto,
        fechaHorario: ev.horario ? `${ev.fecha} • ${ev.horario}` : ev.fecha,
        nivelRiesgo: ev.riesgo || c.textos.nivelRiesgo,
        aforoTexto: ev.aforoEstimado ? `~${ev.aforoEstimado.toLocaleString('es-EC')} pers.` : c.textos.aforoTexto
      }
    }));
  }

  toggleSidebar() {
    this.sidebarAbierto.update(v => !v);
  }

  abrirSidebar() {
    this.sidebarAbierto.set(true);
  }

  cerrarSidebar() {
    this.sidebarAbierto.set(false);
  }

  aplicarPreset(nombreClave: string) {
    const preset = this.presets[nombreClave];
    if (preset) {
      this.config.update(c => ({
        ...c,
        tema: { ...preset }
      }));
      this.guardarEnLocalStorage();
      this.guardarEnServidor();
    }
  }

  actualizarColor(propiedad: keyof ThemeConfig, valorHex: string) {
    this.config.update(c => ({
      ...c,
      tema: {
        ...c.tema,
        [propiedad]: valorHex
      }
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  actualizarTexto(campo: keyof AppConfig['textos'], nuevoValor: string) {
    this.config.update(c => ({
      ...c,
      textos: {
        ...c.textos,
        [campo]: nuevoValor
      }
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  toggleVisibilidad(seccion: keyof AppConfig['visibilidad']) {
    this.config.update(c => ({
      ...c,
      visibilidad: {
        ...c.visibilidad,
        [seccion]: !c.visibilidad[seccion]
      }
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  agregarRecuadroPersonalizado(
    titulo: string,
    contenido: string,
    icono: string = '',
    visualType: VisualType = 'grafico_dona',
    dataSource: VisualDataSource = 'triage_distribucion',
    colSpan: 1 | 2 | 3 = 1,
    subtitulo: string = 'Interactivo en tiempo real'
  ) {
    const nuevo: CustomWidget = {
      id: `w-${Date.now().toString(36)}`,
      titulo,
      subtitulo,
      contenido,
      colorBorde: this.config().tema.colorPrimario,
      icono,
      visualType,
      dataSource,
      colSpan
    };
    this.config.update(c => ({
      ...c,
      recuadrosPersonalizados: [...c.recuadrosPersonalizados, nuevo]
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  editarRecuadroPersonalizado(id: string, cambios: Partial<CustomWidget>) {
    this.config.update(c => ({
      ...c,
      recuadrosPersonalizados: c.recuadrosPersonalizados.map(w => w.id === id ? { ...w, ...cambios } : w)
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  rotarTipoVisualWidget(id: string) {
    const ordenTipos: VisualType[] = [
      'grafico_dona',
      'grafico_barras',
      'curva_tendencia',
      'gauge_radial',
      'texto_markdown'
    ];
    this.config.update(c => ({
      ...c,
      recuadrosPersonalizados: c.recuadrosPersonalizados.map(w => {
        if (w.id === id) {
          const actualIdx = ordenTipos.indexOf(w.visualType || 'grafico_dona');
          const sigTipo = ordenTipos[(actualIdx + 1) % ordenTipos.length];
          return { ...w, visualType: sigTipo };
        }
        return w;
      })
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  rotarTamanoWidget(id: string) {
    this.config.update(c => ({
      ...c,
      recuadrosPersonalizados: c.recuadrosPersonalizados.map(w => {
        if (w.id === id) {
          const nextSpan = w.colSpan === 1 ? 2 : (w.colSpan === 2 ? 3 : 1);
          return { ...w, colSpan: nextSpan as 1 | 2 | 3 };
        }
        return w;
      })
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  eliminarRecuadroPersonalizado(id: string) {
    this.config.update(c => ({
      ...c,
      recuadrosPersonalizados: c.recuadrosPersonalizados.filter(w => w.id !== id)
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  moverWidget(id: string, direccion: 'arriba' | 'abajo') {
    const widgets = [...this.config().recuadrosPersonalizados];
    const index = widgets.findIndex(w => w.id === id);
    if (index === -1) return;

    if (direccion === 'arriba' && index > 0) {
      [widgets[index], widgets[index - 1]] = [widgets[index - 1], widgets[index]];
    } else if (direccion === 'abajo' && index < widgets.length - 1) {
      [widgets[index], widgets[index + 1]] = [widgets[index + 1], widgets[index]];
    }

    this.config.update(c => ({
      ...c,
      recuadrosPersonalizados: widgets
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  cambiarColSpan(id: string, colSpan: 1 | 2 | 3) {
    this.editarRecuadroPersonalizado(id, { colSpan });
  }

  agregarKpi(kpi: Omit<DynamicKpi, 'id'>) {
    const id = `kpi-${Date.now().toString(36)}`;
    const nuevo: DynamicKpi = { ...kpi, id };
    this.config.update(c => ({
      ...c,
      kpis: [...(c.kpis || []), nuevo]
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  editarKpi(id: string, cambios: Partial<DynamicKpi>) {
    this.config.update(c => ({
      ...c,
      kpis: (c.kpis || []).map(k => k.id === id ? { ...k, ...cambios } : k)
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  moverKpi(id: string, direccion: 'izq' | 'der') {
    this.config.update(c => {
      const lista = [...(c.kpis || [])];
      const idx = lista.findIndex(k => k.id === id);
      if (idx === -1) return c;
      const targetIdx = direccion === 'izq' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= lista.length) return c;
      [lista[idx], lista[targetIdx]] = [lista[targetIdx], lista[idx]];
      return { ...c, kpis: lista };
    });
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  eliminarKpi(id: string) {
    this.config.update(c => ({
      ...c,
      kpis: (c.kpis || []).filter(k => k.id !== id)
    }));
    this.guardarEnLocalStorage();
    this.guardarEnServidor();
  }

  guardarEnLocalStorage() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('sepam_app_custom_config_v5', JSON.stringify(this.config()));
    } catch {}
  }

  guardarEnServidor() {
    try {
      this.http.post(
        `${this.baseUrl}/api/config-ui`,
        { config: this.config(), usuario: 'Super Usuario PMU' },
        { headers: buildSepamHeaders() }
      ).subscribe({
        next: () => {},
        error: () => {}
      });
    } catch {}
  }

  cargarDesdeServidor() {
    try {
      this.http.get<any>(`${this.baseUrl}/api/config-ui`).subscribe({
        next: (serverConfig) => {
          const validada = this.sanitizarConfig(serverConfig);
          if (validada) {
            this.config.set(validada);
            this.guardarEnLocalStorage();
          }
        },
        error: () => {}
      });
    } catch {}
  }

  restaurarPorDefecto() {
    this.config.set(this.crearConfigPorDefecto());
    if (typeof window !== 'undefined') {
      localStorage.removeItem('sepam_app_custom_config');
      localStorage.removeItem('sepam_app_custom_config_v5');
    }
    this.guardarEnServidor();
  }

  private cargarConfiguracionGuardada() {
    if (typeof window === 'undefined') return;
    try {
      // Limpiar clave legacy para asegurar por defecto la paleta oficial Beige Clínico & Verde Bosque SEPAM
      localStorage.removeItem('sepam_app_custom_config');
      const guardada = localStorage.getItem('sepam_app_custom_config_v5');
      if (guardada) {
        const validada = this.sanitizarConfig(JSON.parse(guardada));
        if (validada) {
          this.config.set(validada);
        } else {
          localStorage.removeItem('sepam_app_custom_config_v5');
        }
      }
    } catch {
      localStorage.removeItem('sepam_app_custom_config_v5');
    }
  }

  private aplicarVariablesCSS(tema: ThemeConfig) {
    if (typeof document !== 'undefined' && tema) {
      const root = document.documentElement;
      root.style.setProperty('--bg-main', tema.colorFondo);
      root.style.setProperty('--bg-card', tema.colorTarjeta);
      root.style.setProperty('--bg-card-secondary', tema.colorTarjetaSecundaria || '#edece4');
      root.style.setProperty('--border-color', tema.colorBorde);
      root.style.setProperty('--brand-dark-green', tema.colorHeader);
      root.style.setProperty('--brand-forest', tema.colorPrimario);
      root.style.setProperty('--color-header-text', tema.colorHeaderTexto || '#ffffff');
      root.style.setProperty('--text-primary', tema.colorTexto);
      root.style.setProperty('--text-secondary', tema.colorTextoSecundario);

      document.body.style.backgroundColor = tema.colorFondo;
      document.body.style.color = tema.colorTexto;
    }
  }
}
