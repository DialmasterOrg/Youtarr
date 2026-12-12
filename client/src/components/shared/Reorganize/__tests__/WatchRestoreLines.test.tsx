import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import WatchRestoreLines from '../WatchRestoreLines';

describe('WatchRestoreLines', () => {
  test('shows one line per server, in its state', () => {
    render(<WatchRestoreLines watchState={[
      { serverType: 'emby', held: 5, restored: 5, pending: 0, unchanged: 0 },
      { serverType: 'jellyfin', held: 40, restored: 31, pending: 9, unchanged: 0 },
    ]} />);

    expect(screen.getByText('Watch state restored on Emby (5 videos).')).toBeInTheDocument();
    expect(screen.getByText('Watch state: 31 of 40 restored on Jellyfin; waiting for Jellyfin to scan the new files.')).toBeInTheDocument();
  });

  test('renders nothing without restores', () => {
    render(<WatchRestoreLines watchState={[]} />);

    expect(screen.queryByText(/Watch state/)).not.toBeInTheDocument();
  });
});
