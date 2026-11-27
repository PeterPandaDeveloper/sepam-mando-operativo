import { Component, inject, OnInit, OnDestroy } from '@angular/core';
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
import { UiStateService, VistaOperativa } from './services/ui-state.service';

export type { VistaOperativa };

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
  ui = inject(UiStateService);
  private router = inject(Router);

  vistaActiva = this.ui.vistaActiva;
  mostrarModalReporte = this.ui.modalReporteAbierto;
  mostrarModalLogin = this.ui.modalLoginAbierto;
  mostrarModalRed = this.ui.modalRedAbierto;

  private routerSub?: Subscription;

  ngOnInit() {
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
        this.ui.navegarAVista('movil', true);
        return;
      }
      this.ui.vistaActiva.set(limpio);
    }
  }

  navegarAVista(vista: VistaOperativa) {
    this.ui.navegarAVista(vista, this.auth.esModoApkBrigadista());
  }

  ngOnDestroy() {
    this.routerSub?.unsubscribe();
  }
}
