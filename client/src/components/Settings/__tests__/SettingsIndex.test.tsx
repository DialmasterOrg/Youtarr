import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../../../test-utils';
import { SETTINGS_GROUPS, SETTINGS_PAGES, SettingsIndex } from '../SettingsIndex';
import { useContainerWidth } from '../../../hooks/useContainerWidth';

jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('../../../hooks/useContainerWidth', () => ({ useContainerWidth: jest.fn() }));
const axios = require('axios');

const TV_FOLDER = {
  name: 'TV', layout: 'tv', isDefault: true, hasFiles: false, channels: 0,
  plexMapping: { choice: 'none', libraryId: null }, deleteBlockers: [], deletable: false,
};

function mockLibraryAnswers(checkFolders: unknown[], folders: unknown[] = [TV_FOLDER]) {
  axios.get.mockImplementation((url: string) => {
    if (url === '/api/library-folders') return Promise.resolve({ data: { folders } });
    if (url === '/api/library-folders/check') {
      return Promise.resolve({ data: {
        servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null }],
        folders: checkFolders,
      } });
    }
    return Promise.resolve({ data: {} });
  });
}

const HEADINGS = ['Downloads & library', 'Media servers', 'Automation & storage', 'Integrations', 'System'];

function headingOrder(): string[] {
  return screen
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent ?? '')
    .filter((text) => HEADINGS.includes(text));
}

function groupLinks(name: string): Array<string | null> {
  const group = screen.getByRole('region', { name });
  return within(group).getAllByRole('link').map((link) => link.getAttribute('href'));
}

describe('SettingsIndex', () => {
  beforeEach(() => {
    (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), 900]);
  });

  test('groups pages, keeping their order inside each group', () => {
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    expect(groupLinks('Downloads & library')).toEqual([
      '/settings/core', '/settings/library', '/settings/downloading', '/settings/cookies', '/settings/sponsorblock', '/settings/youtube-api',
    ]);
  });

  test('lists Library folders right after Core, with its description', () => {
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    const group = within(screen.getByRole('region', { name: 'Downloads & library' }));
    const titles = group.getAllByRole('link').map((link) => link.textContent ?? '');
    const core = titles.findIndex((text) => text.startsWith('Core'));
    expect(titles[core + 1]).toContain('Library folders');
    expect(group.getByRole('link', { name: /Library folders/ })).toHaveTextContent(
      'Your folders, their type (Videos or TV shows), and the media server library for each.'
    );
  });

  test('lists the tools that connect to Youtarr under Integrations', () => {
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    expect(groupLinks('Integrations')).toEqual([
      '/settings/api-keys', '/settings/notifications', '/settings/rss-feeds', '/settings/sonarr-radarr',
    ]);
  });

  test('every page belongs to a group', () => {
    const groups = SETTINGS_GROUPS.map((group) => group.key);
    expect(SETTINGS_PAGES.every((page) => groups.includes(page.group))).toBe(true);
  });

  test('keeps each group\'s pages together, in group order, for the nav menus', () => {
    const pageGroups = SETTINGS_PAGES.map((page) => page.group);
    expect(pageGroups.filter((group, index) => group !== pageGroups[index - 1])).toEqual(
      SETTINGS_GROUPS.map((group) => group.key)
    );
  });

  test('links every page exactly once', () => {
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect([...hrefs].sort()).toEqual(SETTINGS_PAGES.map((page) => `/settings/${page.key}`).sort());
  });

  test('shows each page title with its description', () => {
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    const link = screen.getByRole('link', { name: /Storage Limits/ });
    expect(link).toHaveTextContent('Pause downloads when storage is full or over a size limit.');
  });

  test('puts the groups in two columns at 720px and wider', () => {
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    expect(headingOrder()).toEqual(['Downloads & library', 'Automation & storage', 'Media servers', 'Integrations', 'System']);
  });

  test('stacks the groups in one column below 720px', () => {
    (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), 600]);
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    expect(headingOrder()).toEqual(['Downloads & library', 'Media servers', 'Automation & storage', 'Integrations', 'System']);
  });

  test('with no TV shows folder it makes no request and shows no attention text', () => {
    renderWithProviders(<SettingsIndex token="token" hasTvFolders={false} />);
    expect(axios.get).not.toHaveBeenCalled();
    expect(screen.queryByText(/need(s)? attention/)).not.toBeInTheDocument();
  });

  test('with a TV shows folder it shows the attention count on the Library folders row', async () => {
    mockLibraryAnswers([{
      name: 'TV', layout: 'tv', hasFiles: false, channels: 0,
      servers: [{ serverType: 'plex', status: 'noLibrary', libraries: [], issues: [{ code: 'noLibrary' }] }],
    }]);
    renderWithProviders(<SettingsIndex token="token" hasTvFolders />);
    const link = screen.getByRole('link', { name: /Library folders/ });
    expect(await within(link).findByText('1 needs attention')).toBeInTheDocument();
  });

  test('counts unused TV shows folders without a library, in the plural', async () => {
    const unused = (name: string) => ({ ...TV_FOLDER, name, isDefault: false });
    const missing = (name: string) => ({
      name, layout: 'tv', hasFiles: false, channels: 0,
      servers: [{ serverType: 'plex', status: 'missing', libraries: [], issues: [{ code: 'noLibrary' }] }],
    });
    mockLibraryAnswers([missing('Science'), missing('Cooking')], [unused('Science'), unused('Cooking')]);
    renderWithProviders(<SettingsIndex token="token" hasTvFolders />);
    const link = screen.getByRole('link', { name: /Library folders/ });
    expect(await within(link).findByText('2 need attention')).toBeInTheDocument();
  });

  test('with a TV shows folder and nothing to fix it shows no attention text', async () => {
    mockLibraryAnswers([{
      name: 'TV', layout: 'tv', hasFiles: false, channels: 0,
      servers: [{ serverType: 'plex', status: 'ok', libraries: [], issues: [] }],
    }]);
    renderWithProviders(<SettingsIndex token="token" hasTvFolders />);
    await waitFor(() => expect(axios.get).toHaveBeenCalledWith('/api/library-folders/check', expect.anything()));
    expect(screen.queryByText(/need(s)? attention/)).not.toBeInTheDocument();
  });

  describe.each([
    ['wide', 900],
    ['stacked', 600],
  ])('on the %s layout', (_name, finalWidth) => {
    // The width is unknown on the first render, then settles: the groups remount.
    function renderSettling(hasTvFolders: boolean) {
      (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), null]);
      const view = renderWithProviders(<SettingsIndex token="token" hasTvFolders={hasTvFolders} />);
      (useContainerWidth as jest.Mock).mockReturnValue([jest.fn(), finalWidth]);
      view.rerender(<SettingsIndex token="token" hasTvFolders={hasTvFolders} />);
    }

    test('asks for the folders and the check once and shows the count once', async () => {
      mockLibraryAnswers([{
        name: 'TV', layout: 'tv', hasFiles: false, channels: 0,
        servers: [{ serverType: 'plex', status: 'noLibrary', libraries: [], issues: [{ code: 'noLibrary' }] }],
      }]);
      renderSettling(true);
      expect(await screen.findAllByText('1 needs attention')).toHaveLength(1);
      const urls = axios.get.mock.calls.map(([url]: [string]) => url);
      expect(urls.filter((url: string) => url === '/api/library-folders')).toHaveLength(1);
      expect(urls.filter((url: string) => url === '/api/library-folders/check')).toHaveLength(1);
    });

    test('with no TV shows folder makes no request', () => {
      renderSettling(false);
      expect(axios.get).not.toHaveBeenCalled();
    });
  });
});
