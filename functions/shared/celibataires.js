// Sorties entre célibataires : un membre non abonné participe à une seule de ces sorties par
// mois, et en organise autant que le réglage des admins le permet (1 par défaut). Les abonnés
// et les admins n'ont pas de limite.
//
// Le mois qui compte est celui de la date de la sortie (heure de Paris), pas celui de
// l'inscription : s'inscrire le 28 novembre à une sortie du 5 décembre utilise le quota de
// décembre. Il se renouvelle donc tout seul le 1er de chaque mois.
//
// Comptent : être inscrit (« pending »), en liste d'attente (« waiting »), ou avoir accepté une
// invitation (elle passe en « pending »). Ne comptent pas : une désinscription ou une invitation
// refusée (« cancelled »), une invitation pas encore acceptée (« invited »), une sortie supprimée
// (ses inscriptions disparaissent avec elle). L'organisateur (« confirmed ») a sa propre limite.

import { Query, fail, listIn } from './appwrite.js';
import { isSubscriber } from './premium.js';

/** Sorties entre célibataires auxquelles un non-abonné peut participer chaque mois. */
export const FREE_CELIB_PER_MONTH = 1;
/** Réglage des admins : sorties entre célibataires qu'un non-abonné peut créer par mois. */
export const CELIB_CREATION_SETTING = 'celibataires_creation_max';
export const DEFAULT_CELIB_CREATION = 1;
/** Code renvoyé à l'appli, qui propose alors l'abonnement. */
export const QUOTA_REASON = 'celibataires_quota';
export const QUOTA_MESSAGE =
  'Vous avez atteint votre limite mensuelle de sorties entre célibataires. Abonnez-vous pour participer à autant de sorties que vous le souhaitez !';

/** Statuts qui utilisent le quota de participation. */
const COUNTED = ['pending', 'waiting'];
const DAY = 24 * 3600 * 1000;

const PARIS_MONTH = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
});

/** Mois de la date, à l'heure de Paris : « 2026-12 ». */
export function parisMonth(date) {
  const parts = Object.fromEntries(
    PARIS_MONTH.formatToParts(new Date(date)).map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}`;
}

/** Sorties entre célibataires publiées dont la date tombe dans le même mois que `date`. */
async function celibSortiesOfMonth(api, date, queries = []) {
  const month = parisMonth(date);
  const [year, m] = month.split('-').map(Number);
  // Fenêtre large d'un jour de chaque côté (fuseau horaire), puis tri exact par mois de Paris.
  const from = new Date(Date.UTC(year, m - 1, 1) - DAY).toISOString();
  const to = new Date(Date.UTC(year, m, 1) + DAY).toISOString();
  const rows = await api.listAllRows('sorties', [
    Query.equal('is_celibataires', true),
    Query.equal('status', 'published'),
    Query.greaterThan('date', from),
    Query.lessThan('date', to),
    ...queries,
  ]);
  return rows.filter((s) => parisMonth(s.date) === month);
}

/**
 * Parmi `userIds`, les membres non abonnés qui ont déjà utilisé leur sortie entre célibataires
 * du mois de `sortie` (sans compter `sortie` elle-même). Vide si ce n'est pas une sortie
 * entre célibataires.
 */
export async function usersAtCelibQuota(api, sortie, userIds) {
  const ids = new Set(userIds);
  if (!sortie.is_celibataires || !ids.size || !sortie.date) return new Set();
  const others = (await celibSortiesOfMonth(api, sortie.date)).filter((s) => s.$id !== sortie.$id);
  if (!others.length) return new Set();
  const rows = await listIn(
    api,
    'inscriptions',
    'sortie_id',
    others.map((s) => s.$id),
    [Query.equal('status', COUNTED)],
  );
  const counts = new Map();
  for (const row of rows) {
    if (ids.has(row.user_id)) counts.set(row.user_id, (counts.get(row.user_id) ?? 0) + 1);
  }
  const reached = new Set();
  for (const [id, n] of counts) {
    if (n >= FREE_CELIB_PER_MONTH && !(await isSubscriber(api, id))) reached.add(id);
  }
  return reached;
}

/** Refuse la participation d'un non-abonné qui a déjà utilisé sa sortie du mois. */
export async function checkCelibQuota(api, { sortie, userId }) {
  if ((await usersAtCelibQuota(api, sortie, [userId])).has(userId)) {
    fail(403, QUOTA_MESSAGE, QUOTA_REASON);
  }
}

/**
 * Vérifie, après coup, qu'une inscription ne dépasse pas le quota : deux inscriptions envoyées
 * au même moment peuvent passer toutes les deux la première vérification. On les classe par
 * date de passage dans leur statut ; celles au-delà du quota sont de trop (même classement pour
 * chaque appel, donc une seule recule). Renvoie true si `inscriptionId` est de trop.
 */
export async function overCelibQuota(api, { sortie, userId, inscriptionId }) {
  if (!sortie.is_celibataires || (await isSubscriber(api, userId))) return false;
  const sorties = await celibSortiesOfMonth(api, sortie.date);
  const rows = await listIn(
    api,
    'inscriptions',
    'sortie_id',
    sorties.map((s) => s.$id),
    [
      Query.equal('user_id', userId),
      Query.equal('status', COUNTED),
      Query.orderAsc('$updatedAt'),
      Query.orderAsc('$id'),
    ],
  );
  const rank = rows.findIndex((row) => row.$id === inscriptionId);
  return rank >= FREE_CELIB_PER_MONTH;
}

/** Réglage des admins : nombre entier, 0 ou plus (1 si absent ou illisible). */
export async function celibCreationLimit(api) {
  const setting = await api.getRow('app_settings', CELIB_CREATION_SETTING);
  let value;
  try {
    value = setting ? JSON.parse(setting.value) : DEFAULT_CELIB_CREATION;
  } catch {
    value = DEFAULT_CELIB_CREATION;
  }
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_CELIB_CREATION;
}

/**
 * Un organisateur non abonné crée au plus N sorties entre célibataires par mois (réglage des
 * admins, 0 = aucune). `excludeId` : la sortie modifiée, qui ne compte pas contre elle-même.
 */
export async function checkCelibCreation(api, { sortie, organizerId, subscriber, excludeId }) {
  if (!sortie.is_celibataires || subscriber) return;
  const max = await celibCreationLimit(api);
  const mine = (
    await celibSortiesOfMonth(api, sortie.date, [Query.equal('created_by', organizerId)])
  ).filter((s) => s.$id !== excludeId);
  if (mine.length < max) return;
  fail(
    403,
    max === 0
      ? 'Organiser une sortie entre célibataires est réservé aux abonnés. Abonnez-vous pour en organiser autant que vous le souhaitez !'
      : `Vous avez atteint votre limite de ${max} sortie${max > 1 ? 's' : ''} entre célibataires organisée${max > 1 ? 's' : ''} ce mois-ci. Abonnez-vous pour en organiser autant que vous le souhaitez !`,
    QUOTA_REASON,
  );
}
