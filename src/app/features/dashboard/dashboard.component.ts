import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
} from '@angular/core';

import { ActivatedRoute, Router, RouterModule, NavigationStart } from '@angular/router';
import { Subscription } from 'rxjs';
import {
  Filters,
  matchesPeriod,
  matchesPlace,
  ThemeOption,
} from '../../core/components/navbar-filters/navbar-filters.component';
import { inTown, townsOf } from '../../core/utils/towns';
import { SortieService } from '../../core/services/sortie.service';
import { FavoriService } from '../../core/services/favori.service';
import { AuthService } from '../../core/services/auth.service';
import { ProfileService } from '../../core/services/profile.service';
import { DrawerService } from '../../core/services/drawer.service';
import { InscriptionService, InscriptionStatus } from '../../core/services/inscription.service';
import { RepositoryError } from '../../core/repositories/repository.types';
import { SortieWithRelations } from '../../core/models/sortie.model';
import { SortieDrawerComponent } from '../sorties/sortie-drawer/sortie-drawer.component';
import { isPremiumMember } from '../../core/utils/premium';
import { distanceKm } from '../../core/utils/distance';
import { SortiesMapComponent } from './sorties-map/sorties-map.component';
import { ClickableDirective } from '../../core/directives/clickable.directive';
import { ProfileLinkDirective } from '../../core/directives/profile-link.directive';

