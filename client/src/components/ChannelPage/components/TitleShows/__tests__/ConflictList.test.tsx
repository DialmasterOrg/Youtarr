import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ConflictList from '../ConflictList';
import { TitleShowConflict } from '../../../../../types/titleShows';

function conflict(extra: Partial<TitleShowConflict> = {}): TitleShowConflict {
  return {
    youtubeId: 'JN49nXLOqQI', kind: 'duplicate', showId: 3, duplicateOf: 'y7xVT7DTt2k', season: 1, episode: 20, message: null,
    suppressed: true, title: 'BEYBLADE EN Episode 20 (2022)', downloaded: false, videoId: null,
    duplicateOfTitle: 'BEYBLADE EN Episode 20 (2020)', ...extra,
  };
}

function renderList(conflicts: TitleShowConflict[], { assignable = true } = {}) {
  const handlers = { onUseCopy: jest.fn(), onAssign: jest.fn(), onDelete: jest.fn(), onRecheck: jest.fn() };
  render(
    <ConflictList
      conflicts={conflicts}
      busy={false}
      channelName="Beyblade Official"
      {...handlers}
      onAssign={assignable ? handlers.onAssign : undefined}
    />
  );
  return handlers;
}

describe('ConflictList', () => {
  test('names the episode a duplicate lost and the upload holding it', () => {
    renderList([conflict()]);
    expect(screen.getByText('Duplicate of S01E20: BEYBLADE EN Episode 20 (2020). Ignored, so it isn\'t downloaded.')).toBeInTheDocument();
  });

  test('says when the user ignored a duplicate', () => {
    renderList([conflict({ suppressed: false })]);
    expect(screen.getByText('Duplicate of S01E20: BEYBLADE EN Episode 20 (2020). You ignored it.')).toBeInTheDocument();
  });

  test('says a duplicate whose downloaded copy is gone is no longer downloaded', () => {
    renderList([conflict({ suppressed: false, videoId: 8 })]);
    expect(screen.getByText(
      'Duplicate of S01E20: BEYBLADE EN Episode 20 (2020). This copy is no longer downloaded.'
    )).toBeInTheDocument();
  });

  test('says the user ignored a duplicate that was never downloaded', () => {
    renderList([conflict({ suppressed: false, videoId: null })]);
    expect(screen.getByText('Duplicate of S01E20: BEYBLADE EN Episode 20 (2020). You ignored it.')).toBeInTheDocument();
  });

  test('says Youtarr ignored a duplicate even when it has a videos row', () => {
    renderList([conflict({ suppressed: true, videoId: 8 })]);
    expect(screen.getByText(
      'Duplicate of S01E20: BEYBLADE EN Episode 20 (2020). Ignored, so it isn\'t downloaded.'
    )).toBeInTheDocument();
  });

  test('adds no period after a holder title ending in a question mark before the no longer downloaded state', () => {
    renderList([conflict({ suppressed: false, videoId: 8, duplicateOfTitle: 'Who won?' })]);
    expect(screen.getByText('Duplicate of S01E20: Who won? This copy is no longer downloaded.')).toBeInTheDocument();
  });

  test('says a downloaded duplicate is kept in the channel\'s own show', () => {
    renderList([conflict({ downloaded: true, videoId: 8, suppressed: false })]);
    expect(screen.getByText(
      'Duplicate of S01E20: BEYBLADE EN Episode 20 (2020). Downloaded duplicate: kept as an episode of Beyblade Official\'s own show.'
    )).toBeInTheDocument();
  });

  test.each([
    ['a period', 'Tonight at 10:30/9:30c.'],
    ['an exclamation mark', 'The finale is here!'],
    ['a question mark', 'Who won?'],
  ])('adds no period after a holder title ending in %s', (_ending, holderTitle) => {
    renderList([conflict({ duplicateOfTitle: holderTitle })]);
    expect(screen.getByText(`Duplicate of S01E20: ${holderTitle} Ignored, so it isn't downloaded.`)).toBeInTheDocument();
  });

  test('ignores trailing spaces when the holder title ends in a period', () => {
    renderList([conflict({ duplicateOfTitle: 'Tonight at 10:30/9:30c.  ' })]);
    expect(screen.getByText('Duplicate of S01E20: Tonight at 10:30/9:30c. Ignored, so it isn\'t downloaded.')).toBeInTheDocument();
  });

  test('adds a period after a holder title ending in a letter', () => {
    renderList([conflict({ duplicateOfTitle: 'The finale' })]);
    expect(screen.getByText('Duplicate of S01E20: The finale. Ignored, so it isn\'t downloaded.')).toBeInTheDocument();
  });

  test('names the holder by its id when its title is unknown', () => {
    renderList([conflict({ duplicateOfTitle: null })]);
    expect(screen.getByText(/^Duplicate of S01E20: y7xVT7DTt2k\./)).toBeInTheDocument();
  });

  test('uses a duplicate\'s copy instead', () => {
    const { onUseCopy } = renderList([conflict()]);
    fireEvent.click(screen.getByRole('button', { name: 'Use this copy instead' }));
    expect(onUseCopy).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: 'JN49nXLOqQI' }));
  });

  test('assigns a video that is not a duplicate by hand', () => {
    const { onAssign } = renderList([conflict()]);
    fireEvent.click(screen.getByRole('button', { name: 'Not a duplicate' }));
    expect(onAssign).toHaveBeenCalledWith(expect.objectContaining({ youtubeId: 'JN49nXLOqQI' }));
  });

  test('offers no hand assignment until one is wired in', () => {
    renderList([conflict()], { assignable: false });
    expect(screen.queryByRole('button', { name: 'Not a duplicate' })).not.toBeInTheDocument();
  });

  test('offers to delete only a downloaded copy', () => {
    const { onDelete } = renderList([conflict({ downloaded: true, videoId: 8, suppressed: false })]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete this copy' }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ videoId: 8 }));
  });

  test('offers no delete for a copy that is not downloaded', () => {
    renderList([conflict()]);
    expect(screen.queryByRole('button', { name: 'Delete this copy' })).not.toBeInTheDocument();
  });

  test('shows a fixed sentence for a title that could not be checked, and checks it again', () => {
    const { onRecheck } = renderList([conflict({ kind: 'classification_error', showId: null, duplicateOf: null })]);
    expect(screen.getByText(
      'Its title could not be checked against the shows. Check again; if it keeps failing, see Youtarr\'s log.'
    )).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onRecheck).toHaveBeenCalled();
  });

  test('lists each video under its title, or its id when the title is unknown', () => {
    renderList([conflict(), conflict({ youtubeId: 'abcdefghijk', title: null })]);
    const list = screen.getByRole('list', { name: 'Duplicates and errors' });
    expect(within(list).getByText('BEYBLADE EN Episode 20 (2022)')).toBeInTheDocument();
    expect(within(list).getByText('abcdefghijk')).toBeInTheDocument();
  });

  test('renders nothing without conflicts', () => {
    renderList([]);
    expect(screen.queryByText('Duplicates and errors')).not.toBeInTheDocument();
  });
});
