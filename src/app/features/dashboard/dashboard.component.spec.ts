import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { DashboardComponent } from './dashboard.component';
import { provideBackendTesting } from '../../core/backend/testing/provide-backend-testing';
import { SortieWithRelations } from '../../core/models/sortie.model';

describe('DashboardComponent', () => {
  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideBackendTesting(),
        provideRouter([]),
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
      ],
      imports: [DashboardComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('le filtre « Célibataires » ne garde que ces sorties, avec les autres filtres', () => {
    const future = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    const sortie = (id: string, extra: Partial<SortieWithRelations>) =>
      ({
        id,
        title: id,
        theme_id: 'resto',
        date: future,
        location: 'Rennes',
        price: 0,
        is_premium: false,
        image_source: 'default',
        status: 'published',
        themes: null,
        profiles: null,
        ...extra,
      }) as SortieWithRelations;
    component.sorties.set([
      sortie('celib-gratuite', { is_celibataires: true }),
      sortie('celib-payante', { is_celibataires: true, price: 12 }),
      sortie('classique', {}),
    ]);
    component.onFiltersChanged({ celibataires: true });
    expect(component.sortiesFiltrees().map((s) => s.id)).toEqual([
      'celib-gratuite',
      'celib-payante',
    ]);
    component.onFiltersChanged({ celibataires: true, prix: 'gratuit' });
    expect(component.sortiesFiltrees().map((s) => s.id)).toEqual(['celib-gratuite']);
    component.onFiltersChanged({});
    expect(component.sortiesFiltrees()).toHaveLength(3);
  });
});
