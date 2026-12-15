import React from 'react';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { GenericMainFolderSteps } from '../GenericMainFolderSteps';

jest.mock('../../../../hooks/useConfig', () => ({
  useConfig: () => ({ config: { youtubeOutputDirectory: '/data/youtube' } }),
}));
jest.mock('../../../../hooks/useLibraryFolders', () => ({
  useLibraryFolders: () => ({
    loading: false, error: null, folders: [
      { name: 'Kids', layout: 'videos', isDefault: false, hasFiles: true, channels: 1 },
      { name: 'TV Shows', layout: 'tv', isDefault: false, hasFiles: false, channels: 0 },
      { name: 'Videos', layout: 'videos', isDefault: true, hasFiles: true, channels: 3 },
    ],
  }),
}));

describe('GenericMainFolderSteps', () => {
  test("gives the edit with every Videos folder, the scan step and each server's TV library on Youtarr's own paths", () => {
    render(<GenericMainFolderSteps token="token" target="Videos" tvFolder="TV Shows" />);

    expect(screen.getByRole('heading', { level: 3, name: 'Your steps' })).toBeInTheDocument();
    const [first, second] = within(screen.getByRole('list', { name: 'Folders to add' })).getAllByRole('listitem');
    expect(first).toHaveTextContent('/data/youtube/__Videos');
    expect(second).toHaveTextContent('/data/youtube/__Kids');
    expect(screen.getByText('Then scan that library on your media server, so it finds the videos at their new place.')).toBeInTheDocument();
    expect(screen.getAllByText('/data/youtube/__TV Shows')).toHaveLength(4);
    expect(screen.getByText('This is the path Youtarr was set up with. The path on your media server may be different.')).toBeInTheDocument();
  });
});
