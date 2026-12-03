export interface Sortie {
  id: string;
  title: string;
  description?: string;
  theme_id: string;
  /** Thème « Autre » (theme_id = 'autre') : le nom écrit par l'organisateur. */
  theme_custom?: string | null;
  created_by?: string;
  date: string;
  location: string;
  price: number;
  max_participants?: number;
  is_premium: boolean;
  /** Sortie entre célibataires : 1 par mois pour un non-abonné (vérifié par le serveur). */
  is_celibataires?: boolean;
  image_url?: string;
  image_source: 'default' | 'custom';
  status: 'draft' | 'published' | 'cancelled';
  created_at?: string;
  /** Fin du délai pour répondre à la question des affinités (posée après la sortie). */
  affinites_jusqua?: string | null;
  /** Présences validées (définitivement) par l'organisateur, et date de son dernier rappel. */
  presences_validees?: string | null;
  presences_rappel?: string | null;
  /** Position du lieu (carte, distance) ; absente si l'adresse n'a pas été trouvée. */
  lat?: number | null;
  lng?: number | null;
}

export interface SortieWithRelations extends Sortie {
  themes: { name: string; icon: string } | null;
  profiles: { username: string; avatar_url?: string } | null;
  resolvedImageUrl?: string;
  inscriptionsCount?: number;
  /**
   * Sortie Premium vue par un non-abonné : on n'en connaît que l'aperçu (titre, thème, date,
   * image). Elle s'affiche floutée, avec une invitation à s'abonner.
   */
  locked?: boolean;
}

export interface Favori {
  id: string;
  user_id: string;
  sortie_id: string;
  created_at?: string;
}

export interface Inscription {
  id: string;
  sortie_id: string;
  user_id: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  created_at?: string;
}

/** Sortie pas encore créée (formulaire) : de quoi calculer qui peut être invité. */
export interface InviteDraft {
  celibataires: boolean;
  date: string | null;
}

/** Un membre qu'on peut inviter, et ce qu'il est déjà pour la sortie. */
export interface InviteCandidate {
  id: string;
  username: string;
  avatar_url: string | null;
  /** Déjà invité, inscrit ou en liste d'attente (ne peut plus être invité) ; null sinon. */
  /** « limit » : sortie entre célibataires, et sa sortie du mois est déjà utilisée. */
  state: 'invited' | 'inscrit' | 'waiting' | 'limit' | null;
}

/** Les deux listes de l'écran d'invitation, et les places encore libres (null : illimité). */
export interface InviteCandidates {
  friends: InviteCandidate[];
  met: InviteCandidate[];
  placesLeft: number | null;
}
