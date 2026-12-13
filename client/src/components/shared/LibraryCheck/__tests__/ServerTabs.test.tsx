import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { ServerTabs } from '../ServerTabs';

const tab = (key: string, label: string) => ({ key, label, content: <p>{`${key} content`}</p> });

describe('ServerTabs', () => {
  test('with two or more servers, a tab per server named by its label, the first one open', () => {
    render(<ServerTabs label="Media servers" tabs={[tab('plex', 'Plex - To do'), tab('jellyfin', 'Jellyfin - Done')]} />);

    expect(screen.getByRole('tablist', { name: 'Media servers' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Plex - To do' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Jellyfin - Done' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('plex content');
  });

  test('the arrow keys move between the tabs and open them', async () => {
    const user = userEvent.setup();
    render(<ServerTabs label="Media servers" tabs={[tab('plex', 'Plex'), tab('jellyfin', 'Jellyfin'), tab('emby', 'Emby')]} />);

    await user.click(screen.getByRole('tab', { name: 'Plex' }));
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: 'Jellyfin' })).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('jellyfin content');
  });

  test('below the phone breakpoint a tab is a 44 px target', () => {
    render(<ServerTabs label="Media servers" tabs={[tab('plex', 'Plex'), tab('jellyfin', 'Jellyfin')]} />);

    expect(screen.getByRole('tab', { name: 'Plex' })).toHaveClass('max-md:min-h-[44px]');
  });

  test('with one server, its content without any tab', () => {
    render(<ServerTabs label="Media servers" tabs={[tab('plex', 'Plex - To do')]} />);

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText('plex content')).toBeInTheDocument();
  });

  test('with no server, nothing', () => {
    render(<ServerTabs label="Media servers" tabs={[]} />);

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });
});
