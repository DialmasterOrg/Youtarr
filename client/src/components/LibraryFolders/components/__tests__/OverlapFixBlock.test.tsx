import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OverlapFixBlock } from '../OverlapFixBlock';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';

const report = { serverType: 'jellyfin' as const, status: 'missing' as const, issues: [],
  libraries: [{ id: '1', name: 'YouTube', type: 'videos' as const, location: 'Q:\\Y', relation: 'covers' as const }] };
const issue = { code: 'nestedLibrary', message: 'YouTube (at Q:\\Y) includes __TV...', libraryId: '1' };

describe('OverlapFixBlock', () => {
  test('lists the library edit with the Videos folders as the server sees them', () => {
    const value = makePageValue({ folders: [folder(''), folder('Kids', { channels: 2 }), folder('TV', { layout: 'tv', channels: 1 })] });
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={'Q:\\Y'} />, { value });
    expect(screen.getByText('Your step: fix it in Jellyfin')).toBeInTheDocument();
    expect(screen.getByText('In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Under Folders, remove Q:\\Y.')).toBeInTheDocument();
    expect(screen.getByText(/^In the same place, add your Videos folders instead:/)).toBeInTheDocument();
    expect(screen.getByText('Q:\\Y\\__Kids')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
  });

  test('without the server\'s path, names the Videos folders as the server sees them', () => {
    const value = makePageValue({ folders: [folder(''), folder('Kids', { channels: 2 }), folder('TV', { layout: 'tv', channels: 1 })] });
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    expect(screen.getByText(/__Kids inside your downloads folder, as Jellyfin sees it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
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

  test('ends with checking again, and says the library keeps its type', async () => {
    const value = makePageValue();
    renderInPage(<OverlapFixBlock issue={issue} server={{ serverType: 'jellyfin', name: 'Jellyfin' }} report={report} downloadsPath={null} />, { value });
    expect(screen.getByText('YouTube keeps its type, so editing its folders is enough. Their watch state stays.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(value.check.refetch).toHaveBeenCalled();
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
