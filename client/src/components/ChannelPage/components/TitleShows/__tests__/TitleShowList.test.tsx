import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import TitleShowList, { countsText } from '../TitleShowList';
import { TitleShow } from '../../../../../types/titleShows';

function show(id: number, extra: Partial<TitleShow> = {}): TitleShow {
  return {
    id, name: `Show ${id}`, folderName: `Show ${id}`, libraryFolder: 'TV Shows', position: id, retired: false, excludeTerms: [],
    seasonNames: {}, patterns: [], counts: { episodes: 51, downloaded: 49, duplicates: 22, unsupported: 0 }, ...extra,
  };
}

function renderList(props: Partial<React.ComponentProps<typeof TitleShowList>> = {}) {
  const handlers = { onEdit: jest.fn(), onRemove: jest.fn(), onRestore: jest.fn(), onMove: jest.fn() };
  render(
    <TitleShowList
      shows={[show(3), show(4)]}
      retired={[]}
      busy={false}
      tvFolder="TV Shows"
      channelName="Beyblade Official"
      {...handlers}
      {...props}
    />
  );
  return handlers;
}

describe('TitleShowList', () => {
  test('summarizes each show\'s episodes', () => {
    renderList();
    expect(screen.getAllByText('51 episodes, 49 downloaded, 22 duplicates')).toHaveLength(2);
  });

  test('shows each show\'s folder inside the channel\'s TV shows folder', () => {
    renderList({ shows: [show(3, { libraryFolder: '' })] });
    expect(screen.getByText('__TV Shows/Show 3')).toBeInTheDocument();
    expect(screen.queryByText(/Main folder/)).not.toBeInTheDocument();
  });

  test('edits a show', () => {
    const { onEdit } = renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Show 3' }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
  });

  test('moves a show down the order', () => {
    const { onMove } = renderList();
    expect(screen.getByRole('button', { name: 'Move Show 3 up' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move Show 3 down' }));
    expect(onMove).toHaveBeenCalledWith(0, 1);
  });

  test('moves the last show up but not down', () => {
    const { onMove } = renderList();
    expect(screen.getByRole('button', { name: 'Move Show 4 down' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move Show 4 up' }));
    expect(onMove).toHaveBeenCalledWith(1, 0);
  });

  test('locks the actions while busy', () => {
    renderList({ busy: true });
    expect(screen.getByRole('button', { name: 'Edit Show 3' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove Show 3' })).toBeDisabled();
  });

  test('asks before removing a show, saying what happens to its episodes', () => {
    const { onRemove } = renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Show 3' }));
    expect(screen.getByText(
      'Remove Show 3? Its downloaded episodes go back to Beyblade Official\'s own show. If you restore it later, episodes '
      + 'numbered from their titles get the same numbers again; numbers you assigned by hand, and "next number" episodes, are numbered anew.'
    )).toBeInTheDocument();
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
  });

  test('keeps a show when the removal is cancelled', () => {
    const { onRemove } = renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Show 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect([onRemove.mock.calls.length, screen.queryByText(/^Remove Show 3\?/)]).toEqual([0, null]);
  });

  test('restores a removed show', () => {
    const { onRestore } = renderList({ retired: [show(5, { retired: true })] });
    expect(screen.getByText('Removed shows')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore Show 5' }));
    expect(onRestore).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }));
  });

  test('says when the channel has no shows', () => {
    renderList({ shows: [] });
    expect(screen.getByText('No shows yet. Add one for a series this channel uploads.')).toBeInTheDocument();
  });

  test.each([
    [{ episodes: 1, downloaded: 0, duplicates: 1, unsupported: 0 }, '1 episode, 0 downloaded, 1 duplicate'],
    [{ episodes: 4, downloaded: 2, duplicates: 0, unsupported: 3 }, '4 episodes, 2 downloaded, 3 not supported yet'],
  ])('writes the counts line of %o', (counts, text) => {
    expect(countsText(show(1, { counts }))).toBe(text);
  });
});
