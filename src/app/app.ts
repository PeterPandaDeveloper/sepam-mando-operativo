import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterOutlet, NavigationEnd } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { HeaderComponent } from './components/header/header.component';
import { ReportModalComponent } from './components/report-modal/report-modal.component';
import { CustomizerSidebarComponent } from './components/customizer-sidebar/customizer-sidebar.component';
import { LoginModalComponent } from './components/login-modal/login-modal.component';
import { NetworkModalComponent } from './components/network-modal/network-modal.component';
import { AccessGuardModalComponent } from './components/access-guard-modal/access-guard-modal.component';
import { EmergencyService } from './services/emergency.service';
import { CustomizerService } from './services/customizer.service';
import { AccessAuthService } from './services/access-auth.service';

export type VistaOperativa = 'dashboard' | 'movil' | 'acv' | 'ambulancia' | 'admin';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    HeaderComponent,
    ReportModalComponent,
    CustomizerSidebarComponent,
    LoginModalComponent,
    NetworkModalComponent,
    AccessGuardModalComponent
  ],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements OnInit, OnDestroy {
  emergency = inject(EmergencyService);
  customizer = inject(CustomizerService);
  auth = inject(AccessAuthService);
  private router = inject(Router);

  vistaActiva = signal<VistaOperativa>('dashboard');
  mostrarModalReporte = signal(false);
  mostrarModalLogin = signal(false);
  mostrarModalRed = signal(false);

  private routerSub?: Subscription;

  private listenerCambiarVista = (e: Event) => {
    const detail = (e as CustomEvent).detail as VistaOperativa;
    this.navegarAVista(detail);
  };

  private listenerAbrirReporte = () => this.mostrarModalReporte.set(true);
  private listenerCerrarReporte = () => this.mostrarModalReporte.set(false);
  private listenerAbrirLogin = () => this.mostrarModalLogin.set(true);
  private listenerCerrarLogin = () => this.mostrarModalLogin.set(false);
  private listenerAbrirRed = () => this.mostrarModalRed.set(true);
  private listenerCerrarRed = () => this.mostrarModalRed.set(false);

  ngOnInit() {
    window.addEventListener('cambiar-vista', this.listenerCambiarVista);
    window.addEventListener('abrir-modal-reporte', this.listenerAbrirReporte);
    window.addEventListener('cerrar-modal-reporte', this.listenerCerrarReporte);
    window.addEventListener('abrir-modal-login', this.listenerAbrirLogin);
    window.addEventListener('cerrar-modal-login', this.listenerCerrarLogin);
    window.addEventListener('abrir-modal-red', this.listenerAbrirRed);
    window.addEventListener('cerrar-modal-red', this.listenerCerrarRed);

    this.sincronizarVistaConUrl(this.router.url);

    this.routerSub = this.router.events
      .pipe(filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd))
      .subscribe(ev => {
        this.sincronizarVistaConUrl(ev.urlAfterRedirects);
      });

    if (this.auth.esModoApkBrigadista()) {
      const path = this.router.url.split('?')[0].replace('/', '');
      if (!path || path === 'dashboard' || path === 'admin') {
        this.navegarAVista('movil');
      }
    }
  }

  private sincronizarVistaConUrl(url: string) {
    const limpio = (url.split('?')[0].replace(/^\/+/, '') || 'dashboard') as VistaOperativa;
    if (['dashboard', 'movil', 'acv', 'ambulancia', 'admin'].includes(limpio)) {
      if (this.auth.esModoApkBrigadista() && (limpio === 'dashboard' || limpio === 'admin')) {
        this.router.navigate(['/movil'], { queryParamsHandling: 'preserve' });
        return;
      }
      this.vistaActiva.set(limpio);
    }
  }

  navegarAVista(vista: VistaOperativa) {
    if (this.auth.esModoApkBrigadista() && (vista === 'dashboard' || vista === 'admin')) {
      vista = 'movil';
    }
    this.vistaActiva.set(vista);
    this.router.navigate(['/' + vista], { queryParamsHandling: 'preserve' });
  }

  ngOnDestroy() {
    this.routerSub?.unsubscribe();
    window.removeEventListener('cambiar-vista', this.listenerCambiarVista);
    window.removeEventListener('abrir-modal-reporte', this.listenerAbrirReporte);
    window.removeEventListener('cerrar-modal-reporte', this.listenerCerrarReporte);
    window.removeEventListener('abrir-modal-login', this.listenerAbrirLogin);
    window.removeEventListener('cerrar-modal-login', this.listenerCerrarLogin);
    window.removeEventListener('abrir-modal-red', this.listenerAbrirRed);
    window.removeEventListener('cerrar-modal-red', this.listenerCerrarRed);
  }
}
