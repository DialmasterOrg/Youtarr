import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import TitleShowPreviewTabs from '../TitleShowPreviewTabs';
import { TitleShowPreview } from '../../../../../types/titleShows';

const PREVIEW: TitleShowPreview = {
  knownVideos: 312,
  staysOutside: 0,
  shows: [{
    key: 'new:0', id: null, name: 'Beyblade', folderName: 'Beyblade', truncated: false,
    counts: { episodes: 2, downloaded: 1, pending: 0, duplicates: 1, unsupported: 1 },
    episodes: [
      { youtubeId: 'a', title: 'BEYBLADE EN Episode 1: The Blade Raider', season: 1, episode: 1, code: 'S01E01', status: 'assigned', episodeTitle: 'The Blade Raider', patternIndex: 0, downloadState: 'downloaded' },
      { youtubeId: 'b', title: 'BEYBLADE EN Episode 3: Third', season: 1, episode: 3, code: 'S01E03', status: 'assigned', episodeTitle: 'Third', patternIndex: 0, downloadState: 'not_downloaded' },
    ],
  }],
  duplicates: [{
    youtubeId: 'c', title: 'BEYBLADE EN Episode 1: The Blade Raider', showKey: 'new:0', showName: 'Beyblade', season: 1, episode: 1,
    code: 'S01E01', duplicateOf: 'a', duplicateOfTitle: 'BEYBLADE EN Episode 1: The Blade Raider (2020)', downloaded: false,
  }],
  gaps: [{ showKey: 'new:0', season: 1, have: 2, highest: 3, missing: [2], truncated: false }],
  unsupported: [{ youtubeId: 'd', title: 'Ep.19 | Ep.20', showKey: 'new:0', showName: 'Beyblade', reason: 'compilation', season: 1, episode: 19, episodeEnd: 20, part: null }],
  unmatched: { count: 307, videos: [{ youtubeId: 'e', title: 'BEYBLADE PT-BR EPISODIO 6', downloaded: false }] },
  changes: [{
    youtubeId: 'f', title: 'Moved', downloaded: true,
    from: { showKey: 'title:2', showName: 'Old', code: 'S01E05', status: 'assigned' }, to: null,
  }],
  changeCount: 1,
  filesToMove: 1,
  compiled: [{ key: 'new:0', patterns: ['(?i)x'] }],
};

function renderTabs(props: Partial<React.ComponentProps<typeof TitleShowPreviewTabs>> = {}) {
  render(<TitleShowPreviewTabs preview={PREVIEW} showKey="new:0" loading={false} error={null} channelName="Beyblade Official" {...props} />);
}

