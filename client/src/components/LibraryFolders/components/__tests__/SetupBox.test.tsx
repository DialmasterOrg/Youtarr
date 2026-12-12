import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SetupBox } from '../SetupBox';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';
import { folderServerPath } from '../../../shared/LibraryCheck/libraryTypes';

const YOUR_STEP = 'Your step: Youtarr does not create media server libraries.';
const tvShows = folder('TV Shows', { layout: 'tv', channels: 1 });

describe('SetupBox', () => {
  test('lists the rows, copies a real path and re-checks', async () => {
    const value = makePageValue();
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } });
    renderInPage(<SetupBox server="plex" folder={folder('TV', { layout: 'tv', channels: 1 })} path={{ text: 'Q:\\Y\\__TV', copyable: true }} />, { value });

    expect(screen.getByText(YOUR_STEP)).toBeInTheDocument();
    expect(screen.getByText('Plex NFO Series (or Plex Personal Media)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Copy path' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Q:\\Y\\__TV');
    expect(value.notify).toHaveBeenCalledWith('Copied');
    await userEvent.click(screen.getByRole('button', { name: 'I added it, check again' }));
    expect(value.checkFromStep).toHaveBeenCalled();
    expect(value.check.refetch).not.toHaveBeenCalled();
  });

  test('ends the step with the server\'s scan menu', () => {
    renderInPage(<SetupBox server="emby" folder={tvShows} path={folderServerPath('TV Shows', null, 'Emby')} />);
    expect(screen.getByText('If videos do not show up in Emby afterwards: right-click the library card and choose Scan Library Files.')).toBeInTheDocument();
  });

  test('a grouped box ends with the scan menu too', () => {
    renderInPage(<SetupBox server="jellyfin" folder={tvShows} showCheckAgain={false} grouped path={folderServerPath('TV Shows', null, 'Jellyfin')} />);
    expect(screen.getByText('If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.')).toBeInTheDocument();
  });

  test('a failed copy is reported as an error', async () => {
    const value = makePageValue();
    Object.assign(navigator, { clipboard: undefined });
    Object.assign(document, { execCommand: jest.fn().mockReturnValue(false) });
    renderInPage(<SetupBox server="plex" folder={tvShows} path={{ text: 'Q:\\Y\\__TV', copyable: true }} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Copy path' }));
    expect(value.notify).toHaveBeenCalledWith("Couldn't copy to the clipboard", 'error');
  });

  test('describes an unknown path without a copy button', () => {
    renderInPage(<SetupBox server="emby" folder={folder('Kids', { channels: 1, hasFiles: true, fileCount: 3 })}
      path={{ text: '__Kids in your downloads folder, as Emby sees it', copyable: false }} />);
    expect(screen.getByText('__Kids in your downloads folder, as Emby sees it')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
  });

  test('a Plex TV shows library: the agent row, no scanner row, and why it matters', () => {
    renderInPage(<SetupBox server="plex" folder={tvShows} path={folderServerPath('TV Shows', 'Q:\\Youtube_test', 'Plex')} />);
    expect(screen.getByText(YOUR_STEP)).toBeInTheDocument();
    expect(screen.getByText('Agent (Advanced tab)')).toBeInTheDocument();
    expect(screen.queryByText('Scanner')).not.toBeInTheDocument();
    expect(screen.getByText('Until this library exists, episodes download but do not appear in Plex.')).toBeInTheDocument();
  });

  test('shows the server\'s own path with a copy button when the check knows it', () => {
    renderInPage(<SetupBox server="plex" folder={tvShows} path={folderServerPath('TV Shows', 'Q:\\Youtube_test', 'Plex')} />);
    expect(screen.getByText('Q:\\Youtube_test\\__TV Shows')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
  });

  test('offers no path to copy when the check does not know it', () => {
    renderInPage(<SetupBox server="plex" folder={tvShows} path={folderServerPath('TV Shows', null, 'Plex')} />);
    expect(screen.getByText('__TV Shows in your downloads folder, as Plex sees it')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
  });

  test('a Videos folder says nothing about episodes', () => {
    renderInPage(<SetupBox server="plex" folder={folder('Kids', { channels: 1, hasFiles: true, fileCount: 3 })} path={{ text: '/yt/__Kids', copyable: true }} />);
    expect(screen.queryByText(/episodes download but do not appear/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I added it, check again' })).toBeInTheDocument();
  });

  test('a Videos folder with nothing on disk yet says the first download creates it, instead of the check-again button', () => {
    renderInPage(<SetupBox server="plex" folder={folder('Scratch')} path={{ text: '/yt/__Scratch', copyable: true }} />);
    expect(screen.getByText('Youtarr creates this folder on disk with the first download into it. Add it to your library then.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I added it, check again' })).not.toBeInTheDocument();
  });

  test('the main folder always exists on disk, so it keeps the check-again button', () => {
    renderInPage(<SetupBox server="plex" folder={folder('', { isDefault: true })} path={{ text: '/yt', copyable: true }} />);
    expect(screen.queryByText(/creates this folder on disk/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I added it, check again' })).toBeInTheDocument();
  });

  test('a grouped box leaves the step and the not-on-disk line to the caller', () => {
    renderInPage(<SetupBox server="plex" folder={folder('Scratch')} showCheckAgain={false} grouped path={{ text: '/yt/__Scratch', copyable: true }} />);
    expect(screen.queryByText(YOUR_STEP)).not.toBeInTheDocument();
    expect(screen.queryByText(/creates this folder on disk/)).not.toBeInTheDocument();
    expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
  });

  test('a grouped box of a TV shows folder still says episodes do not appear without the library', () => {
    renderInPage(<SetupBox server="jellyfin" folder={tvShows} showCheckAgain={false} grouped path={folderServerPath('TV Shows', null, 'Jellyfin')} />);
    expect(screen.getByText('Until this library exists, episodes download but do not appear in Jellyfin.')).toBeInTheDocument();
  });

  test('Kodi has sources, so its box says nothing about a library', () => {
    renderInPage(<SetupBox server="kodi" folder={tvShows} showCheckAgain={false} path={folderServerPath('TV Shows', null, 'Kodi')} />);
    expect(screen.getByText('In Kodi: add a video source')).toBeInTheDocument();
    expect(screen.queryByText(/episodes download but do not appear/)).not.toBeInTheDocument();
    expect(screen.queryByText(/If videos do not show up/)).not.toBeInTheDocument();
  });

  test('without the check-again button, a box only lists the steps', () => {
    renderInPage(<SetupBox server="kodi" folder={folder('Kids', { channels: 1, hasFiles: true })} showCheckAgain={false}
      path={{ text: '__Kids in your downloads folder, as Kodi sees it', copyable: false }} />);
    expect(screen.getByText('In Kodi: add a video source')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'I added it, check again' })).not.toBeInTheDocument();
  });
});