export interface SortieGroup {
  dateLabel: string;
  sorties: SortieWithRelations[];
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    ProfileLinkDirective,
    ClickableDirective,
    RouterModule,
    SortieDrawerComponent,
    SortiesMapComponent,
  ],
  templateUrl: './dashboard.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit, OnDestroy {
  private sortieService = inject(SortieService);
  private favoriService = inject(FavoriService);
  private authService = inject(AuthService);
  private profileService = inject(ProfileService);
  private drawerService = inject(DrawerService);
  private inscriptionService = inject(InscriptionService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  private routerSub!: Subscription;
  private drawerSub!: Subscription;
  private querySub?: Subscription;
  readonly sorties = signal<SortieWithRelations[]>([]);
  /** Filtres choisis dans la barre : la liste affichée en découle. */
  readonly filters = signal<Filters>({});
  readonly loading = signal(true);
  readonly error = signal('');
  /** Petit message au-dessus de la liste (ex. sortie d'une notification introuvable). */
  readonly notice = signal('');
  readonly viewMode = signal<'grid' | 'list' | 'map'>('grid');
  /** Position du membre, connue quand le filtre « Autour de moi » est actif (pas une ville). */
  readonly myPosition = computed(() => {
    const { autour, ou } = this.filters();
    return autour && !ou ? { lat: autour.lat, lng: autour.lng } : null;
  });
  readonly favorisIds = signal<Set<string>>(new Set());
  readonly userId = signal('');
  readonly userRole = signal('user');
  readonly userIsPremium = signal(false);
  readonly selectedSortie = signal<SortieWithRelations | null>(null);
  readonly drawerOpen = signal(false);
  /** Refus du serveur à « Je participe », affiché dans la fiche. */
  readonly joinError = signal<RepositoryError | null>(null);
  readonly inscriptionStatus = signal<InscriptionStatus>('none');
  readonly availableThemes = signal<ThemeOption[]>([]);
  readonly availableLocations = signal<string[]>([]);

  // ── Recherche de l'accueil ────────────────────────────────
  /** « Une envie, une ville… » : cherche dans le titre, le lieu, le thème et la description. */
  readonly query = signal('');
  /** Ville choisie dans le menu (vide : toutes les villes). */
  readonly town = signal('');
  /** Menu des dates : '', today, weekend, week, month, past, ou custom (dates précises). */
  readonly period = signal('');
  /** Pastille choisie : '' (tout), 'celibataires' ou l'identifiant d'un thème. */
  readonly chip = signal('');
  /** Panneau « Filtres » déplié. */
  readonly filtersOpen = signal(false);
  /** « Autour de moi » : rayon en km (0 : partout). */
  readonly radius = signal(0);
  readonly locating = signal(false);
  readonly locateError = signal(false);
  readonly membersCount = signal(0);

  /** Villes des sorties, pour le menu « Toutes les villes ». */
  readonly towns = computed(() => townsOf(this.availableLocations()).map((t) => t.name));

  /** Sorties à venir, pour « 20 sorties · 80 membres ». */
  readonly upcomingCount = computed(() => {
    const now = Date.now();
    return this.sorties().filter((s) => new Date(s.date).getTime() >= now).length;
  });

  /** Filtres actifs dans le panneau « Filtres » (gratuit, autour de moi, dates précises). */
  readonly moreFiltersCount = computed(() => {
    const f = this.filters();
    let n = 0;
    if (f.prix === 'gratuit') n++;
    if (f.autour) n++;
    if (this.period() === 'custom') n++;
    return n;
  });

  ngOnDestroy() {
    this.routerSub?.unsubscribe();
    this.drawerSub?.unsubscribe();
    this.querySub?.unsubscribe();
  }

  async ngOnInit() {
    this.routerSub = this.router.events.subscribe((event) => {
      // Rester sur le tableau de bord (ex. ?sortie=… d'une notification) ne ferme pas la fiche.
      if (event instanceof NavigationStart && !event.url.startsWith('/dashboard')) {
        this.closeDrawer();
      }
    });
    this.drawerSub = this.drawerService.closeAll$.subscribe(() => this.closeDrawer());
    const {
      data: { user },
    } = await this.authService.getUser();
    if (user) {
      this.userId.set(user.id);
      const [favoris, profile] = await Promise.all([
        this.favoriService.getFavoris(user.id),
        this.profileService.getMyProfile(user.id),
      ]);
      this.favorisIds.set(new Set(favoris));
      this.profileService.countMembers().then((n) => this.membersCount.set(n));
      if (profile.data?.view_mode) this.viewMode.set(profile.data.view_mode);
      if (profile.data?.role) this.userRole.set(profile.data.role);
      this.userIsPremium.set(isPremiumMember(profile.data));
    }

    const { data, error } = await this.sortieService.getAllSorties();
    this.loading.set(false);
    if (error) {
      this.error.set(`Erreur : ${error.message}`);
      console.error('Erreur de chargement des sorties :', error);
      return;
    }
    const sorties = (data as SortieWithRelations[]) ?? [];

    this.sorties.set(sorties);

    // Extraire thèmes et villes uniques pour les filtres
    const themesMap = new Map<string, ThemeOption>();
    const locationsSet = new Set<string>();
    for (const s of sorties) {
      if (s.theme_id && s.themes)
        themesMap.set(s.theme_id, { id: s.theme_id, name: s.themes.name, icon: s.themes.icon });
      if (s.location) locationsSet.add(s.location);
    }
    this.availableThemes.set([...themesMap.values()]);
    this.availableLocations.set([...locationsSet].sort());

    // Lien d'une notification : /dashboard?sortie=<id> ouvre directement la fiche de la sortie.
    this.querySub = this.route.queryParamMap.subscribe((params) => {
      const id = params.get('sortie');
      if (id) this.openFromLink(id);
    });
  }

  private async openFromLink(id: string) {
    const sortie =
      this.sorties().find((s) => s.id === id) ?? (await this.sortieService.getSortie(id));
    // On retire ?sortie= de l'adresse : la même notification pourra rouvrir la fiche plus tard.
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { sortie: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (sortie) {
      this.openDrawer(sortie);
    } else {
      this.notice.set("Cette sortie n'existe plus ou n'est plus visible.");
    }
  }

  async openDrawer(sortie: SortieWithRelations) {
    this.joinError.set(null);
    this.selectedSortie.set(sortie);
    this.drawerOpen.set(true);
    if (this.userId()) {
      this.inscriptionStatus.set(
        await this.inscriptionService.getInscriptionStatus(this.userId(), sortie.id),
      );
    }
  }

  closeDrawer() {
    this.drawerOpen.set(false);
    this.selectedSortie.set(null);
  }

  async onFavoriFromDrawer(sortieId: string) {
    await this.toggleFavori(new Event('click'), sortieId);
  }

  async onRejoindre(sortieId: string) {
    if (!this.userId()) return;
    // Un invité qui accepte avait déjà sa place comptée.
    const wasInvited = this.inscriptionStatus() === 'invited';
    this.joinError.set(null);
    const { error, status } = await this.inscriptionService.rejoindre(this.userId(), sortieId);
    if (error) this.joinError.set(error);
    if (!error && status) {
      this.inscriptionStatus.set(status);
      if (status === 'pending' && !wasInvited) {
        this.adjustInscriptions(sortieId, 1);
      }
    }
  }

  async onQuitter(sortieId: string) {
    if (!this.userId()) return;
    const wasWaiting = this.inscriptionStatus() === 'waiting';
    const { error } = await this.inscriptionService.quitter(this.userId(), sortieId);
    if (!error) {
      this.inscriptionStatus.set('none');
      if (!wasWaiting) {
        this.adjustInscriptions(sortieId, -1);
      }
    }
  }

  /** Met à jour le nombre d'inscrits d'une sortie, dans la liste et dans le tiroir. */
  private adjustInscriptions(sortieId: string, delta: number) {
    const bump = (s: SortieWithRelations) =>
      s.id === sortieId && s.inscriptionsCount !== undefined
        ? { ...s, inscriptionsCount: s.inscriptionsCount + delta }
        : s;
    this.sorties.set(this.sorties().map(bump));
    this.selectedSortie.update((s) => (s ? bump(s) : s));
  }

  async onSupprimer(sortieId: string) {
    if (!this.userId() || !this.selectedSortie()) return;
    // La confirmation est demandée dans le tiroir de la sortie.

    const { error } = await this.sortieService.deleteSortie(sortieId);

    if (!error) {
      this.sorties.set(this.sorties().filter((s) => s.id !== sortieId));
      this.closeDrawer();
    }
  }

  async toggleFavori(event: Event, sortieId: string) {
    event.stopPropagation();
    if (!this.userId()) return;

    const next = new Set(this.favorisIds());
    const wasFavori = next.has(sortieId);
    if (wasFavori) next.delete(sortieId);
    else next.add(sortieId);
    this.favorisIds.set(next);
    if (wasFavori) await this.favoriService.removeFavori(this.userId(), sortieId);
    else await this.favoriService.addFavori(this.userId(), sortieId);
  }

  isFavori(sortieId: string): boolean {
    return this.favorisIds().has(sortieId);
  }

  /** Sorties affichées qui n'ont pas de position (absentes de la carte). */
  readonly sansPosition = computed(
    () =>
      this.sortiesFiltrees().filter((s) => !s.locked && (s.lat == null || s.lng == null)).length,
  );

  /** Distance d'une sortie au membre (null sans position connue). */
  distanceOf(sortie: SortieWithRelations): number | null {
    const me = this.myPosition();
    if (!me || sortie.lat == null || sortie.lng == null) return null;
    return distanceKm(me, { lat: sortie.lat, lng: sortie.lng });
  }

  onFiltersChanged(filters: Filters) {
    this.filters.set(filters);
  }

  private patchFilters(patch: Partial<Filters>) {
    this.filters.update((f) => ({ ...f, ...patch }));
  }

  /** Pastilles : un thème, les sorties entre célibataires, ou tout. */
  setChip(value: string) {
    this.chip.set(value);
    this.patchFilters({
      themeIds: value && value !== 'celibataires' ? [value] : undefined,
      celibataires: value === 'celibataires' || undefined,
    });
  }

  /** Menu des dates : remplit la période correspondante (heure du téléphone). */
  setPeriod(value: string) {
    this.period.set(value);
    const now = new Date();
    const day = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const plus = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
    let range: Partial<Filters> = {
      dateDebut: undefined,
      dateFin: undefined,
      quickPeriod: undefined,
    };
    if (value === 'past') range = { ...range, quickPeriod: 'past' };
    if (value === 'today') range = { ...range, dateDebut: day(now), dateFin: day(now) };
    if (value === 'week') range = { ...range, dateDebut: day(now), dateFin: day(plus(6)) };
    if (value === 'month') {
      range = {
        ...range,
        dateDebut: day(now),
        dateFin: day(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
      };
    }
    if (value === 'weekend') {
      // Du samedi au dimanche qui viennent (aujourd'hui si on est déjà le week-end).
      const weekday = now.getDay(); // 0 dimanche … 6 samedi
      const start = weekday === 0 ? 0 : weekday === 6 ? 0 : 6 - weekday;
      const end = weekday === 0 ? 0 : start + 1;
      range = { ...range, dateDebut: day(plus(start)), dateFin: day(plus(end)) };
    }
    this.patchFilters(range);
  }

  /** Dates précises du panneau « Filtres ». */
  setDates(debut: string, fin: string) {
    this.period.set(debut || fin ? 'custom' : '');
    this.patchFilters({
      dateDebut: debut || undefined,
      dateFin: fin || undefined,
      quickPeriod: undefined,
    });
  }

  setGratuit(on: boolean) {
    this.patchFilters({ prix: on ? 'gratuit' : undefined });
  }

  /** « Autour de moi » : demande la position, puis garde les sorties dans le rayon. */
  async setRadius(km: number) {
    this.radius.set(km);
    this.locateError.set(false);
    if (!km) {
      this.patchFilters({ autour: undefined, ou: undefined });
      return;
    }
    const current = this.filters().autour;
    if (current) {
      this.patchFilters({ autour: { ...current, km } });
      return;
    }
    this.locating.set(true);
    const position = await locate();
    this.locating.set(false);
    if (!position) {
      this.locateError.set(true);
      this.radius.set(0);
      return;
    }
    this.patchFilters({ autour: { km, ...position }, ou: undefined });
  }

  /** Efface la recherche et tous les filtres. */
  resetAll() {
    this.query.set('');
    this.town.set('');
    this.period.set('');
    this.chip.set('');
    this.radius.set(0);
    this.locateError.set(false);
    this.filters.set({});
  }

  readonly sortiesFiltrees = computed<SortieWithRelations[]>(() => {
    const filters = this.filters();
    const town = this.town();
    const query = normalize(this.query().trim());
    const now = new Date();
    return this.sorties().filter((s) => {
      if (filters.themeIds?.length && !filters.themeIds.includes(s.theme_id ?? '')) return false;
      if (!matchesPlace(s, filters)) return false;
      if (!matchesPeriod(s.date, filters, now)) return false;
      // Prix inconnu pour une sortie Premium vue en aperçu : elle sort du filtre de prix.
      if (filters.prix && s.locked) return false;
      if (filters.prix === 'gratuit' && s.price > 0) return false;
      if (filters.prix === 'payant' && s.price === 0) return false;
      if (filters.celibataires && !s.is_celibataires) return false;
      if (town && !inTown(s.location, town)) return false;
      if (query && !normalize(searchText(s)).includes(query)) return false;
      return true;
    });
  });

  readonly groupes = computed<SortieGroup[]>(() => {
    return this.grouperParDate(this.sortiesFiltrees());
  });

  private grouperParDate(sorties: SortieWithRelations[]): SortieGroup[] {
    const map = new Map<string, SortieWithRelations[]>();
    for (const s of sorties) {
      const d = new Date(s.date);
      const key = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      const label = key
        .split(' ')
        .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      if (!map.has(label)) map.set(label, []);
      map.get(label)!.push(s);
    }
    return Array.from(map.entries()).map(([dateLabel, sorties]) => ({ dateLabel, sorties }));
  }

  async setViewMode(mode: 'grid' | 'list' | 'map') {
    this.viewMode.set(mode);
    // La carte n'est pas retenue : on revient à la grille ou à la liste au prochain passage.
    if (mode !== 'map' && this.userId()) {
      await this.profileService.updateMyProfile(this.userId(), { view_mode: mode });
    }
  }

  formatHeure(dateStr: string): string {
    return new Date(dateStr).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  /** Date des grandes cartes : « MERCREDI 18 NOVEMBRE · 19:00 » (mise en capitales par le style). */
  formatDateCarte(dateStr: string): string {
    const d = new Date(dateStr);
    const jour = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    return `${jour} · ${this.formatHeure(dateStr)}`;
  }

  formatDateCourte(dateStr: string): string {
    const d = new Date(dateStr);
    const j = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    return j
      .split(' ')
      .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  formatDate(dateStr: string): string {
    const d = new Date(dateStr);
    const j = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    const label = j
      .split(' ')
      .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    return `${label} - ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  }
}

/** Sans accents ni majuscules : « Apéro » se trouve en tapant « apero ». */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Ce que la recherche « Une envie, une ville… » parcourt pour une sortie. */
function searchText(s: SortieWithRelations): string {
  return [s.title, s.location, s.themes?.name, s.theme_custom, s.description]
    .filter(Boolean)
    .join(' ');
}

/** Position du téléphone (null si refusée ou indisponible). */
function locate(): Promise<{ lat: number; lng: number } | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    ),
  );
}
