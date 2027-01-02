import React, { createRef } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InspectorHeader } from '../InspectorHeader';
import { folder, makePageValue, renderInPage } from '../../__tests__/renderPage';

describe('InspectorHeader', () => {
  test('shows the full path, with no Make default button', () => {
    renderInPage(<InspectorHeader folder={folder('Kids')} headingRef={createRef()} asPageTitle={false} />);
    expect(screen.getByRole('heading', { level: 2, name: '__Kids' })).toBeInTheDocument();
    expect(screen.getByText('/usr/src/app/data/__Kids')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make default' })).not.toBeInTheDocument();
  });

  test('the overflow menu copies the path', async () => {
    const value = makePageValue();
    Object.assign(navigator, { clipboard: { writeText: jest.fn().mockResolvedValue(undefined) } });
    renderInPage(<InspectorHeader folder={folder('', { isDefault: true })} headingRef={createRef()} asPageTitle />, { value });
    expect(screen.getByRole('heading', { level: 1, name: 'Main folder' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make default' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Main folder' }));
    await userEvent.click(screen.getByText('Copy full path'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('/usr/src/app/data');
  });

  test('Copy full path works on plain HTTP, where the clipboard API is missing', async () => {
    const value = makePageValue();
    Object.assign(navigator, { clipboard: undefined });
    const exec = jest.fn().mockReturnValue(true);
    Object.assign(document, { execCommand: exec });
    renderInPage(<InspectorHeader folder={folder('Kids')} headingRef={createRef()} asPageTitle={false} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'More actions for __Kids' }));
    await userEvent.click(screen.getByText('Copy full path'));
    expect(exec).toHaveBeenCalledWith('copy');
    expect(value.notify).toHaveBeenCalledWith('Copied');
  });

  test('a failed Copy full path is reported as an error', async () => {
    const value = makePageValue();
    Object.assign(navigator, { clipboard: undefined });
    Object.assign(document, { execCommand: jest.fn().mockReturnValue(false) });
    renderInPage(<InspectorHeader folder={folder('Kids')} headingRef={createRef()} asPageTitle={false} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'More actions for __Kids' }));
    await userEvent.click(screen.getByText('Copy full path'));
    expect(value.notify).toHaveBeenCalledWith("Couldn't copy to the clipboard", 'error');
  });

  test('the overflow menu checks the media servers again', async () => {
    const value = makePageValue();
    renderInPage(<InspectorHeader folder={folder('Kids')} headingRef={createRef()} asPageTitle={false} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'More actions for __Kids' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Check media servers again' }));
    expect(value.check.refetch).toHaveBeenCalled();
  });

  test('names the kind of folder above its name', () => {
    const { unmount } = renderInPage(<InspectorHeader folder={folder('Kids')} headingRef={createRef()} asPageTitle={false} />);
    expect(screen.getByText('Videos folder')).toBeInTheDocument();
    unmount();
    renderInPage(<InspectorHeader folder={folder('Shows', { layout: 'tv' })} headingRef={createRef()} asPageTitle={false} />);
    expect(screen.getByText('TV shows folder')).toBeInTheDocument();
  });

  test('says the type and what is on disk', () => {
    renderInPage(<InspectorHeader folder={folder('Kids', { channels: 1, fileCount: 12 })} headingRef={createRef()} asPageTitle={false} />);
    expect(screen.getByText(/^Type: Videos/)).toHaveTextContent('Type: Videos - 12 videos on disk');
  });

  test('a TV shows folder counts episodes', () => {
    renderInPage(<InspectorHeader folder={folder('Shows', { layout: 'tv', channels: 1, fileCount: 3 })} headingRef={createRef()} asPageTitle={false} />);
    expect(screen.getByText(/^Type: TV shows/)).toHaveTextContent('Type: TV shows - 3 episodes on disk');
  });

  test('an empty folder reads as nothing on disk', () => {
    renderInPage(<InspectorHeader folder={folder('Kids')} headingRef={createRef()} asPageTitle={false} />);
    expect(screen.getByText(/^Type: Videos/)).toHaveTextContent('Type: Videos - Nothing on disk');
  });

  test('the menu deletes a deletable folder', async () => {
    const value = makePageValue();
    const kids = folder('Kids');
    renderInPage(<InspectorHeader folder={kids} headingRef={createRef()} asPageTitle={false} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'More actions for __Kids' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete folder...' }));
    expect(value.openDelete).toHaveBeenCalledWith(kids);
  });

  test('Delete stays enabled for a folder with blockers: the dialog names them', async () => {
    const value = makePageValue();
    const kids = folder('Kids', { channels: 2, deletable: false, deleteBlockers: [{ code: 'channels', count: 2 }] });
    renderInPage(<InspectorHeader folder={kids} headingRef={createRef()} asPageTitle={false} />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'More actions for __Kids' }));
    const item = screen.getByRole('menuitem', { name: 'Delete folder...' });
    expect(item).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText(/^Can't delete/)).not.toBeInTheDocument();
    await userEvent.click(item);
    expect(value.openDelete).toHaveBeenCalledWith(kids);
  });

  test('the main folder\'s menu has no Delete', async () => {
    renderInPage(<InspectorHeader folder={folder('', { isDefault: true })} headingRef={createRef()} asPageTitle={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Main folder' }));
    expect(screen.queryByRole('menuitem', { name: 'Delete folder...' })).not.toBeInTheDocument();
  });

  test('the overflow button announces a menu', () => {
    renderInPage(<InspectorHeader folder={folder('Kids')} headingRef={createRef()} asPageTitle={false} />);
    expect(screen.getByRole('button', { name: 'More actions for __Kids' })).toHaveAttribute('aria-haspopup', 'menu');
  });
});
