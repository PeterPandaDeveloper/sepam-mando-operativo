import { Routes } from '@angular/router';
import { DashboardComponent } from './components/dashboard/dashboard.component';
import { ParamedicMobileComponent } from './components/paramedic-mobile/paramedic-mobile.component';
import { MedicalAcvComponent } from './components/medical-acv/medical-acv.component';
import { AmbulanceComponent } from './components/ambulance/ambulance.component';
import { AdminPanelComponent } from './components/admin-panel/admin-panel.component';

export const routes: Routes = [
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'dashboard', component: DashboardComponent, title: 'SEPAM • Centro de Mando' },
  { path: 'movil', component: ParamedicMobileComponent, title: 'SEPAM • Brigadista de Campo' },
  { path: 'acv', component: MedicalAcvComponent, title: 'SEPAM • Puestos Médicos (ACV)' },
  { path: 'ambulancia', component: AmbulanceComponent, title: 'SEPAM • Control de Ambulancias' },
  { path: 'admin', component: AdminPanelComponent, title: 'SEPAM • Administración y Flota' },
  { path: '**', redirectTo: 'dashboard' }
];
