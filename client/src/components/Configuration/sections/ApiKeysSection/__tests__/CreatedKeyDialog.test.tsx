import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CreatedKeyDialog, { generateBookmarklet } from '../CreatedKeyDialog';

const createdKey = {
  success: true,
  message: '',
  id: 3,
  name: 'Laptop browser',
  key: 'abc12345def67890',
  prefix: 'abc12345',
};

const renderDialog = (overrides: Partial<React.ComponentProps<typeof CreatedKeyDialog>> = {}) => {
  const props = {
    open: true,
    createdKey,
    role: 'legacy_download' as const,
    action: 'created' as const,
    onClose: jest.fn(),
    onCopy: jest.fn(),
    ...overrides,
  };
  render(<CreatedKeyDialog {...props} />);
  return props;
};

describe('generateBookmarklet', () => {
  test('embeds the key and posts to the download endpoint', () => {
    const code = generateBookmarklet('my-key');

    expect(code).toContain("var k='my-key'");
  });
});

describe('CreatedKeyDialog', () => {
  test('shows the draggable bookmarklet for a bookmarklet key', () => {
    renderDialog();

    expect(screen.getByText(/Send to Youtarr/)).toHaveAttribute('href', generateBookmarklet(createdKey.key));
  });

  test('shows phone shortcut details for a bookmarklet key', () => {
    renderDialog();

    expect(screen.getByText('Mobile / Shortcuts', { exact: false })).toBeInTheDocument();
  });

  test('points an external key at the versioned API instead of the bookmarklet', () => {
    renderDialog({ role: 'view' });

    expect(screen.queryByText(/Send to Youtarr/)).not.toBeInTheDocument();
  });

  test('copies the bookmarklet code', async () => {
    const { onCopy } = renderDialog();

    await userEvent.click(screen.getByRole('button', { name: 'Copy bookmarklet code' }));

    expect(onCopy).toHaveBeenCalledWith(generateBookmarklet(createdKey.key), 'Bookmarklet');
  });

  test('copies the Youtarr address a dashboard asks for', async () => {
    const { onCopy } = renderDialog({ role: 'status_read' });

    await userEvent.click(screen.getByRole('button', { name: 'Copy Youtarr address' }));

    expect(onCopy).toHaveBeenCalledWith(window.location.origin, 'Youtarr address');
  });

  test('names the supported dashboards for a status key', () => {
    renderDialog({ role: 'status_read' });

    expect(screen.getByText(/Homarr, LobsterBoard/)).toBeInTheDocument();
  });

  test('links a status key to the dashboard setup guide', () => {
    renderDialog({ role: 'status_read' });

    expect(screen.getByRole('link', { name: 'Dashboard setup guide' })).toHaveAttribute(
      'href',
      'https://dialmasterorg.github.io/Youtarr/docs/api-integration/#dashboards'
    );
  });

  test('labels the Youtarr address for a status key', () => {
    renderDialog({ role: 'status_read' });

    expect(screen.getByText('Your Youtarr address')).toBeInTheDocument();
  });

  test('warns that a localhost address will not work from another machine', () => {
    renderDialog({ role: 'status_read' });

    expect(screen.getByText(/only works for a dashboard running on this machine/)).toBeInTheDocument();
  });

  test('drops the localhost warning when Youtarr is opened by a network address', () => {
    setMockLocation('http://192.168.1.20:3087/');
    renderDialog({ role: 'status_read' });

    expect(screen.queryByText(/only works for a dashboard running on this machine/)).not.toBeInTheDocument();
  });

  test('keeps the status endpoint for tools without a Youtarr integration', () => {
    renderDialog({ role: 'status_read' });

    expect(screen.getByText(/\/api\/status\/summary/)).toBeInTheDocument();
  });

  test('titles a regenerated key', () => {
    renderDialog({ action: 'regenerated', role: 'view' });

    expect(screen.getByText(/API Key Regenerated/)).toBeInTheDocument();
  });
});
