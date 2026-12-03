// Description de la base Appwrite de Funny : tables, colonnes, index, droits, stockage et équipes.
// Ce fichier ne contient aucun secret. Il est lu par setup.mjs, qui crée ce qui manque.
//
// Droits (format Appwrite) :
//   read("any")           tout le monde (seulement pour les images publiques)
//   read("users/verified") tout membre connecté dont l'adresse e-mail est confirmée
//   read("team:admins")   l'équipe admins
//   aucun droit "create"  seul le serveur (clé API ou Appwrite Function) peut créer
// Avec rowSecurity: true, chaque ligne reçoit en plus ses propres droits
// (par exemple : seul son auteur peut la modifier). Ces droits par ligne seront posés
// par l'application et par les Appwrite Functions (lots 5 et 6).

export const DATABASE_ID = 'funny';
export const DATABASE_NAME = 'Funny';

const MEMBRES = 'read("users/verified")';
const MEMBRES_CREENT = 'create("users/verified")';
const PUBLIC = 'read("any")';
const ADMINS_ECRIVENT = ['create("team:admins")', 'update("team:admins")', 'delete("team:admins")'];

// Types de colonnes : string (taille max), text, enum, datetime, integer, float, boolean, stringArray.
const str = (key, size, opts = {}) => ({ type: 'string', key, size, ...opts });
const text = (key, opts = {}) => ({ type: 'text', key, ...opts });
const enumeration = (key, elements, opts = {}) => ({ type: 'enum', key, elements, ...opts });
const datetime = (key, opts = {}) => ({ type: 'datetime', key, ...opts });
const integer = (key, opts = {}) => ({ type: 'integer', key, ...opts });
const float = (key, opts = {}) => ({ type: 'float', key, ...opts });
const bool = (key, opts = {}) => ({ type: 'boolean', key, ...opts });
const stringArray = (key, size, opts = {}) => ({ type: 'stringArray', key, size, ...opts });

const ID = 36; // identifiant Appwrite (utilisateur, ligne, fichier)
const CHOIX = 40; // réponses courtes du profil (tabac, alcool…)