describe('TitleShowPreviewTabs', () => {
  test('says how many videos the preview is based on', () => {
    renderTabs();
    expect(screen.getByText(
      'Based on 312 known videos. To check more of the channel\'s videos, use Load More on its page.'
    )).toBeInTheDocument();
  });

  test('lists the show\'s episodes with their codes and download state', () => {
    renderTabs();
    expect(screen.getByText('S01E01')).toBeInTheDocument();
    expect(screen.getByText('The Blade Raider')).toBeInTheDocument();
    expect(screen.getAllByText('Downloaded')).toHaveLength(1);
  });

  test('marks an episode numbered only once it downloads', () => {
    const [show] = PREVIEW.shows;
    renderTabs({ preview: {
      ...PREVIEW,
      shows: [{ ...show, episodes: [{ ...show.episodes[1], code: null, episode: null, status: 'pending_number' }] }],
    } });
    expect(screen.getByText('Numbered when it downloads')).toBeInTheDocument();
  });

  test('says what the episodes tab lists', () => {
    renderTabs();
    expect(screen.getByText('Videos this show takes, with the number each one gets.')).toBeInTheDocument();
  });

  test.each([
    ['Duplicates (1)', 'Videos that claim a number another video already holds.'],
    ['Gaps (1)', 'Episode numbers missing between the ones found.'],
    ['Unmatched (307)', 'Videos no show takes. They stay episodes of the channel\'s own show.'],
    [/^Not supported/, 'Videos a pattern matches but Youtarr cannot place, such as compilations and parts.'],
    [/^Would change/, 'Videos that get a different show or number when you save.'],
  ])('says what the %s tab lists, only on that tab', async (tab, line) => {
    renderTabs();
    expect(screen.queryByText(line)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: tab }));
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.queryByText('Videos this show takes, with the number each one gets.')).not.toBeInTheDocument();
  });

  test('says when no video matches yet', () => {
    const [show] = PREVIEW.shows;
    renderTabs({ preview: { ...PREVIEW, shows: [{ ...show, episodes: [], counts: { ...show.counts, episodes: 0 } }] } });
    expect(screen.getByText('No video matches yet.')).toBeInTheDocument();
  });

  test('names the upload that keeps a duplicate\'s number, for a copy that is not downloaded', async () => {
    renderTabs();
    await userEvent.click(screen.getByRole('tab', { name: 'Duplicates (1)' }));
    expect(screen.getByText(
      'Duplicate of S01E01: BEYBLADE EN Episode 1: The Blade Raider (2020) (ignored, not downloaded)'
    )).toBeInTheDocument();
  });

  test('says a downloaded duplicate is kept in the channel\'s own show', async () => {
    renderTabs({ preview: { ...PREVIEW, duplicates: [{ ...PREVIEW.duplicates[0], downloaded: true }] } });
    await userEvent.click(screen.getByRole('tab', { name: 'Duplicates (1)' }));
    expect(screen.getByText(
      'Duplicate of S01E01: BEYBLADE EN Episode 1: The Blade Raider (2020) (this copy is downloaded and is kept in Beyblade Official\'s own show)'
    )).toBeInTheDocument();
  });

  test('lists the missing numbers of each season', async () => {
    renderTabs();
    await userEvent.click(screen.getByRole('tab', { name: 'Gaps (1)' }));
    expect(screen.getByText('Season 1: 2 of 3; missing E2')).toBeInTheDocument();
  });

  test('marks a cut list of missing numbers', async () => {
    renderTabs({ preview: { ...PREVIEW, gaps: [{ ...PREVIEW.gaps[0], missing: [2, 4], truncated: true }] } });
    await userEvent.click(screen.getByRole('tab', { name: 'Gaps (1)' }));
    expect(screen.getByText('Season 1: 2 of 3; missing E2, E4, ...')).toBeInTheDocument();
  });

  test('counts the videos no show takes', async () => {
    renderTabs();
    await userEvent.click(screen.getByRole('tab', { name: 'Unmatched (307)' }));
    expect(screen.getByText('BEYBLADE PT-BR EPISODIO 6')).toBeInTheDocument();
  });

  test.each([
    [{ reason: 'compilation' as const, episode: 19, episodeEnd: 20, part: null }, 'Compilation of episodes 19-20: not supported yet'],
    [{ reason: 'part' as const, episode: 4, episodeEnd: null, part: 2 }, 'Part 2 of episode 4: not supported yet'],
    [{ reason: 'missing-number' as const, episode: 3, episodeEnd: null, part: null }, 'The title has no season or episode number for this pattern'],
    [{ reason: 'number-out-of-range' as const, episode: 900, episodeEnd: null, part: null }, 'Its season or episode number is out of range'],
  ])('explains what isn\'t supported yet (%o)', async (entry, text) => {
    renderTabs({ preview: { ...PREVIEW, unsupported: [{ ...PREVIEW.unsupported[0], ...entry }] } });
    await userEvent.click(screen.getByRole('tab', { name: 'Not supported (1)' }));
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  test('says when one downloaded file outside the downloads folder stays where it is', () => {
    renderTabs({ preview: { ...PREVIEW, staysOutside: 1 } });
    expect(screen.getByText('1 downloaded video is outside the downloads folder: its file stays where it is.')).toBeInTheDocument();
  });

  test('says when downloaded files outside the downloads folder stay where they are', () => {
    renderTabs({ preview: { ...PREVIEW, staysOutside: 2 } });
    expect(screen.getByText('2 downloaded videos are outside the downloads folder: their files stay where they are.')).toBeInTheDocument();
  });

  test('says nothing about outside files when there are none', () => {
    renderTabs();
    expect(screen.queryByText(/outside the downloads folder/)).not.toBeInTheDocument();
  });

  test('lists stored episodes that would change and the file that moves', async () => {
    renderTabs();
    await userEvent.click(screen.getByRole('tab', { name: 'Would change (1)' }));
    expect(screen.getByText('S01E05 of Old -> no show')).toBeInTheDocument();
    expect(screen.getByText('1 downloaded video moves when you save: you review the move first.')).toBeInTheDocument();
  });

  test('counts several files that move', async () => {
    renderTabs({ preview: { ...PREVIEW, filesToMove: 3 } });
    await userEvent.click(screen.getByRole('tab', { name: 'Would change (1)' }));
    expect(screen.getByText('3 downloaded videos move when you save: you review the move first.')).toBeInTheDocument();
  });

  test.each([
    [{ showKey: 'new:0', showName: 'Beyblade', code: null, status: 'pending_number' }, 'Beyblade (numbered when it downloads)'],
    [{ showKey: 'new:0', showName: 'Beyblade', code: 'S01E01', status: 'duplicate' }, 'a duplicate in Beyblade'],
    [{ showKey: 'new:0', showName: 'Beyblade', code: null, status: 'opted_out' }, 'not an episode'],
    [{ showKey: 'new:0', showName: 'Beyblade', code: 'S01E02', status: 'assigned' }, 'S01E02 of Beyblade'],
  ])('names where a video goes (%o)', async (to, text) => {
    renderTabs({ preview: { ...PREVIEW, changes: [{ ...PREVIEW.changes[0], to }] } });
    await userEvent.click(screen.getByRole('tab', { name: 'Would change (1)' }));
    expect(screen.getByText(`S01E05 of Old -> ${text}`)).toBeInTheDocument();
  });

  test.each([
    ['Episodes (520)', 'Showing the first 2 of 520.'],
    ['Duplicates (600)', 'Showing the first 1 of 600.'],
    ['Unmatched (307)', 'Showing the first 1 of 307.'],
    ['Not supported (3)', 'Showing the first 1 of 3.'],
    ['Would change (700)', 'Showing the first 1 of 700.'],
  ])('counts every item of %s and says the list is cut short', async (tabName, note) => {
    const [show] = PREVIEW.shows;
    renderTabs({ preview: {
      ...PREVIEW,
      shows: [{ ...show, truncated: true, counts: { ...show.counts, episodes: 520, duplicates: 600, unsupported: 3 } }],
      changeCount: 700,
    } });
    await userEvent.click(screen.getByRole('tab', { name: tabName }));
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  test('says nothing about a cut list when every episode is listed', () => {
    renderTabs();
    expect(screen.queryByText(/Showing the first/)).not.toBeInTheDocument();
  });

  test('shows the server\'s refusal of the drafts', () => {
    renderTabs({ error: 'Beyblade, pattern 1: Unknown placeholder {ep}' });
    expect(screen.getByText('Beyblade, pattern 1: Unknown placeholder {ep}')).toBeInTheDocument();
  });

  test('keeps the last preview on screen while the next one loads', () => {
    renderTabs({ loading: true });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText('S01E01')).toBeInTheDocument();
  });

  test('waits for the first preview', () => {
    renderTabs({ preview: null, loading: true });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });
});
