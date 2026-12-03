import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Subscription, firstValueFrom } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { GeoService, GeoFullPlace } from '../../../core/services/geo.service';
import { AuthService } from '../../../core/services/auth.service';
import { ProfileService } from '../../../core/services/profile.service';
import { SettingsService } from '../../../core/services/settings.service';
import { SortieService } from '../../../core/services/sortie.service';
import { ThemeService } from '../../../core/services/theme.service';
import { OTHER_THEME_ID, Theme, ThemeImage } from '../../../core/models/theme.model';
import { InviteCandidate, Sortie } from '../../../core/models/sortie.model';
import { SortieImageUploadComponent } from '../sortie-image-upload/sortie-image-upload.component';
import { isPremiumMember } from '../../../core/utils/premium';
import { ClickableDirective } from '../../../core/directives/clickable.directive';
import { InviteMembersComponent } from '../invite-members/invite-members.component';
import { shareSortie, sortieLink } from '../share-sortie';

@Component({
  selector: 'app-create-sortie',
  standalone: true,
  imports: [
    ClickableDirective,
    CommonModule,
    FormsModule,
    InviteMembersComponent,
    SortieImageUploadComponent,
  ],
  templateUrl: './create-sortie.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './create-sortie.component.scss',
})
export class CreateSortieComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private sortieService = inject(SortieService);
  private themeService = inject(ThemeService);
  router = inject(Router);
  private route = inject(ActivatedRoute);
  private geo = inject(GeoService);
  private profileService = inject(ProfileService);
  private settingsService = inject(SettingsService);

  readonly themes = signal<Theme[]>([]);
  readonly themeImages = signal<ThemeImage[]>([]);
  userId = '';
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly errorMessage = signal('');
  readonly successMessage = signal('');

  /** Identifiant de la sortie en cours de modification (vide pour une création). */
  readonly editId = signal('');

  /** Formulaire lié par ngModel : ses champs changent sur place, à chaque saisie. */
  sortie: Partial<Sortie> = {
    title: '',
    description: '',
    theme_id: '',
    date: '',
    location: '',
    price: 0,
    max_participants: undefined,
    is_premium: false,
    is_celibataires: false,
    image_url: '',
    image_source: 'default',
    status: 'published',
  };

  readonly selectedImageUrl = signal('');
  customImageFile: File | null = null;
  readonly customImagePreview = signal('');

  // Autocomplete lieu
  readonly locationQuery = signal('');
  readonly locationSuggestions = signal<GeoFullPlace[]>([]);
  readonly locationSearching = signal(false);
  private locationSearch$ = new Subject<string>();
  private locationSub!: Subscription;

  readonly accessDenied = signal(false);
  /** Seuls les abonnés (et les admins) peuvent réserver une sortie aux abonnés. */
  readonly canCreatePremium = signal(false);

  /** Thème « Autre » : nom libre et photo obligatoire. */
  readonly otherTheme = OTHER_THEME_ID;
  /** Organisateur non abonné : 10 places au plus (null = pas de limite). */
  static readonly FREE_PLACES = 10;
  readonly placesCap = signal<number | null>(null);

  /** Places déjà prises (toi compris, et les invités qui n'ont pas répondu). */
  private takenPlaces = 1;
  /** Sortie qui vient d'être publiée : écran « Ta sortie est publiée ! 🎉 ». */
  readonly published = signal<Sortie | null>(null);
  /** Écran d'invitation ouvert (sortie publiée, ou modifiée). */
  readonly inviteOpen = signal(false);
  readonly shareMessage = signal('');
  /** Création : invités choisis dans le formulaire, invités à la publication. */
  readonly invitees = signal<InviteCandidate[]>([]);
  /** Écran de choix des invités ouvert (formulaire de création). */
  readonly pickerOpen = signal(false);
  /** Nombre d'invitations parties avec la sortie publiée. */
  readonly sentInvites = signal(0);
  /** L'organisateur est abonné : il peut inviter des membres, à toute sortie. */
  readonly isSubscriber = signal(false);
  /**
   * Sorties entre célibataires qu'un non-abonné peut organiser par mois (réglage des admins,
   * 1 par défaut ; 0 = réservé aux abonnés). Le serveur revérifie.
   */
  readonly celibCreationMax = signal(1);
  /** Le serveur a refusé pour une limite d'abonnement : on propose de s'abonner. */
  readonly errorNeedsPremium = signal(false);
  /** Modification d'une sortie à venir : un organisateur abonné peut y inviter des membres. */
  readonly savedUpcoming = signal(false);

  /** La sortie dont on ouvre l'écran d'invitation (publiée ou modifiée). */
  inviteSortieId(): string {
    return this.published()?.id ?? this.editId();
  }

  async ngOnInit() {
    const {
      data: { user },
    } = await this.authService.getUser();
    if (!user) {
      this.router.navigate(['/login']);
      return;
    }
    this.userId = user.id;

    const { data: profile } = await this.profileService.getMyProfile(user.id);
    this.canCreatePremium.set(isPremiumMember(profile));
    this.isSubscriber.set(isPremiumMember(profile));
    if (!isPremiumMember(profile)) this.placesCap.set(CreateSortieComponent.FREE_PLACES);
    const celibMax = Number(await this.settingsService.get('celibataires_creation_max'));
    if (Number.isInteger(celibMax) && celibMax >= 0) this.celibCreationMax.set(celibMax);
    this.editId.set(this.route.snapshot.paramMap.get('id') ?? '');
    if (this.editId()) {
      const isAdmin = profile?.role === 'admin' || profile?.role === 'developer';
      if (!(await this.loadSortieToEdit(this.editId(), isAdmin))) return;
    } else if (profile) {
      const canCreate = await this.settingsService.canCreateSortie(profile);
      if (!canCreate) {
        this.accessDenied.set(true);
        return;
      }
    }

    const { data: themes } = await this.themeService.getAllThemes();
    if (themes) this.themes.set(themes);

    this.locationSub = this.locationSearch$
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((q) => {
          this.locationSearching.set(true);
          return this.geo.searchPlaces(q);
        }),
      )
      .subscribe((places) => {
        this.locationSuggestions.set(places);
        this.locationSearching.set(false);
      });
  }

  ngOnDestroy() {
    this.locationSub?.unsubscribe();
  }

  /** Remplit le formulaire avec la sortie à modifier ; false si elle n'est pas modifiable. */
  private async loadSortieToEdit(id: string, isAdmin: boolean): Promise<boolean> {
    const sortie = await this.sortieService.getSortie(id);
    if (!sortie || (sortie.created_by !== this.userId && !isAdmin)) {
      this.router.navigate(['/mes-sorties']);
      return false;
    }
    this.sortie = {
      title: sortie.title,
      description: sortie.description ?? '',
      theme_id: sortie.theme_id,
      theme_custom: sortie.theme_custom ?? '',
      // Le serveur garde l'heure universelle : on la remet à l'heure du téléphone (Paris…).
      date: toLocalInput(sortie.date),
      location: sortie.location,
      price: sortie.price,
      max_participants: sortie.max_participants ?? undefined,
      is_premium: sortie.is_premium,
      is_celibataires: sortie.is_celibataires === true,
      image_url: sortie.image_url ?? '',
      image_source: sortie.image_source,
      lat: sortie.lat ?? null,
      lng: sortie.lng ?? null,
    };
    this.dateDay = this.sortie.date!.slice(0, 10);
    this.dateHour = this.sortie.date!.slice(11, 16);
    // Une sortie déjà Premium peut le rester, même si l'abonnement de l'organisateur a pris fin.
    if (sortie.is_premium) this.canCreatePremium.set(true);
    // Le statut comptait à la création : la sortie garde ses places (jamais moins de 10).
    if (this.placesCap() !== null) {
      this.placesCap.set(
        sortie.max_participants == null
          ? null
          : Math.max(CreateSortieComponent.FREE_PLACES, sortie.max_participants),
      );
    }
    this.takenPlaces = sortie.inscriptionsCount ?? 1;
    this.savedUpcoming.set(new Date(sortie.date).getTime() > Date.now());
    this.locationQuery.set(sortie.location);
    const { data } = await this.themeService.getThemeImages(sortie.theme_id);
    this.themeImages.set(data ?? []);
    if (sortie.image_source === 'custom') this.customImagePreview.set(sortie.image_url ?? '');
    else this.selectedImageUrl.set(sortie.resolvedImageUrl ?? '');
    return true;
  }

  onLocationInput() {
    this.locationSearch$.next(this.locationQuery());
  }

  selectLocation(place: GeoFullPlace) {
    // On stocke le nom court (ex: "Le Marais", "Paris") + adresse si disponible
    const label = place.address ? `${place.shortName}, ${place.address}` : place.shortName;
    this.sortie.location = label;
    this.sortie.lat = place.lat;
    this.sortie.lng = place.lng;
    this.locationQuery.set(place.shortName);
    this.locationSuggestions.set([]);
  }

  clearLocation() {
    this.sortie.location = '';
    this.sortie.lat = null;
    this.sortie.lng = null;
    this.locationQuery.set('');
    this.locationSuggestions.set([]);
  }

  async onThemeSelected() {
    if (!this.sortie.theme_id) return;
    if (this.isOtherTheme()) {
      // Pas d'images toutes prêtes : la photo de l'organisateur est obligatoire.
      this.themeImages.set([]);
      this.selectedImageUrl.set('');
      if (this.sortie.image_source !== 'custom') this.sortie.image_url = '';
      return;
    }
    const { data } = await this.themeService.getThemeImages(this.sortie.theme_id);
    this.themeImages.set(data ?? []);
    this.selectedImageUrl.set('');
    // La première image du thème est choisie d'office ; l'organisateur peut en changer.
    if (this.themeImages().length && !this.customImageFile) {
      this.selectDefaultImage(this.themeImages()[0].image_url);
    }
  }

  selectDefaultImage(imageUrl: string) {
    this.selectedImageUrl.set(imageUrl);
    this.sortie.image_url = imageUrl;
    this.sortie.image_source = 'default';
    this.customImagePreview.set('');
  }

  /** Jour (2026-11-20) et heure (19:30) choisis dans les deux champs séparés. */
  dateDay = '';
  dateHour = '';
  /** On ne propose pas de date passée. */
  readonly today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);

  /** Recompose « 2026-11-20T19:30 » dès que le jour et l'heure sont choisis. */
  syncDate() {
    this.sortie.date = this.dateDay && this.dateHour ? `${this.dateDay}T${this.dateHour}` : '';
  }

  isOtherTheme(): boolean {
    return this.sortie.theme_id === OTHER_THEME_ID;
  }

  /** Nombre de places saisi (null = vide). */
  places(): number | null {
    const value = this.sortie.max_participants as number | string | null | undefined;
    return value === null || value === undefined || value === '' ? null : Number(value);
  }

  /** Plus de places que permis sans abonnement. */
  overCap(): boolean {
    const cap = this.placesCap();
    const places = this.places();
    return cap !== null && places !== null && places > cap;
  }

  // ── Après la publication : inviter ou partager ──

  /** Organisateur abonné : écran d'invitation des membres ; sinon, partage du lien. */
  async inviteFriends() {
    const sortie = this.published();
    if (!sortie) return;
    if (this.isSubscriber()) {
      this.inviteOpen.set(true);
      return;
    }
    await this.share();
  }

  async share() {
    const sortie = this.published();
    if (!sortie) return;
    this.shareMessage.set('');
    const result = await shareSortie(sortie);
    if (result === 'copied') this.shareMessage.set('🔗 Lien copié ! Colle-le où tu veux.');
    if (result === 'error') this.shareMessage.set(`Copie ce lien : ${sortieLink(sortie.id)}`);
  }

  removeInvitee(id: string) {
    this.invitees.update((list) => list.filter((p) => p.id !== id));
  }

  viewSortie() {
    const sortie = this.published();
    if (sortie) this.router.navigate(['/dashboard'], { queryParams: { sortie: sortie.id } });
  }

  /** Ce qu'il manque pour publier, en clair ; vide quand tout est prêt. */
  missingFields(): string[] {
    const missing: string[] = [];
    if (!this.sortie.theme_id) missing.push('le thème');
    if (this.isOtherTheme() && (this.sortie.theme_custom ?? '').trim().length < 2)
      missing.push('le nom du thème');
    if (!this.sortie.title?.trim()) missing.push('le nom');
    if (!this.dateDay) missing.push('la date');
    if (!this.dateHour) missing.push("l'heure");
    if (!this.sortie.location && !this.locationQuery().trim()) missing.push('le lieu');
    if (this.isOtherTheme() && !this.customImagePreview()) missing.push('ta photo');
    else if (!this.selectedImageUrl() && !this.customImagePreview()) missing.push("l'image");
    if (this.placesCap() !== null && this.places() === null)
      missing.push(`le nombre de participants (${this.placesCap()} max)`);
    return missing;
  }

  async onSubmit() {
    this.errorMessage.set('');
    this.errorNeedsPremium.set(false);
    const missing = this.missingFields();
    if (missing.length) {
      this.errorMessage.set(`Il manque encore : ${missing.join(', ')}.`);
      return;
    }
    if (this.overCap()) {
      this.errorMessage.set(
        `${this.placesCap()} places au maximum : passe Premium pour plus de places.`,
      );
      return;
    }
    const places = this.places();
    const invites = this.editId() ? [] : this.invitees().map((p) => p.id);
    if (places !== null && invites.length + 1 > places) {
      this.errorMessage.set(
        `Trop d'invités pour ${places} places (toi compris) : ajoute des places ou retire des invités.`,
      );
      return;
    }
    if (places !== null && this.takenPlaces > places) {
      this.errorMessage.set(
        `${this.takenPlaces} places déjà prises (toi et tes invités compris) : garde au moins ${this.takenPlaces} places.`,
      );
      return;
    }
    // Lieu tapé sans choisir de suggestion : on garde le texte saisi.
    if (!this.sortie.location) this.sortie.location = this.locationQuery().trim();
    this.saving.set(true);

    try {
      // Upload image personnalisée si besoin
      if (!this.canCreatePremium()) this.sortie.is_premium = false;
      if (this.customImageFile && this.sortie.image_source === 'custom') {
        const { data: imageUrl, error: uploadError } = await this.sortieService.uploadImage(
          this.userId,
          this.customImageFile,
        );

        if (uploadError) {
          this.errorMessage.set(`Erreur upload image : ${uploadError.message}`);
          this.saving.set(false);
          return;
        }
        this.sortie.image_url = imageUrl ?? undefined;
      }

      // Adresse tapée sans choisir de suggestion : on cherche sa position pour la carte.
      if (this.sortie.location && this.sortie.lat == null) {
        const [place] = await firstValueFrom(this.geo.searchPlaces(this.sortie.location));
        if (place && Number.isFinite(place.lat)) {
          this.sortie.lat = place.lat;
          this.sortie.lng = place.lng;
        }
      }

      if (this.editId()) {
        const { data: saved, error } = await this.sortieService.updateSortie(
          this.editId(),
          this.withUtcDate(),
        );
        if (error || !saved) {
          this.errorNeedsPremium.set(error?.reason === 'celibataires_quota');
          this.errorMessage.set(error?.message ?? 'Erreur lors de la modification de la sortie.');
        } else {
          this.successMessage.set('Sortie modifiée !');
          setTimeout(() => this.router.navigate(['/mes-sorties']), 1500);
        }
      } else {
        this.sortie.created_by = this.userId;
        const { data: newSortie, error } = await this.sortieService.createSortie(
          this.withUtcDate(),
          invites,
        );
        if (error || !newSortie) {
          this.errorNeedsPremium.set(error?.reason === 'celibataires_quota');
          this.errorMessage.set(error?.message ?? 'Erreur lors de la création de la sortie.');
        } else {
          // « Ta sortie est publiée ! 🎉 » : voir la sortie, ou inviter tout de suite.
          this.sentInvites.set(invites.length);
          this.published.set(newSortie);
          window.scrollTo({ top: 0 });
        }
      }
    } catch (e) {
      this.errorMessage.set('Une erreur est survenue.');
    }

    this.saving.set(false);
  }

  onImageReady(blob: Blob) {
    const mimeType = blob.type || 'image/jpeg';
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    this.customImageFile = new File([blob], `sortie.${ext}`, { type: mimeType });
    this.sortie.image_source = 'custom';
    this.sortie.image_url = ''; // efface l'éventuelle image par défaut sélectionnée
    this.selectedImageUrl.set('');
    const reader = new FileReader();
    reader.onload = (e) => {
      this.customImagePreview.set(e.target?.result as string);
    };
    reader.readAsDataURL(blob);
  }

  /**
   * La sortie à envoyer, avec sa date en heure universelle : 20h45 à Paris en hiver part en
   * 19:45Z, et chaque téléphone l'affiche ensuite à 20h45 dans son propre fuseau.
   */
  private withUtcDate(): Partial<Sortie> {
    return { ...this.sortie, date: new Date(this.sortie.date!).toISOString() };
  }

  /** Date de la sortie en heure universelle, pour l'écran d'invitation (null si pas encore choisie). */
  draftDate(): string | null {
    const date = this.sortie.date ? new Date(this.sortie.date) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
  }

  /**
   * Case « Sortie entre célibataires » : grisée pour un non-abonné quand les admins l'ont
   * réservée aux abonnés (0 par mois), sauf pour une sortie qui l'est déjà.
   */
  celibLocked(): boolean {
    return !this.isSubscriber() && this.celibCreationMax() === 0 && !this.sortie.is_celibataires;
  }

  goToPremium() {
    this.router.navigate(['/premium']);
  }

  goToDashboard() {
    this.router.navigate(['/dashboard']);
  }
}

/** « 2026-11-20T19:45:00.000Z » → « 2026-11-20T20:45 » à l'heure locale (champs date et heure). */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