export const TABLES = [
  {
    // Partie publique du profil. L'identifiant de la ligne est celui du membre.
    id: 'profiles',
    name: 'Profils',
    permissions: [MEMBRES],
    rowSecurity: true, // chaque ligne : update("user:<id>") pour son propriétaire
    columns: [
      str('username', 40, { required: true }),
      text('bio'),
      str('avatar_url', 500),
      // Photo de couverture du profil (bandeau en haut) ; vide = bandeau bleu par défaut.
      str('cover_url', 500),
      str('gender', CHOIX),
      str('city', 100),
      str('smoking', CHOIX),
      str('vaping', CHOIX),
      str('alcohol', CHOIX),
      str('children', CHOIX),
      str('relationship', CHOIX),
      enumeration('view_mode', ['grid', 'list'], { default: 'grid' }),
    ],
    indexes: [{ key: 'username_unique', type: 'unique', columns: ['username'] }],
  },
  {
    // Informations que seul le membre voit (date de naissance, acceptation des conditions,
    // notifications coupées).
    id: 'profiles_private',
    name: 'Profils (privé)',
    permissions: [],
    rowSecurity: true, // read/update("user:<id>")
    // terms_accepted_at : date d'acceptation des conditions (et de l'âge minimum) à l'inscription.
    // notif_off : catégories de notifications que le membre ne veut plus recevoir
    // (visites, amis, organisateur, inscrit, apres_sortie ; voir functions/shared/appwrite.js).
    // ghost_mode : mode fantôme du développeur (ses visites de profil ne sont pas enregistrées ;
    // le serveur vérifie aussi le rôle, la case seule ne suffit pas).
    columns: [
      datetime('birthdate'),
      datetime('terms_accepted_at'),
      stringArray('notif_off', 20),
      bool('ghost_mode', { default: false }),
    ],
    indexes: [],
  },
  {
    // Rôle et abonnement : visibles par les membres, modifiables seulement par le serveur.
    id: 'member_status',
    name: 'Statut des membres',
    permissions: [MEMBRES],
    rowSecurity: false,
    columns: [
      enumeration('role', ['user', 'user_premium', 'developer', 'admin'], { default: 'user' }),
      datetime('subscription_end_date'),
      bool('can_view_profiles'),
    ],
    indexes: [],
  },
  {
    // Bannissements : le membre concerné et les admins seulement, écrit par le serveur.
    id: 'moderation',
    name: 'Modération',
    permissions: ['read("team:admins")'],
    rowSecurity: true, // read("user:<id>")
    columns: [
      bool('is_banned', { default: false }),
      datetime('banned_until'),
      text('ban_reason'),
      integer('ban_count', { default: 0 }),
      integer('total_ban_days', { default: 0 }),
    ],
    indexes: [],
  },
  {
    // Sorties : créées, vérifiées et supprimées par le serveur (Function « sorties »).
    // Aucun droit « update » : le navigateur ne peut pas modifier une sortie en direct.
    // Ligne normale : read("users/verified"). Ligne Premium : read("team:abonnes") et l'organisateur.
    id: 'sorties',
    name: 'Sorties',
    permissions: [],
    rowSecurity: true,
    columns: [
      str('title', 120, { required: true }),
      text('description'),
      str('theme_id', ID, { required: true }),
      // Thème « Autre » (theme_id = 'autre') : le nom écrit par l'organisateur.
      str('theme_custom', 40),
      str('created_by', ID, { required: true }),
      datetime('date', { required: true }),
      str('location', 300, { required: true }),
      float('price', { default: 0 }),
      integer('max_participants'),
      bool('is_premium', { default: false }),
      // Sortie entre célibataires : 1 par mois pour un non-abonné (functions/shared/celibataires.js).
      bool('is_celibataires', { default: false }),
      str('image_url', 500),
      enumeration('image_source', ['default', 'custom'], { default: 'default' }),
      enumeration('status', ['draft', 'published', 'cancelled'], { default: 'published' }),
      // Fin du délai pour dire « avec qui ça a matché » : posée quand la question est envoyée.
      datetime('affinites_jusqua'),
      // Date d'envoi du rappel « c'est bientôt » aux participants (la veille).
      datetime('rappel_envoye'),
      // Présences : date de la validation définitive par l'organisateur, et du dernier rappel.
      datetime('presences_validees'),
      datetime('presences_rappel'),
      // Position du lieu (carte des sorties, filtre « à moins de X km ») : vide si inconnue.
      float('lat'),
      float('lng'),
    ],
    indexes: [
      { key: 'status_date', type: 'key', columns: ['status', 'date'] },
      { key: 'created_by', type: 'key', columns: ['created_by'] },
      { key: 'celibataires_date', type: 'key', columns: ['is_celibataires', 'date'] },
    ],
  },
  {
    // Aperçu des sorties Premium, pour les membres non abonnés : titre, thème, date et image
    // (affichée floutée), rien d'autre. L'identifiant de la ligne est celui de la sortie.
    // Écrit et supprimé par le serveur (Function « sorties »), en même temps que la sortie.
    id: 'sorties_apercus',
    name: 'Aperçus des sorties Premium',
    permissions: [MEMBRES],
    rowSecurity: false,
    columns: [
      str('title', 120, { required: true }),
      str('theme_id', ID, { required: true }),
      datetime('date', { required: true }),
      str('image_url', 500),
      str('theme_custom', 40),
      bool('is_celibataires', { default: false }),
    ],
    indexes: [{ key: 'date', type: 'key', columns: ['date'] }],
  },
  {
    // Inscriptions : visibles par les membres (liste des inscrits), écrites par le serveur.
    id: 'inscriptions',
    name: 'Inscriptions',
    permissions: [MEMBRES],
    rowSecurity: false,
    columns: [
      str('sortie_id', ID, { required: true }),
      str('user_id', ID, { required: true }),
      // invited : invité par l'organisateur d'une sortie réservée aux abonnés (place gardée).
      enumeration('status', ['pending', 'waiting', 'confirmed', 'cancelled', 'invited'], {
        required: true,
      }),
      // Présent à la sortie, selon l'organisateur (vide tant qu'il n'a pas validé).
      bool('present'),
    ],
    indexes: [
      { key: 'sortie_user_unique', type: 'unique', columns: ['sortie_id', 'user_id'] },
      { key: 'user_status', type: 'key', columns: ['user_id', 'status'] },
    ],
  },
  {
    // Favoris (likes) : visibles par les membres, créés par le serveur (Function « sorties »,
    // qui prévient l'organisateur), supprimés par leur auteur.
    id: 'favoris',
    name: 'Favoris',
    permissions: [MEMBRES],
    rowSecurity: true, // delete("user:<id>")
    columns: [str('user_id', ID, { required: true }), str('sortie_id', ID, { required: true })],
    indexes: [
      { key: 'user_sortie_unique', type: 'unique', columns: ['user_id', 'sortie_id'] },
      { key: 'sortie', type: 'key', columns: ['sortie_id'] },
    ],
  },
  {
    // Amitiés : créées par le serveur (Function « social »), visibles par les deux membres.
    id: 'friendships',
    name: 'Amitiés',
    permissions: [],
    rowSecurity: true,
    columns: [
      str('requester_id', ID, { required: true }),
      str('receiver_id', ID, { required: true }),
      enumeration('status', ['pending', 'accepted', 'declined'], { default: 'pending' }),
    ],
    indexes: [
      { key: 'pair_unique', type: 'unique', columns: ['requester_id', 'receiver_id'] },
      { key: 'receiver_status', type: 'key', columns: ['receiver_id', 'status'] },
    ],
  },
  {
    // Conversations : une équipe Appwrite par conversation (identifiant = celui de la conversation),
    // créée par le serveur. Ligne : read("team:<id conversation>").
    id: 'conversations',
    name: 'Conversations',
    permissions: [],
    rowSecurity: true,
    columns: [
      stringArray('participant_ids', ID, { required: true }),
      datetime('last_message_at'),
      // Discussion de groupe d'une sortie (vide pour une conversation entre deux amis).
      str('sortie_id', ID),
    ],
    indexes: [], // Appwrite n'indexe pas les colonnes « liste »
  },
  {
    // Messages : chaque participant écrit les siens avec read("team:<conversation>").
    id: 'messages',
    name: 'Messages',
    permissions: [MEMBRES_CREENT],
    rowSecurity: true,
    columns: [
      str('conversation_id', ID, { required: true }),
      str('sender_id', ID, { required: true }),
      text('content'),
      enumeration('type', ['text', 'image', 'video', 'audio'], { default: 'text' }),
      str('media_file_id', ID),
      str('reply_to_id', ID),
      // Message éphémère (« voir une fois ») : vide ici, le contenu est dans ephemeral_contents.
      bool('ephemeral', { default: false }),
      // Modifié par son auteur (avant d'être lu) : date de la dernière modification.
      datetime('edited_at'),
      // Supprimé par son auteur : vide ici, le contenu est gardé dans deleted_contents.
      bool('deleted', { default: false }),
    ],
    indexes: [{ key: 'conversation', type: 'key', columns: ['conversation_id'] }],
  },
  {
    // Contenu des messages éphémères : lu et écrit par le serveur seulement (Function « social »).
    // L'identifiant de la ligne est celui du message.
    id: 'ephemeral_contents',
    name: 'Messages éphémères (contenu)',
    permissions: [],
    rowSecurity: false,
    columns: [
      str('conversation_id', ID, { required: true }),
      str('sender_id', ID, { required: true }),
      text('content'),
      str('media_file_id', ID),
    ],
    indexes: [],
  },
  {
    // Messages supprimés par leur auteur : le contenu est gardé ici (lu par le serveur et les
    // admins dans Appwrite seulement). L'identifiant de la ligne est celui du message.
    id: 'deleted_contents',
    name: 'Messages supprimés (contenu)',
    permissions: [],
    rowSecurity: false,
    columns: [
      str('conversation_id', ID, { required: true }),
      str('sender_id', ID, { required: true }),
      str('type', 20),
      text('content'),
      str('media_file_id', ID),
      datetime('deleted_at', { required: true }),
    ],
    indexes: [],
  },
  {
    // Vues des messages éphémères : une ligne par message et par destinataire, écrite par le
    // serveur. Ligne : read("team:<conversation>") (l'expéditeur voit qui a ouvert).
    id: 'ephemeral_views',
    name: 'Messages éphémères (vues)',
    permissions: [],
    rowSecurity: true,
    columns: [
      str('message_id', ID, { required: true }),
      str('conversation_id', ID, { required: true }),
      str('user_id', ID, { required: true }),
      // Vues utilisées et vues autorisées (1, puis +1 à chaque « revoir » accepté).
      integer('seen', { default: 0 }),
      integer('allowed', { default: 1 }),
      datetime('seen_at'),
      // Demande pour revoir : en attente, ou refusée par l'expéditeur.
      enumeration('request', ['pending', 'refused']),
    ],
    indexes: [
      { key: 'message_user', type: 'unique', columns: ['message_id', 'user_id'] },
      { key: 'conversation', type: 'key', columns: ['conversation_id'] },
    ],
  },
  {
    // Jusqu'où chaque membre a lu chaque conversation : sert au badge des messages non lus.
    // Chacun écrit sa propre ligne avec read/update("user:<id>").
    id: 'conversation_reads',
    name: 'Messages lus',
    permissions: [MEMBRES_CREENT],
    rowSecurity: true,
    columns: [
      str('user_id', ID, { required: true }),
      str('conversation_id', ID, { required: true }),
      datetime('last_read_at', { required: true }),
    ],
    // Ligne : read("team:<conversation>") aussi, pour savoir si un message a été lu
    // (on ne peut plus le modifier ensuite).
    indexes: [
      { key: 'user_conversation', type: 'unique', columns: ['user_id', 'conversation_id'] },
      { key: 'conversation', type: 'key', columns: ['conversation_id'] },
    ],
  },
  {
    id: 'message_reactions',
    name: 'Réactions',
    permissions: [MEMBRES_CREENT],
    rowSecurity: true,
    columns: [
      str('message_id', ID, { required: true }),
      str('conversation_id', ID, { required: true }),
      str('user_id', ID, { required: true }),
      str('emoji', 16, { required: true }),
    ],
    indexes: [{ key: 'message_user_unique', type: 'unique', columns: ['message_id', 'user_id'] }],
  },
  {
    // Notifications : écrites par le serveur, lues et marquées « lues » par leur destinataire.
    id: 'notifications',
    name: 'Notifications',
    permissions: [],
    rowSecurity: true, // read/update("user:<id>")
    columns: [
      str('user_id', ID, { required: true }),
      str('title', 120, { required: true }),
      text('message', { required: true }),
      bool('read', { default: false }),
      str('actor_id', ID),
      // Page à ouvrir quand on touche la notification (ex. /sorties/<id>/affinites).
      str('link', 200),
    ],
    indexes: [{ key: 'user_read', type: 'key', columns: ['user_id', 'read'] }],
  },
  {
    // Connexions des membres (au plus une toutes les 30 minutes), pour les statistiques
    // de l'admin. Écrites et lues par le serveur seulement (Functions « account » et « admin »).
    // `day` et `hour` : jour et heure à Paris.
    id: 'connexions',
    name: 'Connexions',
    permissions: [],
    rowSecurity: false,
    columns: [
      str('user_id', ID, { required: true }),
      datetime('at', { required: true }),
      str('day', 10, { required: true }),
      integer('hour', { required: true }),
    ],
    indexes: [
      { key: 'day', type: 'key', columns: ['day'] },
      { key: 'user_at', type: 'key', columns: ['user_id', 'at'] },
    ],
  },
  {
    // Pages consultées : une ligne par membre, jour (Paris) et page, avec le nombre de vues.
    // Écrites et lues par le serveur seulement, pour les statistiques de l'admin.
    id: 'pages_vues',
    name: 'Pages consultées',
    permissions: [],
    rowSecurity: false,
    columns: [
      str('user_id', ID, { required: true }),
      str('day', 10, { required: true }),
      str('page', 100, { required: true }),
      integer('count', { required: true }),
    ],
    indexes: [
      { key: 'day', type: 'key', columns: ['day'] },
      { key: 'user_day_page', type: 'key', columns: ['user_id', 'day', 'page'] },
    ],
  },
  {
    // Visites de profil : une ligne par couple (visiteur, membre visité), mise à jour à chaque
    // visite. Lues et écrites par le serveur seulement (Function « social ») : un membre non
    // Premium ne doit pas découvrir qui l'a visité. Effacées après 30 jours.
    id: 'profile_visits',
    name: 'Visites de profil',
    permissions: [],
    rowSecurity: false,
    columns: [
      str('visitor_id', ID, { required: true }),
      str('visited_id', ID, { required: true }),
      datetime('at', { required: true }),
      // Dernière notification envoyée au membre visité pour ce visiteur (pas de doublon en 5 min).
      datetime('notified_at'),
    ],
    indexes: [
      { key: 'visitor_visited', type: 'unique', columns: ['visitor_id', 'visited_id'] },
      { key: 'visited_at', type: 'key', columns: ['visited_id', 'at'] },
      { key: 'at', type: 'key', columns: ['at'] },
    ],
  },
  {
    // Affinités après une sortie : ce qu'un participant a ressenti pour un autre.
    // Écrites par le serveur (Function « sorties »), lisibles par leur seul auteur :
    // l'autre membre n'apprend un choix que s'il est réciproque (notification).
    id: 'affinites',
    name: 'Affinités après une sortie',
    permissions: [],
    rowSecurity: true, // read("user:<from_user>")
    columns: [
      str('sortie_id', ID, { required: true }),
      str('from_user', ID, { required: true }),
      str('to_user', ID, { required: true }),
      enumeration('choice', ['none', 'amitie', 'autre_sortie', 'coup_de_coeur'], {
        required: true,
      }),
    ],
    indexes: [
      { key: 'sortie_from_to', type: 'unique', columns: ['sortie_id', 'from_user', 'to_user'] },
      { key: 'from_choice', type: 'key', columns: ['from_user', 'choice'] },
    ],
  },
  {
    // Réglages : l'identifiant de la ligne est la clé (ex. sortie_creation_access).
    id: 'app_settings',
    name: 'Réglages',
    permissions: [MEMBRES, ...ADMINS_ECRIVENT],
    rowSecurity: false,
    columns: [text('value')], // valeur JSON
    indexes: [],
  },
  {
    id: 'themes',
    name: 'Thèmes',
    permissions: [MEMBRES, ...ADMINS_ECRIVENT],
    rowSecurity: false,
    columns: [str('name', 60, { required: true }), str('icon', 16)],
    indexes: [],
  },
  {
    id: 'theme_images',
    name: 'Images des thèmes',
    permissions: [MEMBRES, ...ADMINS_ECRIVENT],
    rowSecurity: false,
    columns: [
      str('theme_id', ID, { required: true }),
      str('image_url', 500, { required: true }),
      integer('position', { default: 0 }),
    ],
    indexes: [{ key: 'theme_position', type: 'key', columns: ['theme_id', 'position'] }],
  },
  {
    // Signalements : créés par le serveur (Function « social »), lus et traités par les admins.
    id: 'reports',
    name: 'Signalements',
    permissions: ['read("team:admins")', 'update("team:admins")'],
    rowSecurity: false,
    columns: [
      str('reporter_id', ID, { required: true }),
      str('target_user_id', ID, { required: true }),
      str('reason', 60, { required: true }),
      text('details'),
      enumeration('status', ['open', 'handled'], { default: 'open' }),
      // Signalement fait depuis une conversation : ses derniers messages (JSON), copiés à ce moment.
      str('conversation_id', ID),
      // Grande taille : rangée à part, pour ne pas dépasser la taille maximale d'une ligne
      // (la colonne « details » occupe déjà une grande partie de cette limite).
      text('evidence', { size: 100000 }),
    ],
    indexes: [{ key: 'status', type: 'key', columns: ['status'] }],
  },
  {
    // Blocages : créés et supprimés par le serveur (Function « social »).
    id: 'blocks',
    name: 'Blocages',
    permissions: [],
    rowSecurity: true, // read("user:<celui qui bloque>")
    columns: [str('blocker_id', ID, { required: true }), str('blocked_id', ID, { required: true })],
    indexes: [{ key: 'pair_unique', type: 'unique', columns: ['blocker_id', 'blocked_id'] }],
  },
  {
    // Abonnements payants : lus par leur propriétaire, écrits par le serveur (fonctions billing
    // et stripe-webhook).
    id: 'subscriptions',
    name: 'Abonnements',
    permissions: [],
    rowSecurity: true, // read("user:<id>")
    columns: [
      str('user_id', ID, { required: true }),
      str('stripe_customer_id', 100),
      str('stripe_subscription_id', 100),
      enumeration('status', ['active', 'past_due', 'canceled', 'incomplete'], { required: true }),
      datetime('current_period_end'),
      bool('cancel_at_period_end', { default: false }),
      // Date à laquelle le membre a demandé l'accès immédiat et renoncé à sa rétractation.
      datetime('withdrawal_waiver_at'),
    ],
    indexes: [
      { key: 'user_unique', type: 'unique', columns: ['user_id'] },
      { key: 'customer', type: 'key', columns: ['stripe_customer_id'] },
    ],
  },
];

