import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import PatternReading, { patternReading } from '../PatternReading';
import { PreviewEpisode, PreviewShow, TitleShowPreview } from '../../../../../types/titleShows';

const episode = (patch: Partial<PreviewEpisode>): PreviewEpisode => ({
  youtubeId: 'a', title: 'Final Life: Episode 7 - THE SIEGE!', season: 1, episode: 7, code: 'S01E07', status: 'assigned',
  episodeTitle: 'THE SIEGE!', patternIndex: 0, downloadState: 'not_downloaded', ...patch,
});

function previewWith(episodes: PreviewEpisode[], patch: Partial<PreviewShow> = {}): TitleShowPreview {
  return {
    knownVideos: 10,
    shows: [{
      key: 'new:0', id: null, name: 'Final Life', folderName: 'Final Life',
      counts: { episodes: episodes.length, downloaded: 0, pending: 0, duplicates: 0, unsupported: 0 },
      episodes, truncated: false, ...patch,
    }],
    duplicates: [], gaps: [], unsupported: [], unmatched: { count: 0, videos: [] }, changes: [], changeCount: 0,
    staysOutside: 0, filesToMove: 0, compiled: [],
  };
}

describe('patternReading', () => {
  test('says how many titles become episodes through the pattern, with the first, its code and episode title', () => {
    const preview = previewWith([episode({}), episode({ youtubeId: 'b', episode: 8, code: 'S01E08' })]);
    expect(patternReading(preview, 'new:0', 0))
      .toBe('2 titles become episodes. "Final Life: Episode 7 - THE SIEGE!" is S01E07, named "THE SIEGE!".');
  });

  test('says one title in the singular', () => {
    expect(patternReading(previewWith([episode({})]), 'new:0', 0))
      .toBe('1 title becomes an episode. "Final Life: Episode 7 - THE SIEGE!" is S01E07, named "THE SIEGE!".');
  });

  test('leaves out the name of an episode without a captured title', () => {
    expect(patternReading(previewWith([episode({ episodeTitle: null })]), 'new:0', 0))
      .toBe('1 title becomes an episode. "Final Life: Episode 7 - THE SIEGE!" is S01E07.');
  });

  test('says when the example is numbered at its download', () => {
    const waiting = episode({ status: 'pending_number', code: null, season: null, episode: null });
    expect(patternReading(previewWith([waiting]), 'new:0', 0))
      .toBe('1 title becomes an episode. "Final Life: Episode 7 - THE SIEGE!" is numbered when it downloads.');
  });

  test('counts only the episodes of its own pattern', () => {
    const preview = previewWith([episode({}), episode({ youtubeId: 'b', title: 'FL Ep 8', patternIndex: 1, episodeTitle: null, code: 'S01E08' })]);
    expect(patternReading(preview, 'new:0', 1)).toBe('1 title becomes an episode. "FL Ep 8" is S01E08.');
  });

  test('never counts an episode assigned by hand', () => {
    const preview = previewWith([episode({}), episode({ youtubeId: 'b', patternIndex: -1 })], {
      counts: { episodes: 2, downloaded: 0, pending: 0, duplicates: 0, unsupported: 0 },
    });
    expect(patternReading(preview, 'new:0', 0)).toMatch(/^1 title becomes an episode\. /);
  });

  test('says when no title becomes an episode through the pattern', () => {
    const preview = previewWith([episode({})], { counts: { episodes: 1, downloaded: 0, pending: 0, duplicates: 3, unsupported: 2 } });
    expect(patternReading(preview, 'new:0', 1)).toBe('No title becomes an episode through this pattern yet.');
  });

  test('says at least for a cut list', () => {
    const preview = previewWith([episode({}), episode({ youtubeId: 'b' })], { truncated: true });
    expect(patternReading(preview, 'new:0', 0)).toMatch(/^At least 2 titles become episodes\. /);
  });

  test('says at least in the singular for a cut list', () => {
    expect(patternReading(previewWith([episode({})], { truncated: true }), 'new:0', 0)).toMatch(/^At least 1 title becomes an episode\. /);
  });

  test('says nothing for a pattern missing from a cut list', () => {
    expect(patternReading(previewWith([episode({})], { truncated: true }), 'new:0', 1)).toBeNull();
  });

  test('says nothing without a preview of the show', () => {
    expect(patternReading(null, 'new:0', 0)).toBeNull();
    expect(patternReading(previewWith([]), 'title:9', 0)).toBeNull();
  });
});

describe('PatternReading', () => {
  const LINE = '1 title becomes an episode. "Final Life: Episode 7 - THE SIEGE!" is S01E07, named "THE SIEGE!".';

  test('shows the reading line of a preview of the text on screen', () => {
    render(<PatternReading preview={previewWith([episode({})])} current showKey="new:0" index={0} empty={false} />);
    expect(screen.getByText(LINE)).not.toHaveAttribute('aria-busy');
  });

  test('keeps the last line, marked busy, while the preview of the text on screen is on its way', () => {
    render(<PatternReading preview={previewWith([episode({})])} current={false} showKey="new:0" index={0} empty={false} />);
    expect(screen.getByText(LINE)).toHaveAttribute('aria-busy', 'true');
  });

  test('shows nothing for an empty pattern', () => {
    render(<PatternReading preview={previewWith([episode({})])} current={false} showKey="new:0" index={0} empty />);
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });

  test('shows nothing without a preview', () => {
    render(<PatternReading preview={null} current={false} showKey="new:0" index={0} empty={false} />);
    expect(screen.queryByText(/episode/)).not.toBeInTheDocument();
  });
});
