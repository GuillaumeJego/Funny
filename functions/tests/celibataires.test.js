import { describe, expect, it } from 'vitest';
import { HttpError } from '../shared/appwrite.js';
import {
  QUOTA_REASON,
  checkCelibCreation,
  checkCelibQuota,
  overCelibQuota,
  parisMonth,
  usersAtCelibQuota,
} from '../shared/celibataires.js';
import { acceptInvitation, inviteCandidates, inviteMembers } from '../shared/invitations.js';
import { cleanSortie } from '../shared/sortie-rules.js';
import { premiumPreview } from '../shared/sorties.js';
import { createFakeApi } from './fake-api.js';

const NOW = new Date('2026-11-14T12:00:00Z');

const sortie = (id, date, extra = {}) => ({
  $id: id,
  title: `Sortie ${id}`,
  date,
  created_by: 'orga',
  status: 'published',
  is_celibataires: true,
  ...extra,
});

// Décembre : d1 et d2 ; janvier : j1 ; n1 : sortie classique de décembre.
const SORTIES = [
  sortie('d1', '2026-12-05T19:00:00.000Z'),
  sortie('d2', '2026-12-20T19:00:00.000Z'),
  sortie('j1', '2027-01-08T19:00:00.000Z'),
  sortie('n1', '2026-12-10T19:00:00.000Z', { is_celibataires: false }),
];

function celibApi({
  inscriptions = [],
  subscribers = [],
  admins = [],
  settings = [],
  sorties,
} = {}) {
  return createFakeApi(
    {
      profiles: [
        { $id: 'orga', username: 'Orga' },
        { $id: 'alice', username: 'Alice' },
        { $id: 'bob', username: 'Bob' },
      ],
      sorties: sorties ?? SORTIES,
      inscriptions,
      app_settings: settings,
    },
    { abonnes: subscribers, admins },
  );
}

const inscription = (id, sortieId, userId, status) => ({
  $id: id,
  sortie_id: sortieId,
  user_id: userId,
  status,
});

const errorOf = async (fn) => {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  return null;
};

const d2 = SORTIES[1];

describe('mois d’une sortie', () => {
  it('suit l’heure de Paris', () => {
    expect(parisMonth('2026-11-30T23:30:00Z')).toBe('2026-12');
    expect(parisMonth('2026-12-01T10:00:00Z')).toBe('2026-12');
    expect(parisMonth('2026-12-31T23:30:00Z')).toBe('2027-01');
  });
});

