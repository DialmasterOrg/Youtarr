import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OverlapFixBlock } from '../OverlapFixBlock';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';

const report = { serverType: 'jellyfin' as const, status: 'missing' as const, issues: [],
  libraries: [{ id: '1', name: 'YouTube', type: 'videos' as const, location: 'Q:\\Y', relation: 'covers' as const }] };
const issue = { code: 'nestedLibrary', message: 'YouTube (at Q:\\Y) includes __TV...', libraryId: '1' };

describe('OverlapFixBlock', () => {
  const withVideosFolder = () => makePageValue({ folders: [folder(''), folder('Kids', { channels: 2 }), folder('TV', { layout: 'tv', channels: 1 })] });

  test('adds the Videos folders as the server sees them first, then removes the old folder', () => {
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={'Q:\\Y'} />,
      { value: withVideosFolder() });
    expect(screen.getByText('Your step: fix it in Jellyfin')).toBeInTheDocument();
    // The add step, its folder, the remove step, then Check again.
    const [add, path, remove] = screen.getAllByRole('listitem');
    expect(add).toHaveTextContent(/^In Jellyfin: Dashboard > Libraries, YouTube > Manage library\. Under Folders, add your Videos folders:Q:\\Y\\__Kids/);
    expect(path).toHaveTextContent('Q:\\Y\\__Kids');
    expect(remove).toHaveTextContent(/^Then remove Q:\\Y in the same place\.$/);
    expect(screen.queryByText(/Under Folders, remove/)).not.toBeInTheDocument();
    expect(screen.getByText('Q:\\Y\\__Kids')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
  });

  test('without the server\'s path, names the Videos folders as the server sees them', () => {
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />,
      { value: withVideosFolder() });
    expect(screen.getByText(/^In Jellyfin: Dashboard > Libraries, YouTube > Manage library\. Under Folders, add your Videos folders: __Kids inside your downloads folder, as Jellyfin sees it$/))
      .toBeInTheDocument();
    expect(screen.getByText('Then remove Q:\\Y in the same place.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
  });

  test('names the Plex screen when adding the Videos folders on Plex', () => {
    const plexReport = { ...report, serverType: 'plex' as const };
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'plex', name: 'Plex' }} report={plexReport} downloadsPath={null} />,
      { value: withVideosFolder() });
    expect(screen.getByText(/^In Plex: Settings > Manage > Libraries, YouTube > Edit Library > Add folders\. Add your Videos folders: __Kids/))
      .toBeInTheDocument();
    expect(screen.getByText('Then remove Q:\\Y in the same place.')).toBeInTheDocument();
  });

  test('ends with the server\'s scan menu', () => {
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />);
    expect(screen.getByText('If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.')).toBeInTheDocument();
  });

  test('a main folder holding files says the library would stop showing them, with no move', () => {
    const value = makePageValue({ folders: [folder('', { hasFiles: true, fileCount: 4 }), folder('TV', { layout: 'tv', channels: 1 })] });
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    expect(screen.getByText('4 videos still sit in the main folder; YouTube would stop showing them.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Move/ })).not.toBeInTheDocument();
  });

  test.each([
    ['videos' as const, '1 video still sits in the main folder; YouTube would stop showing it.'],
    ['tv' as const, '1 episode still sits in the main folder; YouTube would stop showing it.'],
  ])('one %s left in the main folder reads in the singular', (layout, text) => {
    const value = makePageValue({ folders: [folder('', { layout, hasFiles: true, fileCount: 1 }), folder('TV', { layout: 'tv', channels: 1 })] });
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  test('names the Plex screen for a Plex library', () => {
    const plexReport = { ...report, serverType: 'plex' as const };
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'plex', name: 'Plex' }} report={plexReport} downloadsPath={null} />);
    expect(screen.getByText('Your step: fix it in Plex')).toBeInTheDocument();
    expect(screen.getByText('In Plex: Settings > Manage > Libraries, YouTube > Edit Library > Add folders. Remove Q:\\Y.')).toBeInTheDocument();
  });

  test('a main folder holding only untracked files says so instead of counting 0 videos', () => {
    const value = makePageValue({ folders: [folder('', { hasFiles: true, fileCount: 0 }), folder('TV', { layout: 'tv', channels: 1 })] });
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    expect(screen.getByText('Files Youtarr does not track still sit in the main folder; YouTube would stop showing them.')).toBeInTheDocument();
    expect(screen.queryByText(/0 videos/)).not.toBeInTheDocument();
  });

  test('an active main folder adds no step and no move', () => {
    const value = makePageValue({ folders: [folder('', { isDefault: true, channels: 1 }), folder('TV', { layout: 'tv', channels: 1 })] });
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    expect(screen.queryByText(/main folder/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Move/ })).not.toBeInTheDocument();
  });

  test('ends with checking again from the step', async () => {
    const value = makePageValue();
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(value.checkFromStep).toHaveBeenCalled();
    expect(value.check.refetch).not.toHaveBeenCalled();
  });

  test('with only a folder to remove, says the library keeps its type and its watch state', () => {
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />);
    expect(screen.getByText('YouTube keeps its type, so editing its folders is enough. Their watch state stays.')).toBeInTheDocument();
    expect(screen.queryByText(/Add first, then remove/)).not.toBeInTheDocument();
  });

  test('with Videos folders to add, says the library keeps its type and why to add first', () => {
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />,
      { value: withVideosFolder() });
    expect(screen.getByText('YouTube keeps its type, so editing its folders is enough. '
      + 'Add first, then remove: in that order the videos stay in Jellyfin with their watch state.')).toBeInTheDocument();
    expect(screen.queryByText(/Their watch state stays\./)).not.toBeInTheDocument();
  });

  test('opens the panel', async () => {
    const value = makePageValue();
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'See all your options' }));
    expect(value.openStartTv).toHaveBeenCalled();
  });

  test('gives the options button a 44px target on phones', () => {
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value: makePageValue({ phone: true }) });
    expect(screen.getByRole('button', { name: 'See all your options' })).toHaveClass('min-h-[44px]');
  });
});
