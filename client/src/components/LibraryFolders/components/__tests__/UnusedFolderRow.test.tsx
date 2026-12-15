import React from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UnusedFolderRow } from '../UnusedFolderRow';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';

describe('UnusedFolderRow', () => {
  test('deletes a deletable folder', async () => {
    const value = makePageValue();
    const empty = folder('Empty');
    renderInPage(<UnusedFolderRow folder={empty} selected={false} onSelect={jest.fn()} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Delete __Empty' }));
    expect(value.openDelete).toHaveBeenCalledWith(empty);
  });

  test('keeps Delete enabled when the folder has blockers, and still shows the first one', async () => {
    const value = makePageValue();
    const old = folder('Old', { deletable: false, deleteBlockers: [{ code: 'playlists', count: 1 }] });
    renderInPage(<UnusedFolderRow folder={old} selected={false} onSelect={jest.fn()} />, { value });
    const button = screen.getByRole('button', { name: 'Delete __Old' });
    expect(button).toBeEnabled();
    expect(button).toHaveAccessibleDescription('1 playlist saves here');
    await userEvent.click(button);
    expect(value.openDelete).toHaveBeenCalledWith(old);
  });

  test('sets aria-controls only when the inspector is a second column', () => {
    renderInPage(<UnusedFolderRow folder={folder('A')} selected={false} onSelect={jest.fn()} />, { value: makePageValue({ twoColumn: false }) });
    expect(screen.getByRole('button', { name: /^__A/ })).not.toHaveAttribute('aria-controls');
  });

  test('a selected row in two columns points at the panel', () => {
    renderInPage(<UnusedFolderRow folder={folder('A')} selected onSelect={jest.fn()} />);
    expect(screen.getByTestId('row-pointer')).toBeInTheDocument();
  });

  test('a row that is not selected has no pointer', () => {
    renderInPage(<UnusedFolderRow folder={folder('A')} selected={false} onSelect={jest.fn()} />);
    expect(screen.queryByTestId('row-pointer')).not.toBeInTheDocument();
  });

  test('on phones the delete button is icon-only with an 18px icon and a 44px target', () => {
    renderInPage(<UnusedFolderRow folder={folder('A')} selected={false} onSelect={jest.fn()} />, { value: makePageValue({ phone: true }) });
    const button = screen.getByRole('button', { name: 'Delete __A' });
    expect(button).toHaveClass('h-11', 'w-11');
    expect(within(button).getByTestId('delete-icon')).toHaveAttribute('width', '18');
    expect(within(button).getByTestId('delete-icon')).toHaveClass('!h-[18px]');
  });

  test('with status cells, keeps Delete and, in two columns, the selected pointer', async () => {
    const value = makePageValue();
    const science = folder('Science', { layout: 'tv' });
    const statuses = [{ serverType: 'plex' as const, name: 'Plex', display: 'noLibrary' as const, word: 'No library', report: null }];
    renderInPage(<UnusedFolderRow folder={science} selected statuses={statuses} wide onSelect={jest.fn()} />, { value });
    expect(screen.getByTitle('Plex: No library.')).toBeInTheDocument();
    expect(screen.getByTestId('row-pointer')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete __Science' }));
    expect(value.openDelete).toHaveBeenCalledWith(science);
  });

  test('on phones a folder with blockers keeps its Delete icon enabled', () => {
    renderInPage(<UnusedFolderRow folder={folder('A', { deletable: false, deleteBlockers: [{ code: 'default' }] })} selected={false} onSelect={jest.fn()} />,
      { value: makePageValue({ phone: true }) });
    expect(screen.getByRole('button', { name: 'Delete __A' })).toBeEnabled();
  });
});