describe('quota de participation des non-abonnés', () => {
  it('une seule sortie entre célibataires par mois', async () => {
    const api = celibApi({ inscriptions: [inscription('i1', 'd1', 'alice', 'pending')] });
    const error = await errorOf(() => checkCelibQuota(api, { sortie: d2, userId: 'alice' }));
    expect(error).toBeInstanceOf(HttpError);
    expect(error.status).toBe(403);
    expect(error.reason).toBe(QUOTA_REASON);
    expect(error.message).toContain('limite mensuelle');
  });

  it('le quota repart le mois suivant (mois de la date de la sortie)', async () => {
    const api = celibApi({ inscriptions: [inscription('i1', 'd1', 'alice', 'pending')] });
    await checkCelibQuota(api, { sortie: SORTIES[2], userId: 'alice' });
  });

  it('les sorties classiques ne comptent pas et ne sont pas limitées', async () => {
    const api = celibApi({ inscriptions: [inscription('i1', 'n1', 'alice', 'pending')] });
    await checkCelibQuota(api, { sortie: d2, userId: 'alice' });
    const full = celibApi({ inscriptions: [inscription('i1', 'd1', 'alice', 'pending')] });
    await checkCelibQuota(full, { sortie: SORTIES[3], userId: 'alice' });
  });

  it('la liste d’attente compte, pas une désinscription ni une invitation en attente', async () => {
    const waiting = celibApi({ inscriptions: [inscription('i1', 'd1', 'alice', 'waiting')] });
    expect(await errorOf(() => checkCelibQuota(waiting, { sortie: d2, userId: 'alice' }))).not.toBe(
      null,
    );
    const free = celibApi({
      inscriptions: [
        inscription('i1', 'd1', 'alice', 'cancelled'),
        inscription('i2', 'd1', 'bob', 'invited'),
      ],
    });
    await checkCelibQuota(free, { sortie: d2, userId: 'alice' });
    await checkCelibQuota(free, { sortie: d2, userId: 'bob' });
  });

  it('une sortie supprimée ou annulée ne pénalise pas', async () => {
    const api = celibApi({
      sorties: [sortie('d1', '2026-12-05T19:00:00.000Z', { status: 'cancelled' }), d2],
      inscriptions: [
        inscription('i1', 'd1', 'alice', 'pending'),
        inscription('i2', 'supprimee', 'alice', 'pending'),
      ],
    });
    await checkCelibQuota(api, { sortie: d2, userId: 'alice' });
  });

  it('se réinscrire à la même sortie ne compte pas deux fois', async () => {
    const api = celibApi({ inscriptions: [inscription('i1', 'd2', 'alice', 'pending')] });
    await checkCelibQuota(api, { sortie: d2, userId: 'alice' });
  });

  it('abonnés et admins : illimité', async () => {
    const api = celibApi({
      inscriptions: [
        inscription('i1', 'd1', 'alice', 'pending'),
        inscription('i2', 'd1', 'bob', 'pending'),
      ],
      subscribers: ['alice'],
      admins: ['bob'],
    });
    await checkCelibQuota(api, { sortie: d2, userId: 'alice' });
    await checkCelibQuota(api, { sortie: d2, userId: 'bob' });
  });

  it('fin d’abonnement : il garde ses sorties, mais n’en rejoint plus ce mois-ci', async () => {
    // Inscrit à d1 et j1 quand il était abonné : rien n'est retiré.
    const api = celibApi({
      inscriptions: [
        inscription('i1', 'd1', 'alice', 'pending'),
        inscription('i2', 'j1', 'alice', 'pending'),
      ],
    });
    expect(await errorOf(() => checkCelibQuota(api, { sortie: d2, userId: 'alice' }))).not.toBe(
      null,
    );
    expect(api.tables.get('inscriptions').every((i) => i.status === 'pending')).toBe(true);
  });

  it('deux inscriptions envoyées en même temps : la seconde est de trop', async () => {
    const api = celibApi();
    const a = await api.createRow('inscriptions', 'a', {
      sortie_id: 'd1',
      user_id: 'alice',
      status: 'pending',
    });
    const b = await api.createRow('inscriptions', 'b', {
      sortie_id: 'd2',
      user_id: 'alice',
      status: 'pending',
    });
    const args = { sortie: d2, userId: 'alice' };
    expect(await overCelibQuota(api, { ...args, inscriptionId: a.$id })).toBe(false);
    expect(await overCelibQuota(api, { ...args, inscriptionId: b.$id })).toBe(true);
  });
});

