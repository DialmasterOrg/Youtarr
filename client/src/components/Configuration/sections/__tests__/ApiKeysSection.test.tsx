import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ApiKeysSection from '../ApiKeysSection';
import { renderWithProviders } from '../../../../test-utils';
import { useApiKeys } from '../ApiKeysSection/useApiKeys';
import type { ChannelListResponse } from '../../../Subscriptions/hooks/useChannelList';

jest.mock('../ApiKeysSection/useApiKeys', () => {
  const actual = jest.requireActual('../ApiKeysSection/useApiKeys');
  return { ...actual, useApiKeys: jest.fn() };
});

const mockedUseApiKeys = useApiKeys as jest.MockedFunction<typeof useApiKeys>;

const mockFetch = jest.fn();
global.fetch = mockFetch;

const props = (): React.ComponentProps<typeof ApiKeysSection> => ({
  token: 'test-token-123',
  apiKeyRateLimit: 10,
  externalApiEnabled: true,
  onRateLimitChange: jest.fn(),
  showRequestsNavLink: true,
  onShowRequestsNavLinkChange: jest.fn(),
});

const externalKey = {
  id: 7,
  name: 'External Client',
  key_prefix: 'client1234',
  created_at: '2026-07-27T18:30:00.000Z',
  last_used_at: '2026-07-27T19:00:00.000Z',
  is_active: true,
  usage_count: 12,
  channel_grant_count: 1,
  role: 'delete',
  allow_video_requests: true,
  allow_channel_requests: true,
  allow_delete_video_requests: true,
  auto_approve_video_requests: false,
  auto_approve_channel_requests: true,
  auto_approve_delete_requests: false,
  max_rating_level: 3,
  allow_unrated: false,
  allowed_media_types: ['video', 'short'],
  revoked_at: null as string | null,
};

const legacyKey = {
  ...externalKey,
  id: 2,
  name: 'My Bookmarklet',
  key_prefix: 'abc12345',
  role: 'legacy_download',
  allow_video_requests: false,
  allow_channel_requests: false,
  allow_delete_video_requests: false,
  auto_approve_channel_requests: false,
  usage_count: 42,
};

const createdKey = {
  success: true,
  message: 'API key created. Save this key - it will not be shown again!',
  id: 8,
  name: 'New Key',
  key: 'abc12345def67890abc12345def67890abc12345def67890abc12345def67890',
  prefix: 'abc12345',
};

const channelListResponse: ChannelListResponse = {
  channels: [{
    database_id: 12,
    url: 'https://www.youtube.com/channel/UC1234567890123456789012',
    channel_id: 'UC1234567890123456789012',
    uploader: 'Safe Channel',
    title: 'Safe Channel',
    terminated_at: null,
  }],
  total: 1,
  totalPages: 1,
};

const jsonResponse = (body: unknown, ok = true) => ({
  ok,
  json: jest.fn().mockResolvedValue(body),
});

const installDefaultFetch = (
  keys: Array<Record<string, unknown>> = [externalKey, legacyKey]
) => {
  mockFetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/keys' && (!init?.method || init.method === 'GET')) {
      return jsonResponse({ keys });
    }
    if (url === '/getchannels?page=1&pageSize=100&sortOrder=asc') {
      return jsonResponse(channelListResponse);
    }
    if (url === '/api/keys/7/channels') {
      return jsonResponse({ keyId: 7, channelIds: [] });
    }
    if (url === '/api/keys/7/external-access') {
      return jsonResponse({ success: true, key: externalKey, channelIds: [12] });
    }
    if (url === '/api/keys/7/regenerate' && init?.method === 'POST') {
      return jsonResponse({
        ...createdKey,
        message: 'API key regenerated. Save this key - it will not be shown again!',
        id: 7,
        name: 'External Client',
      });
    }
    if (url === '/api/keys' && init?.method === 'POST') {
      return jsonResponse(createdKey);
    }
    if (url.startsWith('/api/keys/') && init?.method === 'DELETE') {
      return jsonResponse({ success: true });
    }
    return jsonResponse({});
  });
};