const IMAGES = ['jpg', 'jpeg', 'png', 'webp'];
const MO = 1024 * 1024;

export const BUCKETS = [
  {
    // Lecture publique : les images s'affichent dans des balises <img>, qui n'envoient pas
    // la session Appwrite. Il faut connaître l'identifiant du fichier pour les voir.
    id: 'avatars',
    name: 'Photos de profil',
    permissions: [PUBLIC, MEMBRES_CREENT],
    fileSecurity: true, // update/delete("user:<id>")
    maximumFileSize: 2 * MO,
    allowedFileExtensions: IMAGES,
  },
  {
    id: 'sorties-images',
    name: 'Images des sorties',
    permissions: [PUBLIC, MEMBRES_CREENT],
    fileSecurity: true,
    maximumFileSize: 5 * MO,
    allowedFileExtensions: IMAGES,
  },
  {
    // Fichiers privés : chaque fichier reçoit read("team:<conversation>").
    id: 'chat-media',
    name: 'Médias des conversations',
    permissions: [MEMBRES_CREENT],
    fileSecurity: true,
    maximumFileSize: 20 * MO,
    // Photos, vidéos et messages vocaux (webm / ogg sur Android, m4a / mp4 sur iPhone).
    allowedFileExtensions: [...IMAGES, 'gif', 'mp4', 'webm', 'mov', 'ogg', 'm4a', 'mp3', 'aac'],
  },
];

export const TEAMS = [
  { id: 'admins', name: 'Admins' },
  { id: 'abonnes', name: 'Abonnés' },
];
