import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import GroupScreen, { downloadTextFile } from './GroupScreen';
import type { GroupRepositories } from '../../data/repositories';
import type { Group, Unsubscribe } from '../../data/models';

// Phase 4 renders the full planning catalog on this screen; label
// queries over that DOM need more than the 5s default on slow hosts.
vi.setConfig({ testTimeout: 30000 });
// The guest-picker tests wait for the async join handshake before the
// picker appears; the default 1s async-util timeout flakes under load.
configure({ asyncUtilTimeout: 15000 });

const GROUP_ID = 'E'.repeat(43);
const MEMBER_ID = 'member-1';

interface StubRepos {
  group: {
    subscribeGroup: GroupRepositories['group']['subscribeGroup'];
    subscribeJoinOptions: GroupRepositories['group']['subscribeJoinOptions'];
    setName: ReturnType<typeof vi.fn>;
    setGroupDescription: ReturnType<typeof vi.fn>;
    setArchived: ReturnType<typeof vi.fn>;
    setPersonen: ReturnType<typeof vi.fn>;
    setTage: ReturnType<typeof vi.fn>;
    setAntialkoholiker: ReturnType<typeof vi.fn>;
    deleteGroup: ReturnType<typeof vi.fn>;
    exportGroup: ReturnType<typeof vi.fn>;
  };
  members: {
    subscribeMembers: GroupRepositories['members']['subscribeMembers'];
    upsertMember: ReturnType<typeof vi.fn>;
    setDisplayName: ReturnType<typeof vi.fn>;
    setCostFactor: ReturnType<typeof vi.fn>;
    deleteMember: ReturnType<typeof vi.fn>;
    leaveGroup: ReturnType<typeof vi.fn>;
    findMemberId: ReturnType<typeof vi.fn>;
    registerIdentity: ReturnType<typeof vi.fn>;
    joinAsNew: ReturnType<typeof vi.fn>;
    claimGuest: ReturnType<typeof vi.fn>;
    subscribeIdentity: ReturnType<typeof vi.fn>;
    claimAlias: ReturnType<typeof vi.fn>;
    releaseAlias: ReturnType<typeof vi.fn>;
    renameGuestAlias: ReturnType<typeof vi.fn>;
  };
  repos: GroupRepositories;
}

