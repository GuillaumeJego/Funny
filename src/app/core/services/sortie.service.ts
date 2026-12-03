import { Injectable, inject } from '@angular/core';
import { InviteDraft, Sortie, SortieWithRelations } from '../models/sortie.model';
import { SortieRepository } from '../repositories/sortie.repository';
import { StorageRepository } from '../repositories/storage.repository';
import { InscriptionRepository } from '../repositories/inscription.repository';
import { FavoriRepository } from '../repositories/favori.repository';
import { ProfileRepository } from '../repositories/profile.repository';
import { MiniProfile } from '../repositories/repository.types';

@Injectable({ providedIn: 'root' })
export class SortieService {
  private sorties = inject(SortieRepository);
  private inscriptions = inject(InscriptionRepository);
  private favoris = inject(FavoriRepository);
  private profiles = inject(ProfileRepository);
  private storage = inject(StorageRepository);

  // Récupérer toutes les sorties publiées (avec image et nombre d'inscrits)
  async getAllSorties() {
    return await this.sorties.getPublished();
  }

  // Récupérer le nombre d'inscrits pour une sortie (hors organisateur)
  async getInscriptionsCount(sortieId: string): Promise<number> {
    return await this.inscriptions.countPending(sortieId);
  }

  // Créer une sortie : le serveur y inscrit aussi son organisateur
  // (avec ses invités, pour une sortie réservée aux abonnés)
  async createSortie(sortie: Partial<Sortie>, invites: string[] = []) {
    return await this.sorties.create(sortie, invites);
  }

  // Modifier une sortie : le serveur vérifie les champs et prévient les inscrits si besoin
  async updateSortie(id: string, sortie: Partial<Sortie>, invites: string[] = []) {
    return await this.sorties.update(id, sortie, invites);
  }

  // Une sortie publiée, avec son thème et son image (null si introuvable ou illisible)
  async getSortie(id: string): Promise<SortieWithRelations | null> {
    const [sortie] = await this.sorties.getPublishedByIds([id]);
    return sortie ?? null;
  }

  // Envoyer l'image personnalisée d'une sortie ; renvoie son adresse
  async uploadImage(userId: string, image: File) {
    return await this.storage.uploadSortieImage(userId, image);
  }

  // Supprimer une sortie : le serveur prévient les inscrits et les membres qui l'ont aimée
  async deleteSortie(sortieId: string) {
    return await this.sorties.delete(sortieId);
  }

  // Sorties créées par un utilisateur
  async getSortiesCreatedBy(userId: string) {
    return await this.sorties.getPublishedCreatedBy(userId);
  }

  // Sorties auxquelles un utilisateur est inscrit (status pending uniquement)
  async getSortiesRejointes(userId: string): Promise<SortieWithRelations[]> {
    const ids = await this.inscriptions.getSortieIds(userId, 'pending');
    return await this.sorties.getPublishedByIds(ids);
  }

  // Sorties passées auxquelles un membre a participé (inscrit ou organisateur, pas absent),
  // de la plus récente à la plus ancienne
  async getSortiesPassees(userId: string): Promise<SortieWithRelations[]> {
    const ids = await this.inscriptions.getParticipatedSortieIds(userId);
    const now = Date.now();
    const sorties = await this.sorties.getPublishedByIds(ids);
    return sorties
      .filter((s) => new Date(s.date).getTime() < now)
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  // Participants d'une sortie avec leur présence (pour l'organisateur, après la sortie)
  async getPresences(
    sortieId: string,
  ): Promise<(MiniProfile & { isOrganizer: boolean; present: boolean | null })[]> {
    const rows = await this.inscriptions.getParticipants(sortieId);
    const profiles = await this.profiles.getMiniProfiles(rows.map((r) => r.user_id));
    return profiles.map((p) => {
      const row = rows.find((r) => r.user_id === p.id);
      return { ...p, isOrganizer: row?.status === 'confirmed', present: row?.present ?? null };
    });
  }

  async validerPresences(sortieId: string, absentIds: string[]) {
    return await this.inscriptions.validerPresences(sortieId, absentIds);
  }

  // Sorties en liste d'attente pour un utilisateur (ordonnées par position)
  async getSortiesEnAttente(userId: string): Promise<SortieWithRelations[]> {
    const ids = await this.inscriptions.getSortieIds(userId, 'waiting');
    const sorties = await this.sorties.getPublishedByIds(ids);
    // Respecter l'ordre d'inscription
    return ids
      .map((id) => sorties.find((s) => s.id === id))
      .filter(Boolean) as SortieWithRelations[];
  }

  // Membres inscrits à une sortie (pending = membres, confirmed = organisateur)
  async getMembresInscrits(sortieId: string): Promise<(MiniProfile & { isOrganizer: boolean })[]> {
    const rows = await this.inscriptions.getParticipants(sortieId);
    const profiles = await this.profiles.getMiniProfiles(rows.map((r) => r.user_id));
    return profiles.map((p) => ({
      ...p,
      isOrganizer: rows.find((r) => r.user_id === p.id)?.status === 'confirmed',
    }));
  }

  // Écran d'invitation : amis et personnes rencontrées, puis l'envoi (le serveur revérifie)
  async getInviteCandidates(
    sortieId: string | null,
    places: number | null = null,
    draft: InviteDraft | null = null,
  ) {
    return await this.sorties.getInviteCandidates(sortieId, places, draft);
  }

  async invite(sortieId: string, userIds: string[]) {
    return await this.sorties.invite(sortieId, userIds);
  }

  // Membres invités qui n'ont pas encore répondu
  async getMembresInvites(sortieId: string): Promise<MiniProfile[]> {
    return await this.profiles.getMiniProfiles(await this.inscriptions.getInvitedUserIds(sortieId));
  }

  // Membres en liste d'attente pour une sortie
  async getMembresWaiting(sortieId: string): Promise<MiniProfile[]> {
    const userIds = await this.inscriptions.getWaitingUserIds(sortieId);
    const profiles = await this.profiles.getMiniProfiles(userIds);
    // Respecter l'ordre d'inscription
    return userIds
      .map((uid) => profiles.find((p) => p.id === uid))
      .filter(Boolean) as MiniProfile[];
  }

  // Membres qui ont liké une sortie
  async getMembresLikes(sortieId: string): Promise<MiniProfile[]> {
    const userIds = await this.favoris.getUserIds(sortieId);
    return await this.profiles.getMiniProfiles(userIds);
  }

  // Sorties likées par un utilisateur
  async getSortiesLikees(userId: string): Promise<SortieWithRelations[]> {
    const ids = await this.favoris.getSortieIds(userId);
    return await this.sorties.getPublishedByIds(ids);
  }
}
