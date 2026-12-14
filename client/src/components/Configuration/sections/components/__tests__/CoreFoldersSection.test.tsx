import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../../../test-utils';
import { DEFAULT_CONFIG, TRACKABLE_CONFIG_KEYS } from '../../../../../config/configSchema';
import type { ConfigState, DeploymentEnvironment } from '../../../types';
import { CoreFoldersSection } from '../CoreFoldersSection';

jest.mock('axios', () => ({ get: jest.fn() }));
const axios = require('axios');

const mockCreateSubfolder = jest.fn(() => Promise.resolve());
let mockTvSubfolders: string[] = [];
let mockLoading = false;
let mockError: Error | null = null;
jest.mock('../../../../../hooks/useSubfolders', () => ({
  useSubfolders: () => ({
    subfolders: ['__Sports', '__Music', ...mockTvSubfolders],
    tvSubfolders: mockTvSubfolders,
    loading: mockLoading,
    error: mockError,
    refetch: jest.fn(),
    createSubfolder: mockCreateSubfolder,
    deleteSubfolder: jest.fn(() => Promise.resolve()),
  }),
}));

// Stands in for the Radix select: one button that picks "NewFolder"
jest.mock('../../../../shared/SubfolderAutocomplete', () => ({
  SubfolderAutocomplete: function MockSubfolderAutocomplete(props: { onChange: (value: string | null) => void }) {
    const React = require('react');
    return React.createElement('button', { type: 'button', onClick: () => props.onChange('NewFolder') }, 'Pick NewFolder');
  },
}));

function sectionElement({ config = {}, deploymentEnvironment = {}, onConfigChange = jest.fn(), savedNewChannelTvFolder }: {
  config?: Partial<ConfigState>; deploymentEnvironment?: Partial<DeploymentEnvironment>; onConfigChange?: jest.Mock;
  savedNewChannelTvFolder?: string;
} = {}) {
  return (
    <CoreFoldersSection
      config={{ ...DEFAULT_CONFIG, youtubeOutputDirectory: '/data/youtube', ...config }}
      deploymentEnvironment={{ platform: null, isWsl: false, ...deploymentEnvironment }}
      onConfigChange={onConfigChange}
      token="token"
      savedNewChannelTvFolder={savedNewChannelTvFolder}
    />
  );
}

function renderSection(options: Parameters<typeof sectionElement>[0] = {}) {
  return renderWithProviders(sectionElement(options));
}

async function addSubfolderFromPage(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Add Subfolder' }));
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByLabelText('Subfolder Name'), 'NewFolder');
  await user.click(within(dialog).getByRole('button', { name: 'Add Subfolder' }));
}