function stubRepos(options: {
  withOwnMember?: boolean;
  withOtherMember?: boolean;
  asAdmin?: boolean;
  /** Extra member records keyed by id (guest aliases / claimed guests). */
  extraMembers?: Record<string, { displayName?: string; joinedAt: number; isAlias?: boolean; wasAlias?: boolean }>;
  uidMembers?: Record<string, string>;
  joinOptions?: { ready?: boolean; joinClosed?: boolean; guests?: Record<string, string> };
  archived?: boolean;
} = {}): StubRepos {
  const group = {
    groupId: GROUP_ID,
    subscribeGroup: (callback: (group: Group) => void): Unsubscribe => {
      callback({
        groupId: GROUP_ID,
        info: {
          name: 'Ostsee-Törn',
          description: 'Zwei Tage an der Ostsee',
          schemaVersion: 1,
          createdAt: 1,
          updatedAt: 1,
          ...(options.archived ? { archived: true } : {}),
        },
        params: { personen: 9, tage: 7, antialkoholiker: 2 },
      });
      return () => {};
    },
    subscribeJoinOptions: (callback: (options: { ready: boolean; joinClosed: boolean; guests: Record<string, string> }) => void): Unsubscribe => {
      callback({
        ready: options.joinOptions?.ready !== false,
        joinClosed: options.joinOptions?.joinClosed === true,
        guests: options.joinOptions?.guests ?? {},
      });
      return () => {};
    },
    setName: vi.fn(async () => {}),
    setGroupDescription: vi.fn(async () => {}),
    setJoinClosed: vi.fn(async () => {}),
    setArchived: vi.fn(async () => {}),
    setPersonen: vi.fn(async () => {}),
    setTage: vi.fn(async () => {}),
    setAntialkoholiker: vi.fn(async () => {}),
    deleteGroup: vi.fn(async () => {}),
    exportGroup: vi.fn(async () => ({
      format: 'travelhub-group' as const,
      version: 1 as const,
      exportedAt: '2026-12-11T00:00:00.000Z',
      group: { info: { name: 'Ostsee-Törn' } },
    })),
  };
  const members = {
    groupId: GROUP_ID,
    subscribeMembers: (
      callback: (m: Record<string, { displayName?: string; joinedAt: number; isAlias?: boolean; wasAlias?: boolean }>) => void,
    ): Unsubscribe => {
      callback(
        options.withOwnMember
          ? {
              [MEMBER_ID]: { displayName: 'Martina', joinedAt: 123 },
              ...(options.withOtherMember ? { 'member-2': { displayName: 'Ron', joinedAt: 456 } } : {}),
              ...(options.extraMembers ?? {}),
            }
          : { ...(options.extraMembers ?? {}) },
      );
      return () => {};
    },
    upsertMember: vi.fn(async () => {}),
    setDisplayName: vi.fn(async () => {}),
    setCostFactor: vi.fn(async () => {}),
    deleteMember: vi.fn(async () => {}),
    leaveGroup: vi.fn(async () => {}),
    findMemberId: vi.fn(async () => null),
    registerIdentity: vi.fn(async () => {}),
    joinAsNew: vi.fn(async () => {}),
    claimGuest: vi.fn(async () => {}),
    subscribeIdentity: vi.fn(() => () => {}),
    claimAlias: vi.fn(async () => {}),
    releaseAlias: vi.fn(async () => {}),
    renameGuestAlias: vi.fn(async () => {}),
    subscribeUidMembers: (callback: (m: Record<string, string>) => void): Unsubscribe => {
      callback(options.uidMembers ?? { 'firebase-uid': MEMBER_ID });
      return () => {};
    },
    subscribeAdmins: (callback: (admins: Record<string, boolean>) => void): Unsubscribe => {
      callback(options.asAdmin ? { [MEMBER_ID]: true } : {});
      return () => {};
    },
  };
  const noopSubscribe = () => () => {};
  const repos = {
    group,
    members,
    plan: { groupId: GROUP_ID, subscribePlan: noopSubscribe, subscribeSelections: noopSubscribe },
    manualItems: { groupId: GROUP_ID, subscribeManualItems: noopSubscribe },
    shoppingState: { groupId: GROUP_ID, subscribeShoppingState: noopSubscribe },
    shoppingOverrides: { groupId: GROUP_ID, subscribeShoppingOverrides: noopSubscribe },
    bringItems: { groupId: GROUP_ID, subscribeBringItems: noopSubscribe },
    survey: {
      groupId: GROUP_ID,
      subscribeSurvey: noopSubscribe,
      setDietaryFlag: vi.fn(),
    },
    expenses: {
      groupId: GROUP_ID,
      subscribeExpenses: noopSubscribe,
      subscribeSettlements: noopSubscribe,
      subscribeBookingLog: noopSubscribe,
    },
  } as unknown as GroupRepositories;
  return { group, members, repos };
}

function subscribeConnected(callback: (connected: boolean) => void): Unsubscribe {
  callback(true);
  return () => {};
}

