import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MainFolderReviewSteps } from '../MainFolderReviewSteps';
import type { LibraryCheckResponse } from '../../../../types/libraryCheck';
import type { MainFolderPlan } from '../../../../types/reorganize';

const mockUseConfig = jest.fn();
jest.mock('../../../../hooks/useConfig', () => ({
  useConfig: (token: string | null) => mockUseConfig(token),
}));

const PLAN: MainFolderPlan = {
  target: 'Videos', targetExists: false, tvFolder: 'TV Shows', settings: { channels: 0, playlists: 0, isDefault: false },
  directories: [], rootFiles: 0, joins: [], stays: [], staysMore: 0, totals: { directories: 0, videos: 0 },
};
const PER_FOLDER: LibraryCheckResponse = {
  servers: [{ serverType: 'emby', name: 'Emby', reachable: true, error: null, downloadsPath: '/em' }],
  folders: [{
    name: 'Videos', layout: 'videos', hasFiles: true, channels: 1,
    servers: [{ serverType: 'emby', status: 'ok', issues: [], libraries: [{ id: '4', name: 'Clips', type: 'videos', location: '/em/__Videos', relation: 'exact' }] }],
  }, {
    name: '', layout: 'videos', hasFiles: true, channels: 0, servers: [{ serverType: 'emby', status: 'missing', issues: [], libraries: [] }],
  }],
};

describe('MainFolderReviewSteps', () => {
  beforeEach(() => {
    mockUseConfig.mockReturnValue({ config: { youtubeOutputDirectory: '/data/youtube' } });
  });

  test('a library per folder: nothing to change in step 1, the new TV library in step 2', () => {
    render(<MainFolderReviewSteps token="token" plan={PLAN} videosFolders={['Videos']} check={PER_FOLDER} noServerToAsk={false} />);

    expect(screen.getByText('Nothing to change: no library on Emby shows your whole downloads folder.')).toBeInTheDocument();
    expect(screen.getByText('Add a TV shows library for the new TV shows folder only:')).toBeInTheDocument();
    expect(screen.getByText('/em/__TV Shows')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Full Emby guide' })).toBeInTheDocument();
  });

  test("with no server to ask: a tab per server, the generic edit on Youtarr's own paths in step 1", () => {
    render(<MainFolderReviewSteps token="token" plan={PLAN} videosFolders={['Videos']} check={null} noServerToAsk />);

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Plex', 'Jellyfin', 'Emby']);
    expect(screen.getByText(/^If a library on your media server shows your whole downloads folder/)).toHaveTextContent(
      'If a library on your media server shows your whole downloads folder, edit it: add the folder /data/youtube/__Videos, then remove /data/youtube.',
    );
    expect(screen.getByText('This is the path Youtarr was set up with. The path on your media server may be different.')).toBeInTheDocument();
    expect(screen.getByText('Add a TV Shows library for the new TV shows folder only:')).toBeInTheDocument();
  });
});