const installApiKeyHook = () => {
  const request = async (url: string, init?: RequestInit) => {
    const response = await mockFetch(url, init);
    return response.json();
  };
  mockedUseApiKeys.mockReturnValue({
    fetchApiKeys: async () => (await request('/api/keys')).keys || [],
    fetchAvailableChannels: async () => (await request('/getchannels?page=1&pageSize=100&sortOrder=asc')).channels || [],
    fetchChannelGrants: async (keyId) => (await request(`/api/keys/${keyId}/channels`)).channelIds || [],
    createApiKey: async (name, policy, channelIds, role) => request('/api/keys', {
      method: 'POST',
      body: JSON.stringify({
        name,
        ...(role ? { role } : {}),
        ...(policy ? { policy, channelIds: channelIds || [] } : {}),
      }),
    }),
    updateExternalAccess: async (keyId, body) => request(`/api/keys/${keyId}/external-access`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
    revokeApiKey: async (keyId) => request(`/api/keys/${keyId}`, { method: 'DELETE' }),
    regenerateApiKey: async (keyId) => request(`/api/keys/${keyId}/regenerate`, { method: 'POST' }),
  });
};

describe('ApiKeysSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    installDefaultFetch();
    installApiKeyHook();
  });

  test('toggles the Requests navigation link setting', async () => {
    const user = userEvent.setup();
    const onShowRequestsNavLinkChange = jest.fn();
    renderWithProviders(
      <ApiKeysSection
        {...props()}
        onShowRequestsNavLinkChange={onShowRequestsNavLinkChange}
      />
    );

    const toggle = await screen.findByTestId('requests-nav-link-switch');
    expect(toggle).toBeChecked();

    await user.click(toggle);

    expect(onShowRequestsNavLinkChange).toHaveBeenCalledWith(false);
  });

  test('puts the bookmarklet steps before the external access section', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    const externalHeading = await screen.findByText('External access keys');
    const bookmarkletHeading = screen.getByText('Get the "Send to Youtarr" button');
    expect(bookmarkletHeading.compareDocumentPosition(externalHeading) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('names the section after the bookmarklet', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByRole('heading', { name: /API Keys & Bookmarklet/i })).toBeInTheDocument();
  });

  test('first setup step includes the Create click that opens the button window', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByText(/give it a name like "Laptop browser", and click/i)).toBeInTheDocument();
  });

  test('explains how to show Youtarr on a dashboard', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByText('Show Youtarr on a dashboard')).toBeInTheDocument();
  });

  test('links the dashboard steps to the setup guide', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByRole('link', { name: 'Dashboard setup guide' })).toHaveAttribute(
      'href',
      'https://dialmasterorg.github.io/Youtarr/docs/api-integration/#dashboards'
    );
  });

  test('warns that the Send to Youtarr button is only shown once', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByText(/The button is only shown once/i)).toBeInTheDocument();
  });

  test('hides the external access section when the external API is disabled and no external key is active', async () => {
    installDefaultFetch([legacyKey, { ...externalKey, is_active: false, revoked_at: '2026-07-28T12:00:00.000Z' }]);
    installApiKeyHook();
    renderWithProviders(<ApiKeysSection {...props()} externalApiEnabled={false} />);

    await screen.findByLabelText('Bookmarklet API key rows');
    expect(screen.queryByText('External access keys')).not.toBeInTheDocument();
  });

  test('keeps active external keys revocable while the external API is disabled', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} externalApiEnabled={false} />);

    const cards = await screen.findByLabelText('External API key cards');
    expect(within(cards).getByText('External Client')).toBeInTheDocument();
    expect(screen.getByText(/External API is turned off, so these keys cannot be used/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create external key' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit External Client external access' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Regenerate External Client' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Revoke External Client' }));
    await user.click(screen.getByRole('button', { name: /^Revoke$/ }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith(
      '/api/keys/7',
      expect.objectContaining({ method: 'DELETE' })
    ));
  });

  test('hides the Requests navigation toggle when the external API is disabled', async () => {
    renderWithProviders(<ApiKeysSection {...props()} externalApiEnabled={false} />);

    await screen.findByLabelText('Bookmarklet API key rows');
    expect(screen.queryByTestId('requests-nav-link-switch')).not.toBeInTheDocument();
  });

  test('lists bookmarklet keys even when the external API is disabled', async () => {
    renderWithProviders(<ApiKeysSection {...props()} externalApiEnabled={false} />);

    const rows = await screen.findByLabelText('Bookmarklet API key rows');
    expect(within(rows).getByText('My Bookmarklet')).toBeInTheDocument();
  });

  test('uses compact cards with rating and permission chips but no key prefix', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    const cards = await screen.findByLabelText('External API key cards');
    expect(within(cards).getByText('External Client')).toBeInTheDocument();
    expect(within(cards).getByLabelText('Movie rating ceiling PG-13')).toBeInTheDocument();
    expect(within(cards).getByLabelText('TV rating ceiling TV-14')).toBeInTheDocument();
    expect(within(cards).getByText('Videos')).toBeInTheDocument();
    expect(within(cards).getByText('Channels · Auto')).toBeInTheDocument();
    expect(within(cards).getByText('Delete video')).toBeInTheDocument();
    expect(within(cards).getByText('1 approved channel')).toBeInTheDocument();
    expect(within(cards).getByText(/Last used/i)).toBeInTheDocument();
    expect(within(cards).queryByText('12 uses')).not.toBeInTheDocument();
    expect(screen.queryByText('client1234...')).not.toBeInTheDocument();
  });

  test('warns prominently when an external key has no effective channel grants', async () => {
    installDefaultFetch([{ ...externalKey, channel_grant_count: 0 }]);
    installApiKeyHook();
    renderWithProviders(<ApiKeysSection {...props()} />);

    const cards = await screen.findByLabelText('External API key cards');
    expect(within(cards).getByText('0 approved channels')).toBeInTheDocument();
    expect(within(cards).getByText(/No approved channels\. This key cannot view or request catalog content/i))
      .toBeInTheDocument();
  });

  test('uses a neutral state when an older management response omits the grant count', async () => {
    const { channel_grant_count: _omitted, ...olderExternalKey } = externalKey;
    installDefaultFetch([olderExternalKey]);
    installApiKeyHook();
    renderWithProviders(<ApiKeysSection {...props()} />);

    const cards = await screen.findByLabelText('External API key cards');
    expect(within(cards).getByText('Approved channel count unavailable')).toBeInTheDocument();
    expect(within(cards).queryByText(/No approved channels\./i)).not.toBeInTheDocument();
  });

  test('filters active external keys by default, sorts them alphabetically, and supports search and all-keys mode', async () => {
    const alphaKey = {
      ...externalKey,
      id: 9,
      name: 'Alpha Client',
    };
    const revokedKey = {
      ...externalKey,
      id: 10,
      name: 'Revoked Client',
      is_active: false,
      revoked_at: '2026-07-28T12:00:00.000Z',
    };
    const inactiveKey = {
      ...externalKey,
      id: 11,
      name: 'Inactive Client',
      is_active: false,
    };
    installDefaultFetch([externalKey, alphaKey, revokedKey, inactiveKey]);
    installApiKeyHook();
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    const cards = await screen.findByLabelText('External API key cards');
    expect(within(cards).getByText('Alpha Client')).toBeInTheDocument();
    expect(within(cards).getByText('External Client')).toBeInTheDocument();
    expect(within(cards).queryByText('Revoked Client')).not.toBeInTheDocument();
    expect(within(cards).queryByText('Inactive Client')).not.toBeInTheDocument();
    const alphaName = within(cards).getByText('Alpha Client');
    const externalName = within(cards).getByText('External Client');
    expect(alphaName.compareDocumentPosition(externalName) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Active only' }));
    expect(within(cards).getByText('Revoked Client')).toBeInTheDocument();
    expect(within(cards).getByText('Inactive Client')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Search external access keys'), 'revoked');
    expect(within(cards).getByText('Revoked Client')).toBeInTheDocument();
    expect(within(cards).queryByText('Alpha Client')).not.toBeInTheDocument();
  });

  test('lists bookmarklet keys with their key prefix', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    const rows = await screen.findByLabelText('Bookmarklet API key rows');
    expect(within(rows).getByText('abc12345...')).toBeInTheDocument();
  });

  test('hides revoked keys from the bookmarklet list', async () => {
    installDefaultFetch([
      legacyKey,
      { ...legacyKey, id: 3, name: 'Old Bookmarklet', is_active: false, revoked_at: '2026-07-28T12:00:00.000Z' },
    ]);
    installApiKeyHook();
    renderWithProviders(<ApiKeysSection {...props()} />);

    const rows = await screen.findByLabelText('Bookmarklet API key rows');
    expect(within(rows).getByText('My Bookmarklet')).toBeInTheDocument();
    expect(within(rows).queryByText('Old Bookmarklet')).not.toBeInTheDocument();
  });

  test('lists read-only status keys with download keys and labels each type', async () => {
    installDefaultFetch([
      legacyKey,
      { ...legacyKey, id: 4, name: 'Dashboard key', key_prefix: 'stat1234', role: 'status_read' },
    ]);
    installApiKeyHook();
    renderWithProviders(<ApiKeysSection {...props()} />);

    const rows = await screen.findByLabelText('Bookmarklet API key rows');
    expect(within(rows).getByText('Dashboard key')).toBeInTheDocument();
    expect(within(rows).getByText('Read-only status')).toBeInTheDocument();
    expect(within(rows).getByText('Download')).toBeInTheDocument();
    expect(screen.queryByLabelText('External API key cards')).not.toBeInTheDocument();
  });

  test('keeps external keys out of the bookmarklet list', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    const rows = await screen.findByLabelText('Bookmarklet API key rows');
    expect(within(rows).queryByText('External Client')).not.toBeInTheDocument();
  });

  test('shows the rate limit below the bookmarklet keys', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByLabelText('Rate Limit (requests/min)')).toHaveValue(10);
  });

  test('shows separate empty states for external and bookmarklet keys', async () => {
    installDefaultFetch([]);
    installApiKeyHook();
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByText('No external access keys yet.')).toBeInTheDocument();
    expect(screen.getByText('No API keys yet. Create one to get your Send to Youtarr button.')).toBeInTheDocument();
  });

  test('shows auto-approve only after its permission is enabled', async () => {
    const viewOnly = {
      ...externalKey,
      role: 'view',
      allow_video_requests: false,
      allow_channel_requests: false,
      allow_delete_video_requests: false,
      auto_approve_video_requests: false,
      auto_approve_channel_requests: false,
      auto_approve_delete_requests: false,
    };
    installDefaultFetch([viewOnly]);
    installApiKeyHook();
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', {
      name: 'Edit External Client external access',
    }));
    expect(screen.queryByLabelText('Auto-approve request videos')).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('Request videos'));
    expect(screen.getByLabelText('Auto-approve request videos')).toBeInTheDocument();
    expect(screen.getByLabelText('Request videos')).toHaveAttribute('data-state', 'checked');
  });

  test('saves independent permissions and channel grants atomically', async () => {
    const viewOnly = {
      ...externalKey,
      role: 'view',
      allow_video_requests: false,
      allow_channel_requests: false,
      allow_delete_video_requests: false,
      auto_approve_video_requests: false,
      auto_approve_channel_requests: false,
      auto_approve_delete_requests: false,
    };
    installDefaultFetch([viewOnly]);
    installApiKeyHook();
    const confirm = jest.spyOn(window, 'confirm');
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', {
      name: 'Edit External Client external access',
    }));
    await user.click(screen.getByLabelText('Request videos'));
    await user.click(screen.getByLabelText('Safe Channel'));
    await user.click(screen.getByRole('button', { name: 'Save External Access' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(mockFetch.mock.calls.some(([url, init]) =>
      url === '/api/keys/7/external-access' && init?.method === 'PUT'
    )).toBe(true));
    const call = mockFetch.mock.calls.find(([url, init]) =>
        url === '/api/keys/7/external-access' && init?.method === 'PUT'
    );
    const requestBody = JSON.parse(call?.[1]?.body as string);
    expect(requestBody).toEqual({
      policy: expect.objectContaining({
        role: 'request',
        allowVideoRequests: true,
        allowChannelRequests: false,
        allowDeleteVideoRequests: false,
        autoApproveVideoRequests: false,
      }),
      channelIds: [12],
    });
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  test('selects and clears all approved channels when creating a key', async () => {
    installDefaultFetch([]);
    installApiKeyHook();
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Create external key' }));
    expect(screen.getByText(/Saving with zero approved channels is allowed, but the key will fail closed/i))
      .toBeInTheDocument();
    const selectAll = await screen.findByLabelText('Select all channels');
    await user.click(selectAll);
    expect(screen.getByLabelText('Safe Channel')).toBeChecked();
    expect(screen.getByText('Approved channels (1)')).toBeInTheDocument();
    await user.click(selectAll);
    expect(screen.getByLabelText('Safe Channel')).not.toBeChecked();
  });

  test('selects all approved channels when editing a key', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', {
      name: 'Edit External Client external access',
    }));
    expect(await screen.findByText(/Saving with zero approved channels is allowed, but this key will fail closed/i))
      .toBeInTheDocument();
    await user.click(await screen.findByLabelText('Select all channels'));
    expect(screen.getByLabelText('Safe Channel')).toBeChecked();
  });

  test('turning off a permission also turns off its auto-approval', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', {
      name: 'Edit External Client external access',
    }));
    expect(screen.getByLabelText('Auto-approve request channels'))
      .toHaveAttribute('data-state', 'checked');
    await user.click(screen.getByLabelText('Request channels'));
    expect(screen.queryByLabelText('Auto-approve request channels')).not.toBeInTheDocument();
  });

  test('creates an external key as view-only by default', async () => {
    installDefaultFetch([]);
    installApiKeyHook();
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Create external key' }));
    expect(screen.getByText('Create External Access Key')).toBeInTheDocument();
    expect(screen.getByText('View included')).toBeInTheDocument();
    expect(screen.getByLabelText('Request videos')).toHaveAttribute('data-state', 'unchecked');

    await user.type(screen.getByLabelText('Key Name'), 'New Key');
    await user.click(screen.getByRole('button', { name: /^Create$/ }));

    await waitFor(() => {
      const call = mockFetch.mock.calls.find(([url, init]) =>
        url === '/api/keys' && init?.method === 'POST'
      );
      const requestBody = JSON.parse(call?.[1]?.body as string);
      expect(requestBody.policy).toEqual(expect.objectContaining({
        role: 'view',
        allowVideoRequests: false,
        allowChannelRequests: false,
        allowDeleteVideoRequests: false,
      }));
    });
    expect(await screen.findByText(/API Key Created/)).toBeInTheDocument();
  });

  const createBookmarkletKey = async () => {
    installDefaultFetch([]);
    installApiKeyHook();
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Create Key' }));
    await user.type(screen.getByLabelText('Key Name'), 'Bookmarklet');
    await user.click(screen.getByRole('button', { name: /^Create$/ }));
    return screen.findByRole('dialog', { name: /API Key Created/i });
  };

  test('create dialog says the Send to Youtarr button comes next', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Create Key' }));

    expect(screen.getByText(/Next you'll get your key, the Send to Youtarr button/i)).toBeInTheDocument();
  });

  test('create dialog for a bookmarklet key has no external policy', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Create Key' }));

    expect(screen.queryByText('Request permissions')).not.toBeInTheDocument();
  });

  test('creates bookmarklet keys without an external policy', async () => {
    await createBookmarkletKey();

    const call = mockFetch.mock.calls.find(([url, init]) => url === '/api/keys' && init?.method === 'POST');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ name: 'Bookmarklet' });
  });

  test('creates a read-only status key when its option is checked', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Create Key' }));
    await user.type(screen.getByLabelText('Key Name'), 'Dashboard');
    await user.click(screen.getByRole('checkbox', { name: /Read-only status key/i }));
    expect(screen.getByText(/cannot start downloads\. Next you'll get your key/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Create$/ }));

    const dialog = await screen.findByRole('dialog', { name: /API Key Created/i });
    const call = mockFetch.mock.calls.find(([url, init]) => url === '/api/keys' && init?.method === 'POST');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ name: 'Dashboard', role: 'status_read' });
    expect(within(dialog).getByText(/\/api\/status\/summary/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Send to Youtarr/i)).not.toBeInTheDocument();
  });

  test('goes back to a download key when the create dialog is cancelled', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Create Key' }));
    await user.click(screen.getByRole('checkbox', { name: /Read-only status key/i }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Create Key' }));

    expect(await screen.findByRole('checkbox', { name: /Read-only status key/i })).not.toBeChecked();
  });

  test('shows the draggable Send to Youtarr button after creating a bookmarklet key', async () => {
    const dialog = await createBookmarkletKey();

    expect(within(dialog).getByText(/Send to Youtarr/i)).toHaveAttribute('href', expect.stringMatching(/^javascript:/));
  });

  test('shows the phone shortcut details after creating a bookmarklet key', async () => {
    const dialog = await createBookmarkletKey();

    expect(within(dialog).getByText(/Mobile \/ Shortcuts/)).toBeInTheDocument();
  });

  test('changes the bookmarklet rate limit', async () => {
    const onRateLimitChange = jest.fn();
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} onRateLimitChange={onRateLimitChange} />);

    const input = await screen.findByLabelText('Rate Limit (requests/min)');
    await user.tripleClick(input);
    await user.keyboard('15');
    expect(onRateLimitChange).toHaveBeenCalled();
  });

  test('revokes an active key after confirmation', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Revoke External Client' }));
    expect(screen.getByText('Revoke API Key?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Revoke$/ }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith(
      '/api/keys/7',
      expect.objectContaining({ method: 'DELETE' })
    ));
  });

  test('regenerates a key only after the safeguard dialog and shows it once', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Regenerate External Client' }));
    expect(screen.getByText('Regenerate API Key?')).toBeInTheDocument();
    expect(screen.getByText(/current key will stop working immediately/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Regenerate Key' }));

    await waitFor(() => expect(mockFetch).toHaveBeenCalledWith(
      '/api/keys/7/regenerate',
      expect.objectContaining({ method: 'POST' })
    ));
    expect(await screen.findByText(/API Key Regenerated/)).toBeInTheDocument();
    expect(screen.getByText(createdKey.key)).toBeInTheDocument();
  });

  test('closes the regenerate confirmation when regenerating fails so the error is visible', async () => {
    const user = userEvent.setup();
    const fetchDefault = mockFetch.getMockImplementation();
    mockFetch.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/keys/7/regenerate') throw new Error('Failed to regenerate API key');
      return fetchDefault?.(input, init);
    });
    renderWithProviders(<ApiKeysSection {...props()} />);

    await user.click(await screen.findByRole('button', { name: 'Regenerate External Client' }));
    await user.click(screen.getByRole('button', { name: 'Regenerate Key' }));

    expect(await screen.findByText('Failed to regenerate API key')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Regenerate API Key?')).not.toBeInTheDocument());
  });

  test('shows API loading failures and allows dismissing the alert', async () => {
    mockFetch.mockRejectedValue(new Error('Failed to fetch API keys'));
    const user = userEvent.setup();
    renderWithProviders(<ApiKeysSection {...props()} />);

    expect(await screen.findByText('Failed to fetch API keys')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Failed to fetch API keys')).not.toBeInTheDocument();
  });

  test('does not show the insecure-network warning on localhost', async () => {
    renderWithProviders(<ApiKeysSection {...props()} />);
    await screen.findByText('External access keys');
    expect(screen.queryByText(/Creating API keys over HTTP is insecure/i)).not.toBeInTheDocument();
  });
});