/** Controllable connected stub: starts at `initial`, flips via `set`. */
function controllableConnected(initial: boolean) {
  let callback: ((connected: boolean) => void) | null = null;
  return {
    subscribe: (cb: (connected: boolean) => void): Unsubscribe => {
      callback = cb;
      cb(initial);
      return () => {
        callback = null;
      };
    },
    set: (connected: boolean) => {
      act(() => callback?.(connected));
    },
  };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('GroupScreen', () => {
  it('shows group name, params, members and connection status; edits per field', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { group, members, repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Ostsee-Törn' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Online'),
    ).toBeInTheDocument();
    expect(members.upsertMember).toHaveBeenCalledWith(MEMBER_ID, 'Martina');

    // Settings/members live behind the group menu (#9).
    fireEvent.click(
      screen.getByRole('button', { name: 'Einstellungen' }),
    );
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    expect(screen.getByText(/Martina \(du\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('🧭 Gruppe und Reise'));

    const personenInput = screen.getByLabelText('Personen');
    fireEvent.change(personenInput, { target: { value: '12' } });
    fireEvent.blur(personenInput);
    await waitFor(() => expect(group.setPersonen).toHaveBeenCalledWith(12));

    const nameInput = screen.getByLabelText('Gruppenname');
    fireEvent.change(nameInput, { target: { value: 'Neuer Name' } });
    fireEvent.blur(nameInput);
    await waitFor(() =>
      expect(group.setName).toHaveBeenCalledWith('Neuer Name'),
    );
  });

  it('uses a pre-assigned stable member before writing the local display name', async () => {
    localStorage.setItem('travelhub:memberId', 'temporary-device-member');
    localStorage.setItem('travelhub:displayName', 'Ronny');
    const { members, repos } = stubRepos({ withOtherMember: true });
    members.findMemberId.mockResolvedValue('member-2');

    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-preassigned"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(members.upsertMember).toHaveBeenCalledWith('member-2', 'Ronny');
    });
    expect(members.upsertMember).not.toHaveBeenCalledWith('temporary-device-member', 'Ronny');
    expect(members.registerIdentity).not.toHaveBeenCalled();
  });

  it('starts group-content subscriptions only after the join handshake (WP1)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { members, repos } = stubRepos();
    const subscribeGroup = vi.fn(repos.group.subscribeGroup);
    repos.group.subscribeGroup = subscribeGroup;
    const subscribeMembers = vi.fn(members.subscribeMembers);
    members.subscribeMembers = subscribeMembers;
    let resolveFind!: (value: string | null) => void;
    members.findMemberId.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveFind = resolve;
        }),
    );

    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-join"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    // Handshake pending on findMemberId: no group content subscribed
    // or mounted yet (member-only read rules would deny it anyway).
    await waitFor(() =>
      expect(members.findMemberId).toHaveBeenCalledWith('firebase-uid-join'),
    );
    expect(subscribeGroup).not.toHaveBeenCalled();
    expect(subscribeMembers).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('heading', { name: 'Frühstück' }),
    ).not.toBeInTheDocument();

    // Known member: fast path continues to the member upsert, and
    // only then do the content subscriptions start.
    await act(async () => {
      resolveFind(MEMBER_ID);
    });
    await waitFor(() =>
      expect(members.upsertMember).toHaveBeenCalledWith(MEMBER_ID, 'Martina'),
    );
    await waitFor(() => expect(subscribeGroup).toHaveBeenCalled());
    expect(subscribeMembers).toHaveBeenCalled();
    expect(members.registerIdentity).not.toHaveBeenCalled();
  });

  it('requires a named pre-join decision before creating a new member', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    // No stored display name: brand-new joiner via link.
    const { members, repos } = stubRepos();
    const subscribeGroup = vi.fn(repos.group.subscribeGroup);
    repos.group.subscribeGroup = subscribeGroup;

    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-first-join"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: 'Der Gruppe beitreten' }),
    ).toBeInTheDocument();
    expect(members.registerIdentity).not.toHaveBeenCalled();
    expect(members.upsertMember).not.toHaveBeenCalled();
    expect(subscribeGroup).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Als neues Mitglied beitreten' }));
    expect(await screen.findByText('Bitte gib deinen Anzeigenamen ein.')).toBeInTheDocument();
    expect(members.joinAsNew).not.toHaveBeenCalled();

    const nameInput = screen.getByLabelText('Dein Anzeigename');
    fireEvent.change(nameInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Als neues Mitglied beitreten' }));
    expect(await screen.findByText('Bitte gib deinen Anzeigenamen ein.')).toBeInTheDocument();
    expect(members.joinAsNew).not.toHaveBeenCalled();

    const tooLongName = '123456789012345678901';
    fireEvent.change(nameInput, { target: { value: tooLongName } });
    fireEvent.click(screen.getByRole('button', { name: 'Als neues Mitglied beitreten' }));
    expect(await screen.findByText('Der Anzeigename darf höchstens 20 Zeichen lang sein.')).toBeInTheDocument();
    expect(members.joinAsNew).not.toHaveBeenCalled();

    const maxLengthName = tooLongName.slice(0, 20);
    fireEvent.change(nameInput, { target: { value: maxLengthName } });
    fireEvent.click(screen.getByRole('button', { name: 'Als neues Mitglied beitreten' }));
    await waitFor(() =>
      expect(members.joinAsNew).toHaveBeenCalledWith(
        'firebase-uid-first-join',
        MEMBER_ID,
        maxLengthName,
      ),
    );
    await waitFor(() => expect(subscribeGroup).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Ohne Namen weiter' })).not.toBeInTheDocument();
  });

  it('prompts for a display name on first join and allows skipping', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    const { members, repos } = stubRepos();
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Dein Anzeigename (optional)' }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Ohne Namen weiter' }),
    );
    await waitFor(() =>
      expect(members.upsertMember).toHaveBeenCalledWith(MEMBER_ID),
    );
    expect(
      screen.queryByRole('heading', { name: 'Dein Anzeigename (optional)' }),
    ).not.toBeInTheDocument();
  });

  it('does not expose group deletion to non-admin members', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { group, repos } = stubRepos({ withOwnMember: true });

    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    expect(
      screen.queryByRole('heading', { name: '🗑️ Gruppe löschen' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Gruppe löschen' }),
    ).not.toBeInTheDocument();
    expect(group.deleteGroup).not.toHaveBeenCalled();
  });

  it('deletes the group only after the German confirmation as an admin', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { group, repos } = stubRepos({ withOwnMember: true, asAdmin: true });
    const onNavigateHome = vi.fn();
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={onNavigateHome}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Einstellungen' }),
    );
    fireEvent.click(screen.getByText('🗑️ Gruppe löschen'));
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe löschen' }));
    expect(group.deleteGroup).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Gruppe wirklich löschen\?/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ja, löschen' }));
    await waitFor(() => expect(group.deleteGroup).toHaveBeenCalled());
    await waitFor(() => expect(onNavigateHome).toHaveBeenCalled());
  });

  it('archives and reactivates a group only after confirmation', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { group, repos } = stubRepos({ withOwnMember: true, asAdmin: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    expect(screen.getByRole('heading', { name: '🗄️ Gruppe archivieren' })).toBeInTheDocument();
    const archiveDetails = screen.getByRole('heading', { name: '🗄️ Gruppe archivieren' }).closest('details');
    expect(archiveDetails).not.toHaveAttribute('open');
    fireEvent.click(
      screen.getByRole('heading', { name: '🗄️ Gruppe archivieren' }).closest('summary') as HTMLElement,
    );
    expect(screen.getByText(/Die Gruppe bleibt für alle Mitglieder geöffnet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe archivieren' }));
    expect(group.setArchived).not.toHaveBeenCalled();
    expect(screen.getByText('Gruppe wirklich archivieren?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ja, archivieren' }));
    await waitFor(() => expect(group.setArchived).toHaveBeenCalledWith(true));

    const { group: archivedGroup, repos: archivedRepos } = stubRepos({
      withOwnMember: true,
      asAdmin: true,
      archived: true,
    });
    cleanup();
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={archivedRepos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    expect(screen.getByRole('heading', { name: '🗄️ Gruppe aktivieren' })).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('heading', { name: '🗄️ Gruppe aktivieren' }).closest('summary') as HTMLElement,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe aktivieren' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, wieder aktivieren' }));
    await waitFor(() => expect(archivedGroup.setArchived).toHaveBeenCalledWith(false));
  });

  it('requires two confirmations and the exact member name before deletion', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { members, repos } = stubRepos({ withOwnMember: true, withOtherMember: true, asAdmin: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    fireEvent.click(screen.getByRole('button', { name: 'Ron löschen' }));
    expect(screen.getByText(/Mitglied wirklich löschen\?/)).toBeInTheDocument();
    expect(members.deleteMember).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Weiter zur zweiten Bestätigung' }));
    const nameInput = screen.getByLabelText('Name des Mitglieds');
    fireEvent.change(nameInput, { target: { value: 'falsch' } });
    expect(screen.getByRole('button', { name: 'Unwiderruflich löschen' })).toBeDisabled();
    fireEvent.change(nameInput, { target: { value: 'Ron' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unwiderruflich löschen' }));
    await waitFor(() => expect(members.deleteMember).toHaveBeenCalledWith('member-2', MEMBER_ID));
  });

  it('shows Gruppe verlassen only in the own member entry below the cost factor', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true, withOtherMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    const leaveButtons = screen.getAllByRole('button', { name: 'Gruppe verlassen' });
    expect(leaveButtons).toHaveLength(1);
    const ownEntry = leaveButtons[0].closest('li');
    expect(ownEntry?.textContent).toContain('Martina (du)');
    expect(ownEntry?.textContent).not.toContain('Ron');
  });

  it('leaves the group only after confirmation and navigates home', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const onNavigateHome = vi.fn();
    const { members, repos } = stubRepos({ withOwnMember: true, withOtherMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={onNavigateHome}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    fireEvent.click(screen.getByRole('button', { name: 'Gruppe verlassen' }));
    expect(screen.getByRole('alertdialog', { name: /Gruppe wirklich verlassen\?/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(members.leaveGroup).not.toHaveBeenCalled();
    expect(onNavigateHome).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog', { name: /Gruppe wirklich verlassen\?/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gruppe verlassen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, Gruppe verlassen' }));
    await waitFor(() => expect(members.leaveGroup).toHaveBeenCalledWith(MEMBER_ID, MEMBER_ID));
    await waitFor(() => expect(onNavigateHome).toHaveBeenCalledTimes(1));
  });

  it('shows a hint instead of leaving as the last administrator', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true, withOtherMember: true, asAdmin: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    expect(screen.getByText(/letzte Administrator.*nicht verlassen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gruppe verlassen' })).not.toBeInTheDocument();
  });

  it('shows the group name and its description in the header, with the TravelHub mark as home link', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    const onNavigateHome = vi.fn();
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={onNavigateHome}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Ostsee-Törn' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Zwei Tage an der Ostsee')).toBeInTheDocument();
    expect(screen.queryByText('TRAVELHUB / GRUPPE')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'TravelHub Startseite' }));
    expect(onNavigateHome).toHaveBeenCalledTimes(1);
  });

  it('hides the description block when the group has none', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    repos.group.subscribeGroup = ((callback: (group: Group) => void) => {
      callback({
        groupId: GROUP_ID,
        info: {
          name: 'Ohne Beschreibung',
          schemaVersion: 1,
          createdAt: 1,
          updatedAt: 1,
        },
        params: { personen: 4, tage: 1, antialkoholiker: 0 },
      });
      return () => {};
    }) as GroupRepositories['group']['subscribeGroup'];
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Ohne Beschreibung' })).toBeInTheDocument();
    expect(screen.queryByText(/Zwei Tage/)).not.toBeInTheDocument();
  });

  it('shows precise connection details when the badge is clicked and hides them on the second click', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    const badge = screen.getByRole('button', { name: /Verbindungsstatus: Online/ });
    expect(screen.queryByRole('group', { name: 'Verbindungsdetails' })).not.toBeInTheDocument();
    fireEvent.click(badge);

    const details = screen.getByRole('group', { name: 'Verbindungsdetails' });
    expect(details).toHaveTextContent('Browser: online');
    expect(details).toHaveTextContent('Firebase: verbunden');
    expect(details).toHaveTextContent('Änderungen werden sofort synchronisiert.');

    // Browser-offline while the RTDB signal still says "connected":
    // the details show both signals instead of only the effective state.
    fireEvent(window, new Event('offline'));
    expect(details).toHaveTextContent('Browser: offline');
    expect(details).toHaveTextContent('Firebase: verbunden');
    expect(details).toHaveTextContent('lokal gesammelt');

    fireEvent.click(screen.getByRole('button', { name: /Verbindungsstatus: Offline/ }));
    expect(screen.queryByRole('group', { name: 'Verbindungsdetails' })).not.toBeInTheDocument();
  });

  it('shows a single yellow Sync-Fail pill instead of Online and reveals the sync block on click', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    const onDismissSyncError = vi.fn();
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
        syncError
        onDismissSyncError={onDismissSyncError}
      />,
    );

    const badge = screen.getByRole('button', { name: /Sync-Fail/ });
    expect(badge).toHaveTextContent('Sync-Fail');
    expect(screen.queryByRole('button', { name: /Verbindungsstatus: Online/ })).not.toBeInTheDocument();

    fireEvent.click(badge);
    const details = screen.getByRole('group', { name: 'Verbindungsdetails' });
    expect(details).toHaveTextContent('Synchronisierung fehlgeschlagen');
    expect(details).toHaveTextContent('F5');
    expect(details).toHaveTextContent('Quittieren');

    fireEvent.click(screen.getByRole('button', { name: 'Quittieren' }));
    expect(onDismissSyncError).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('group', { name: 'Verbindungsdetails' })).not.toBeInTheDocument();
  });

  it('saves the edited group description from settings', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { group, repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('🧭 Gruppe und Reise'));
    const descriptionInput = screen.getByLabelText('Gruppenbeschreibung (optional)');
    fireEvent.change(descriptionInput, { target: { value: 'Eine Woche Kroatien' } });
    fireEvent.blur(descriptionInput);
    await waitFor(() =>
      expect(group.setGroupDescription).toHaveBeenCalledWith('Eine Woche Kroatien'),
    );
  });

  it('shows joined date in the expanded member detail and no Faktor display there (#25)', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true, withOtherMember: true, asAdmin: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    const joinedElements = screen.getAllByText(/Beigetreten am/);
    expect(joinedElements).toHaveLength(2);
    for (const element of joinedElements) {
      expect(element.closest('.member-details-content')).not.toBeNull();
      expect(element.closest('summary')).toBeNull();
      expect(element.closest('details')).not.toHaveAttribute('open');
    }
    expect(screen.queryByText(/Faktor 1/)).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Kostenfaktor')).toHaveLength(2);
  });

  it('shows the German offline text on a browser offline event (P6-W01)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );
    expect(
      screen.getByText('Online'),
    ).toBeInTheDocument();

    fireEvent(window, new Event('offline'));
    expect(
      screen.getByText(
        'Offline',
      ),
    ).toBeInTheDocument();

    fireEvent(window, new Event('online'));
    expect(
      screen.getByText('Online'),
    ).toBeInTheDocument();
  });

  it('renders offline without authUid and defers the handshake until reconnect (P3-W02)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { members, repos } = stubRepos();
    const connected = controllableConnected(false);
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={connected.subscribe}
        onNavigateHome={vi.fn()}
      />,
    );

    // Screen renders with the locally stored identity while offline…
    expect(
      screen.getByRole('heading', { name: 'Ostsee-Törn' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Offline',
      ),
    ).toBeInTheDocument();
    // …but no identity handshake traffic happens.
    expect(members.findMemberId).not.toHaveBeenCalled();
    expect(members.registerIdentity).not.toHaveBeenCalled();
    expect(members.upsertMember).not.toHaveBeenCalled();

    // On reconnect the deferred upsert runs (legacy no-authUid path).
    connected.set(true);
    await waitFor(() =>
      expect(members.upsertMember).toHaveBeenCalledWith(MEMBER_ID, 'Martina'),
    );
    expect(members.findMemberId).not.toHaveBeenCalled();
    expect(members.registerIdentity).not.toHaveBeenCalled();
  });

  it('defers pre-join onboarding until a fresh identity reconnects (P3-W02)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { members, repos } = stubRepos();
    const connected = controllableConnected(false);
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-offline"
        repositories={repos}
        subscribeToConnected={connected.subscribe}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Ostsee-Törn' }),
    ).toBeInTheDocument();
    expect(members.findMemberId).not.toHaveBeenCalled();
    expect(members.registerIdentity).not.toHaveBeenCalled();
    expect(members.upsertMember).not.toHaveBeenCalled();

    connected.set(true);
    expect(await screen.findByRole('heading', { name: 'Der Gruppe beitreten' })).toBeInTheDocument();
    expect(screen.getByLabelText('Dein Anzeigename')).toHaveValue('Martina');
    expect(members.findMemberId).toHaveBeenCalledWith('firebase-uid-offline');
    expect(members.registerIdentity).not.toHaveBeenCalled();
    expect(members.upsertMember).not.toHaveBeenCalled();
  });

  it('places the icon-only global disclosure action in the full-width menu toolbar', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    // The global expand button is hidden on Start (no disclosures there).
    expect(
      screen.queryByRole('button', { name: 'Alle Karten auf- oder zuklappen' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Menüplanung' }));

    const toggle = screen.getByRole('button', {
      name: 'Alle Karten auf- oder zuklappen',
    });
    expect(toggle.textContent).toBe('');
    expect(toggle.querySelector('svg')).toHaveAttribute('viewBox', '0 0 24 24');
    expect(toggle.closest('.group-menu-toolbar')?.querySelector('#group-navigation'))
      .not.toBeNull();
  });

  it('scrolls to the top when opening section help', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Hilfe zu Start' }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(screen.getByRole('heading', { name: /Start/ })).toBeInTheDocument();
    scrollTo.mockRestore();
  });

  it('collapses a mixed disclosure state before expanding all cards', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Menüplanung' }));
    const breakfast = screen.getByRole('heading', { name: 'Frühstück' }).closest('details');
    expect(breakfast).not.toBeNull();
    expect(breakfast).not.toHaveAttribute('open');

    fireEvent.click(screen.getByText('Frühstück'));
    expect(breakfast).toHaveAttribute('open');

    const toggle = screen.getByRole('button', {
      name: 'Alle Karten auf- oder zuklappen',
    });
    fireEvent.click(toggle);
    expect(breakfast).not.toHaveAttribute('open');

    fireEvent.click(toggle);
    expect(breakfast).toHaveAttribute('open');
  });

  it('switches sections via the group menu, showing one at a time (#9)', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    // Default: Start page with link tiles.
    expect(
      screen.getByRole('button', {
        name: 'Start',
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByText('Als Nächstes')).not.toBeInTheDocument();
    expect(
      screen.getByText(/0\/0 eingepackt · 0\/1 Antworten · Ernährung offen/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Frühstück' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Menüplanung' }));
    expect(
      screen.getByRole('heading', { name: 'Frühstück' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Einkaufsliste' }));
    expect(
      screen.getByRole('heading', { name: 'Übersicht' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Frühstück' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gruppenkasse' }));
    expect(
      screen.getByRole('heading', { name: 'Übersicht' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('📋 Buchungslog'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Einkaufsliste' }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Rezepte' }),
    );
    expect(
      screen.getByText('Noch keine Gerichte ausgewählt.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Einkaufsliste' }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Einstellungen' }),
    );
    expect(
      screen.getByRole('heading', { name: /Gruppe und Reise/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Mitglieder/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Rezept-Anleitungen' }),
    ).not.toBeInTheDocument();
  });

  it('opens Abstimmung with Mitbringen as first block', () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole('button', { name: 'Wer bringt was?' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Abstimmung' }));
    expect(
      screen.getByRole('heading', { name: 'Übersicht' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Mitbringen' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Statistik/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Deine Angaben' }),
    ).not.toBeInTheDocument();
  });

  it('downloads the group JSON on export (P6-W02)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    try {
      const { group, repos } = stubRepos({ withOwnMember: true });
      render(
        <GroupScreen
          groupId={GROUP_ID}
          repositories={repos}
          subscribeToConnected={subscribeConnected}
          onNavigateHome={vi.fn()}
        />,
      );

      fireEvent.click(
        screen.getByRole('button', { name: 'Einstellungen' }),
      );
      fireEvent.click(screen.getByText('💾 Sicherung'));
      fireEvent.click(
        screen.getByRole('button', { name: 'Gruppe exportieren (JSON)' }),
      );

      await waitFor(() => expect(group.exportGroup).toHaveBeenCalled());
      await waitFor(() =>
        expect(screen.getByText('Gruppe exportiert.')).toBeInTheDocument(),
      );
      expect(createObjectURL).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalled();
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    } finally {
      clickSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('shows a German error (no crash) when export fails', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { group, repos } = stubRepos({ withOwnMember: true });
    group.exportGroup.mockRejectedValue(new Error('group missing'));
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Einstellungen' }),
    );
    fireEvent.click(screen.getByText('💾 Sicherung'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Gruppe exportieren (JSON)' }),
    );

    expect(
      await screen.findByText(/Gruppe konnte nicht exportiert werden/),
    ).toBeInTheDocument();
  });

  it('requires an entered name and claims a selected free guest', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    const { members, repos } = stubRepos({
      joinOptions: {
        joinClosed: true,
        guests: { 'guest-1': 'Familie Müller' },
      },
    });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-picker"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Der Gruppe beitreten' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Dein Anzeigename'), {
      target: { value: 'Paul Chrome' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Als „Familie Müller“ beitreten' }));
    await waitFor(() =>
      expect(members.claimGuest).toHaveBeenCalledWith(
        'firebase-uid-picker',
        'guest-1',
        'Paul Chrome',
      ),
    );
    await waitFor(() => {
      expect(localStorage.getItem(`travelhub:claimedGuest:${GROUP_ID}`)).toBe('guest-1');
      expect(localStorage.getItem(`travelhub:guestPickerPending:${GROUP_ID}`)).toBeNull();
    });

    expect(screen.queryByRole('heading', { name: 'Der Gruppe beitreten' })).not.toBeInTheDocument();
    expect(members.claimAlias).not.toHaveBeenCalled();
  });

  it('does not create a member when a closed group has no free guests', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    const { members, repos } = stubRepos({
      joinOptions: {
        joinClosed: true,
        guests: {},
      },
    });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-picker-skip"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(await screen.findByText('Es sind keine freien Gastzugänge mehr verfügbar. Bitte wende dich an einen Gruppenadministrator.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Als neues Mitglied beitreten' })).not.toBeInTheDocument();
    expect(members.joinAsNew).not.toHaveBeenCalled();
    expect(members.claimGuest).not.toHaveBeenCalled();
  });

  it('fails closed until an admin initializes the pre-join guest list', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    const { members, repos } = stubRepos({
      joinOptions: {
        ready: false,
        joinClosed: true,
        guests: { 'guest-1': 'Vorab angelegt' },
      },
    });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-uninitialized"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(await screen.findByText('Die Gastliste wurde noch nicht eingerichtet. Bitte wende dich an einen Gruppenadministrator.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /beitreten/i })).not.toBeInTheDocument();
    expect(members.claimGuest).not.toHaveBeenCalled();
    expect(members.joinAsNew).not.toHaveBeenCalled();
  });

  it('does not list guests already linked to another device (#59)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    const { repos } = stubRepos({
      withOwnMember: true,
      extraMembers: {
        'guest-1': { displayName: 'Gebunden', joinedAt: 1, isAlias: true },
        'guest-2': { displayName: 'Frei', joinedAt: 2, isAlias: true },
      },
      uidMembers: { 'other-uid': 'guest-1', 'firebase-uid-x': MEMBER_ID },
      joinOptions: {
        joinClosed: true,
        guests: { 'guest-2': 'Frei' },
      },
    });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-x"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(await screen.findByRole('button', { name: 'Als „Frei“ beitreten' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Gebunden/ })).not.toBeInTheDocument();
  });

  it('shows a taken message when the claim loses the race (#59)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    const { members, repos } = stubRepos({
      joinOptions: {
        joinClosed: true,
        guests: { 'guest-1': 'Familie Müller' },
      },
    });
    members.claimGuest.mockRejectedValue(new Error('denied'));
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-race"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.change(await screen.findByLabelText('Dein Anzeigename'), {
      target: { value: 'Paul' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Als „Familie Müller“ beitreten' }));
    expect(
      await screen.findByText(/Der Beitritt ist fehlgeschlagen/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Der Gruppe beitreten' }),
    ).toBeInTheDocument();
  });

  it('never shows the picker to a pre-assigned member (#59)', async () => {
    localStorage.setItem('travelhub:memberId', 'temporary-device-member');
    localStorage.setItem('travelhub:displayName', 'Ronny');
    const { members, repos } = stubRepos({
      extraMembers: {
        'guest-1': { displayName: 'Familie Müller', joinedAt: 999, isAlias: true },
      },
    });
    members.findMemberId.mockResolvedValue('guest-1');
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-preassigned"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(members.upsertMember).toHaveBeenCalledWith('guest-1', 'Ronny'),
    );
    expect(
      screen.queryByRole('heading', { name: 'Bist du bereits als Gast angelegt?' }),
    ).not.toBeInTheDocument();
    expect(members.claimAlias).not.toHaveBeenCalled();
  });

  it('returns to pre-join without creating a member after an admin released the claimed guest', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem(`travelhub:claimedGuest:${GROUP_ID}`, MEMBER_ID);
    const { members, repos } = stubRepos();
    render(
      <GroupScreen
        groupId={GROUP_ID}
        authUid="firebase-uid-heal"
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Der Gruppe beitreten' })).toBeInTheDocument();
    expect(members.registerIdentity).not.toHaveBeenCalled();
    expect(members.joinAsNew).not.toHaveBeenCalled();
    expect(members.upsertMember).not.toHaveBeenCalled();
    expect(localStorage.getItem(`travelhub:claimedGuest:${GROUP_ID}`)).toBeNull();
  });

  it('renders the invite QR code below the copyable link (#59)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({ withOwnMember: true });
    const { container } = render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Einstellungen' }),
    );
    fireEvent.click(screen.getByText('🔗 Einladungslink'));
    const linkInput = screen.getByLabelText('Link zu dieser Gruppe') as HTMLInputElement;
    expect(linkInput.value).toContain(`#/g/${GROUP_ID}`);
    expect(container.querySelector('.invite-qr svg')).not.toBeNull();
    expect(
      screen.getByText('QR-Code – scannen, um der Gruppe beizutreten'),
    ).toBeInTheDocument();
  });

  it('lets an admin release a claimed guest only after confirmation (#59)', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { members, repos } = stubRepos({
      withOwnMember: true,
      asAdmin: true,
      extraMembers: {
        'member-2': { displayName: 'Ron', joinedAt: 456, wasAlias: true },
      },
    });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Einstellungen' }),
    );
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Verknüpfung trennen & Gast freigeben' }),
    );
    expect(
      screen.getByText(/Gast-Verknüpfung wirklich trennen\?/),
    ).toBeInTheDocument();
    expect(members.releaseAlias).not.toHaveBeenCalled();

    const buttons = screen.getAllByRole('button', {
      name: 'Verknüpfung trennen & Gast freigeben',
    });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(members.releaseAlias).toHaveBeenCalledWith('member-2'),
    );
  });

  it('lets an admin rename an unclaimed guest alias', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { members, repos } = stubRepos({
      withOwnMember: true,
      asAdmin: true,
      extraMembers: {
        'guest-1': { displayName: 'Familie Müller', joinedAt: 789, isAlias: true },
      },
    });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    fireEvent.click(
      screen.getByText('Familie Müller', { selector: 'span' }).closest('summary') as HTMLElement,
    );

    const input = screen.getByLabelText('Gastname ändern');
    fireEvent.change(input, { target: { value: 'Familie Schmidt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(members.renameGuestAlias).toHaveBeenCalledWith(
        'guest-1',
        'Familie Schmidt',
      ),
    );
  });

  it('does not offer a rename for a claimed guest', async () => {
    localStorage.setItem('travelhub:memberId', MEMBER_ID);
    localStorage.setItem('travelhub:displayName', 'Martina');
    const { repos } = stubRepos({
      withOwnMember: true,
      asAdmin: true,
      extraMembers: {
        'guest-1': { displayName: 'Familie Müller', joinedAt: 789, wasAlias: true },
      },
    });
    render(
      <GroupScreen
        groupId={GROUP_ID}
        repositories={repos}
        subscribeToConnected={subscribeConnected}
        onNavigateHome={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Einstellungen' }));
    fireEvent.click(screen.getByText('👥 Mitglieder'));
    fireEvent.click(
      screen.getByText('Familie Müller', { selector: 'span' }).closest('summary') as HTMLElement,
    );
    expect(screen.queryByLabelText('Gastname ändern')).not.toBeInTheDocument();
  });
});

describe('downloadTextFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('throws when Blob URL creation is unavailable (caller shows error)', () => {
    // jsdom has no URL.createObjectURL by default.
    expect(() => downloadTextFile('x.json', '{}')).toThrow();
  });
});
