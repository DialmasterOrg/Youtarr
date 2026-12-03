import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import TvLibraryNote from '../TvLibraryNote';

const FOLDER_PATH = '/usr/src/app/data/__TV Shows';
const PATH_NOTE = 'This is the path inside Youtarr. The path on your media server may be different.';

describe('TvLibraryNote', () => {
  test('names the step the user must do on their media server', () => {
    render(<TvLibraryNote folderPath={null} />);

    expect(screen.getByText('Your step: add a TV library on your media server')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Youtarr does not create media server libraries. Until a TV library points at this folder, episodes download but do not appear as a show.'
      )
    ).toBeInTheDocument();
  });

  test('gives the Plex and the Jellyfin or Emby library settings', () => {
    render(<TvLibraryNote folderPath={null} />);

    expect(
      screen.getByText(
        'In Plex: add a TV Shows library for this folder. Scanner: Plex TV Series. Agent: Plex NFO Series or Plex Personal Media.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'In Jellyfin or Emby: add a Shows library (Emby: TV Shows) for this folder, with NFO saving off and all metadata downloaders and image fetchers off. On Emby, keep the NFO metadata reader on.'
      )
    ).toBeInTheDocument();
  });

  test('shows the folder path with a copy button', () => {
    render(<TvLibraryNote folderPath={FOLDER_PATH} />);

    expect(screen.getByText(FOLDER_PATH)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy folder path' })).toBeInTheDocument();
    expect(screen.getByText(PATH_NOTE)).toBeInTheDocument();
  });

  test('leaves out the path, its copy button and the path note without a folder path', () => {
    render(<TvLibraryNote folderPath={null} />);

    expect(screen.queryByRole('button', { name: 'Copy folder path' })).not.toBeInTheDocument();
    expect(screen.queryByText(PATH_NOTE)).not.toBeInTheDocument();
  });

  test('copies the folder path', async () => {
    const user = userEvent.setup();
    render(<TvLibraryNote folderPath={FOLDER_PATH} />);

    await user.click(screen.getByRole('button', { name: 'Copy folder path' }));

    await expect(navigator.clipboard.readText()).resolves.toBe(FOLDER_PATH);
    expect(screen.getByText('Copied')).toBeInTheDocument();
  });

  test('asks the user to copy by hand when the browser blocks copying', async () => {
    const user = userEvent.setup();
    jest.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('blocked'));
    render(<TvLibraryNote folderPath={FOLDER_PATH} />);

    await user.click(screen.getByRole('button', { name: 'Copy folder path' }));

    expect(
      await screen.findByText('Your browser blocked copying. Select the text and copy it yourself.')
    ).toBeInTheDocument();
  });
});