describe('création par un non-abonné (réglage des admins)', () => {
  const draft = { is_celibataires: true, date: '2026-12-28T19:00:00.000Z' };

  it('1 par mois par défaut', async () => {
    const api = celibApi();
    // orga a déjà créé d1, d2 en décembre.
    const error = await errorOf(() =>
      checkCelibCreation(api, { sortie: draft, organizerId: 'orga', subscriber: false }),
    );
    expect(error?.reason).toBe(QUOTA_REASON);
    await checkCelibCreation(api, {
      sortie: { ...draft, date: '2027-02-10T19:00:00.000Z' },
      organizerId: 'orga',
      subscriber: false,
    });
  });

  it('suit le nombre choisi par l’admin, 0 compris', async () => {
    const three = celibApi({ settings: [{ $id: 'celibataires_creation_max', value: '3' }] });
    await checkCelibCreation(three, { sortie: draft, organizerId: 'orga', subscriber: false });
    const zero = celibApi({
      sorties: [],
      settings: [{ $id: 'celibataires_creation_max', value: '0' }],
    });
    const error = await errorOf(() =>
      checkCelibCreation(zero, { sortie: draft, organizerId: 'orga', subscriber: false }),
    );
    expect(error?.message).toContain('réservé aux abonnés');
  });

  it('abonné : illimité ; sortie classique : pas concernée ; la sortie modifiée ne compte pas', async () => {
    const api = celibApi({ sorties: [SORTIES[0]] });
    await checkCelibCreation(api, { sortie: draft, organizerId: 'orga', subscriber: true });
    await checkCelibCreation(api, {
      sortie: { ...draft, is_celibataires: false },
      organizerId: 'orga',
      subscriber: false,
    });
    await checkCelibCreation(api, {
      sortie: draft,
      organizerId: 'orga',
      subscriber: false,
      excludeId: 'd1',
    });
  });

  it('ne compte pas dans le quota de participation', async () => {
    const api = celibApi({
      inscriptions: [inscription('o1', 'd1', 'orga', 'confirmed')],
    });
    await checkCelibQuota(api, { sortie: d2, userId: 'orga' });
  });
});

describe('invitations aux sorties entre célibataires', () => {
  const invitable = (extra = {}) =>
    celibApi({
      inscriptions: [
        inscription('i0', 'd2', 'orga', 'confirmed'),
        inscription('i1', 'd1', 'alice', 'pending'),
      ],
      subscribers: ['orga'],
      ...extra,
    });

  it('n’invite pas un non-abonné qui a déjà sa sortie du mois', async () => {
    const api = invitable();
    const { invited, skipped } = await inviteMembers(api, {
      sortie: d2,
      organizerId: 'orga',
      userIds: ['alice', 'bob'],
      now: NOW,
    });
    expect(invited).toEqual(['bob']);
    expect(skipped).toEqual(['alice']);
  });

  it('le montre « limite atteinte » dans la liste', async () => {
    const api = invitable();
    api.tables.set('friendships', [
      { $id: 'f1', requester_id: 'orga', receiver_id: 'alice', status: 'accepted' },
      { $id: 'f2', requester_id: 'bob', receiver_id: 'orga', status: 'accepted' },
    ]);
    const { friends } = await inviteCandidates(api, { sortie: d2, organizerId: 'orga', now: NOW });
    expect(friends.map((f) => [f.id, f.state])).toEqual([
      ['alice', 'limit'],
      ['bob', null],
    ]);
  });

  it('accepter une invitation au-delà du quota est refusé, l’invitation reste', async () => {
    const api = invitable();
    const invite = await api.createRow('inscriptions', 'inv', {
      sortie_id: 'd2',
      user_id: 'alice',
      status: 'invited',
    });
    const error = await errorOf(() => acceptInvitation(api, { sortie: d2, inscription: invite }));
    expect(error?.reason).toBe(QUOTA_REASON);
    expect(api.tables.get('inscriptions').find((i) => i.$id === 'inv').status).toBe('invited');
  });

  it('usersAtCelibQuota ignore les sorties classiques', async () => {
    const api = invitable();
    expect(await usersAtCelibQuota(api, { ...d2, is_celibataires: false }, ['alice'])).toEqual(
      new Set(),
    );
  });
});

describe('champ « sortie entre célibataires »', () => {
  it('est gardé par cleanSortie et dans l’aperçu flouté', () => {
    const data = cleanSortie(
      {
        title: 'Apéro',
        theme_id: 'restaurant',
        date: '2026-12-05T19:00',
        location: 'Rennes',
        is_celibataires: true,
      },
      NOW,
    );
    expect(data.is_celibataires).toBe(true);
    expect(premiumPreview({ ...data, $id: 'x' }).is_celibataires).toBe(true);
    expect(
      cleanSortie(
        { title: 'Apéro', theme_id: 'restaurant', date: '2026-12-05T19:00', location: 'Rennes' },
        NOW,
      ).is_celibataires,
    ).toBe(false);
  });
});