describe('CoreFoldersSection', () => {
  beforeEach(() => {
    // resetMocks wipes the implementations before each test
    mockTvSubfolders = [];
    mockLoading = false;
    mockError = null;
    mockCreateSubfolder.mockResolvedValue(undefined);
    axios.get.mockResolvedValue({ data: { count: 0, channelNames: [] } });
  });

  test('links to the Library folders page under the default subfolder', () => {
    renderSection();
    expect(screen.getByText(/Folder types and media server libraries are on the/)).toHaveTextContent(
      'Folder types and media server libraries are on the Library folders page.'
    );
    expect(screen.getByRole('link', { name: 'Library folders' })).toHaveAttribute('href', '/settings/library');
  });

  test('shows the downloads folder as a read-only path', () => {
    renderSection({ config: { youtubeOutputDirectory: '/custom/path' } });
    const input = screen.getByLabelText('Downloads folder');
    expect(input).toHaveValue('/custom/path');
    expect(input).toBeDisabled();
  });

  test('says the downloads folder is shown from YOUTUBE_OUTPUT_DIR but set by the volume mapping', () => {
    renderSection();
    expect(screen.getByLabelText('Downloads folder')).toHaveAccessibleDescription(
      'Shown from YOUTUBE_OUTPUT_DIR. The volume mapping for the downloads folder decides which folder Youtarr '
      + 'really uses: to move the library, change both and restart.'
    );
  });

  test('says the platform sets the downloads folder on Elfhosted, whatever the case', () => {
    renderSection({ deploymentEnvironment: { platform: 'ELFHOSTED' } });
    expect(screen.getByLabelText('Downloads folder'))
      .toHaveAccessibleDescription('This path is configured by your platform deployment and cannot be changed here.');
  });

  test('offers Add Subfolder and Manage Subfolders', () => {
    renderSection();
    expect(screen.getByRole('button', { name: 'Add Subfolder' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage Subfolders' })).toBeInTheDocument();
  });

  test('changes the default subfolder only after confirming', async () => {
    const user = userEvent.setup();
    const onConfigChange = jest.fn();
    renderSection({ onConfigChange });
    await user.click(screen.getByRole('button', { name: 'Pick NewFolder' }));
    expect(await screen.findByText('Set Default Subfolder?')).toBeInTheDocument();
    expect(onConfigChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Set as Default' }));
    expect(onConfigChange).toHaveBeenCalledWith({ defaultSubfolder: 'NewFolder' });
  });

  test('cancelling leaves the default subfolder alone and closes the dialog', async () => {
    const user = userEvent.setup();
    const onConfigChange = jest.fn();
    renderSection({ onConfigChange });
    await user.click(screen.getByRole('button', { name: 'Pick NewFolder' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(onConfigChange).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Set Default Subfolder?')).not.toBeInTheDocument());
  });

  test('picking the current default asks nothing', async () => {
    const user = userEvent.setup();
    renderSection({ config: { defaultSubfolder: 'NewFolder' } });
    await user.click(screen.getByRole('button', { name: 'Pick NewFolder' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('saves a subfolder added from the page', async () => {
    const user = userEvent.setup();
    renderSection();
    await addSubfolderFromPage(user);
    await waitFor(() => expect(mockCreateSubfolder).toHaveBeenCalledWith('NewFolder'));
  });

  test('offers to make an added subfolder the default', async () => {
    const user = userEvent.setup();
    const onConfigChange = jest.fn();
    renderSection({ onConfigChange });
    await addSubfolderFromPage(user);
    expect(await screen.findByText('Set New Subfolder as Default?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set as Default' }));
    expect(onConfigChange).toHaveBeenCalledWith({ defaultSubfolder: 'NewFolder' });
  });

  describe('New channels start as', () => {
    const LABEL = 'New channels start as';

    test('is hidden while no TV shows folder exists', () => {
      renderSection();
      expect(screen.queryByText(LABEL)).not.toBeInTheDocument();
    });

    test('offers Videos and each TV shows folder, explained by its helper text', async () => {
      mockTvSubfolders = ['__Cartoons', '__TV Shows'];
      const user = userEvent.setup();
      renderSection();

      const select = screen.getByRole('button', { name: LABEL });
      expect(select).toHaveTextContent('Videos');
      expect(select).toHaveAccessibleDescription(
        'Preselected when you add a channel; you can still change it there. Channels you already have, '
        + 'playlists and imported subscriptions are not affected.'
      );
      await user.click(select);
      const options = await screen.findAllByRole('option');
      expect(options.map((option) => option.textContent)).toEqual([
        'Videos', 'TV show in __Cartoons', 'TV show in __TV Shows',
      ]);
    });

    test('shows the stored TV shows folder, ignoring case', () => {
      mockTvSubfolders = ['__TV Shows'];
      renderSection({ config: { newChannelTvFolder: 'tv shows' } });
      expect(screen.getByRole('button', { name: LABEL })).toHaveTextContent('TV show in __TV Shows');
    });

    test('shows a stored value that names no TV shows folder as Videos', () => {
      mockTvSubfolders = ['__TV Shows'];
      renderSection({ config: { newChannelTvFolder: 'Gone' } });
      expect(screen.getByRole('button', { name: LABEL })).toHaveTextContent('Videos');
    });

    test('a TV shows folder choice goes into the draft in its own spelling', async () => {
      mockTvSubfolders = ['__TV Shows'];
      const user = userEvent.setup();
      const onConfigChange = jest.fn();
      renderSection({ onConfigChange });

      await user.click(screen.getByRole('button', { name: LABEL }));
      await user.click(await screen.findByRole('option', { name: 'TV show in __TV Shows' }));
      expect(onConfigChange).toHaveBeenCalledWith({ newChannelTvFolder: 'TV Shows' });
    });

    test('choosing Videos stores ""', async () => {
      mockTvSubfolders = ['__TV Shows'];
      const user = userEvent.setup();
      const onConfigChange = jest.fn();
      renderSection({ config: { newChannelTvFolder: 'TV Shows' }, onConfigChange });

      await user.click(screen.getByRole('button', { name: LABEL }));
      await user.click(await screen.findByRole('option', { name: 'Videos' }));
      expect(onConfigChange).toHaveBeenCalledWith({ newChannelTvFolder: '' });
    });

    test('shows the stored TV shows folder, ignoring accents', () => {
      mockTvSubfolders = ['__S\u00e9ries'];
      renderSection({ config: { newChannelTvFolder: 'series' } });
      expect(screen.getByRole('button', { name: LABEL })).toHaveTextContent('TV show in __S\u00e9ries');
    });

    // The folder list loads, then the section looks at the draft.
    function renderThenLoad(options: Parameters<typeof sectionElement>[0]) {
      mockLoading = true;
      const view = renderWithProviders(sectionElement(options));
      mockLoading = false;
      view.rerender(sectionElement(options));
      return view;
    }

    test('an unsaved pick whose folder is gone goes back to the saved Videos once the list loads', () => {
      mockTvSubfolders = ['__TV Shows'];
      const onConfigChange = jest.fn();
      renderThenLoad({ config: { newChannelTvFolder: 'Gone' }, savedNewChannelTvFolder: '', onConfigChange });
      expect(onConfigChange).toHaveBeenCalledWith({ newChannelTvFolder: '' });
    });

    test('also when the last TV shows folder is gone', () => {
      const onConfigChange = jest.fn();
      renderThenLoad({ config: { newChannelTvFolder: 'Gone' }, savedNewChannelTvFolder: '', onConfigChange });
      expect(onConfigChange).toHaveBeenCalledWith({ newChannelTvFolder: '' });
    });

    test('an unsaved pick whose folder is gone goes back to the saved TV shows folder, not to Videos', () => {
      mockTvSubfolders = ['__TV Shows'];
      const onConfigChange = jest.fn();
      renderThenLoad({ config: { newChannelTvFolder: 'Gone' }, savedNewChannelTvFolder: 'TV Shows', onConfigChange });
      expect(onConfigChange).toHaveBeenCalledWith({ newChannelTvFolder: 'TV Shows' });
      expect(onConfigChange).not.toHaveBeenCalledWith({ newChannelTvFolder: '' });
    });

    test('an empty folder list (a failed layouts request) never turns a saved TV shows folder off', () => {
      const onConfigChange = jest.fn();
      renderThenLoad({ config: { newChannelTvFolder: 'Kids TV' }, savedNewChannelTvFolder: 'TV Shows', onConfigChange });
      expect(onConfigChange).not.toHaveBeenCalledWith({ newChannelTvFolder: '' });
      expect(onConfigChange).toHaveBeenCalledWith({ newChannelTvFolder: 'TV Shows' });
    });

    test('a stored value naming no TV shows folder is left alone, so opening the page changes nothing', () => {
      mockTvSubfolders = ['__TV Shows'];
      const onConfigChange = jest.fn();
      renderThenLoad({ config: { newChannelTvFolder: 'Gone' }, savedNewChannelTvFolder: 'Gone', onConfigChange });
      expect(onConfigChange).not.toHaveBeenCalled();
    });

    test('a pick of a listed folder is left alone', () => {
      mockTvSubfolders = ['__TV Shows'];
      const onConfigChange = jest.fn();
      renderThenLoad({ config: { newChannelTvFolder: 'TV Shows' }, savedNewChannelTvFolder: '', onConfigChange });
      expect(onConfigChange).not.toHaveBeenCalled();
    });

    test('nothing changes while the list loads or after a failed load', () => {
      mockTvSubfolders = ['__TV Shows'];
      const onConfigChange = jest.fn();
      const options = { config: { newChannelTvFolder: 'Gone' }, savedNewChannelTvFolder: '', onConfigChange };
      mockLoading = true;
      const view = renderWithProviders(sectionElement(options));
      expect(onConfigChange).not.toHaveBeenCalled();
      mockLoading = false;
      mockError = new Error('offline');
      view.rerender(sectionElement(options));
      expect(onConfigChange).not.toHaveBeenCalled();
    });

    test('nothing changes before the list was ever asked for', () => {
      mockTvSubfolders = ['__TV Shows'];
      const onConfigChange = jest.fn();
      renderSection({ config: { newChannelTvFolder: 'Gone' }, savedNewChannelTvFolder: '', onConfigChange });
      expect(onConfigChange).not.toHaveBeenCalled();
    });

    test('is a tracked setting, so a change marks Settings unsaved and is saved with the config', () => {
      expect(TRACKABLE_CONFIG_KEYS).toContain('newChannelTvFolder');
      expect(DEFAULT_CONFIG.newChannelTvFolder).toBe('');
    });
  });

  test('declining the default keeps the added subfolder without changing config', async () => {
    const user = userEvent.setup();
    const onConfigChange = jest.fn();
    renderSection({ onConfigChange });
    await addSubfolderFromPage(user);
    await user.click(await screen.findByRole('button', { name: "Don't Set as Default" }));
    expect(onConfigChange).not.toHaveBeenCalled();
    expect(mockCreateSubfolder).toHaveBeenCalledWith('NewFolder');
  });
});
