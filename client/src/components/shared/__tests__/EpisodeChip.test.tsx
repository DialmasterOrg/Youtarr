import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import EpisodeChip from '../EpisodeChip';

const EPISODE = { showName: 'Mark Rober', season: 2024, episode: 3151200, code: 'S2024E03151200' };

describe('EpisodeChip', () => {
  test('shows the episode code', () => {
    render(<EpisodeChip episode={EPISODE} />);
    expect(screen.getByText('S2024E03151200')).toBeInTheDocument();
  });

  test('names the show for assistive technology', () => {
    render(<EpisodeChip episode={EPISODE} />);
    expect(screen.getByLabelText('TV episode Mark Rober, S2024E03151200')).toBeInTheDocument();
  });

  test('renders nothing for a video that is not an episode', () => {
    render(<EpisodeChip episode={null} />);
    expect(screen.queryByTestId('episode-chip')).not.toBeInTheDocument();
  });

  test('marks the episode a show gives a video not downloaded yet', () => {
    render(<EpisodeChip episode={{ showName: 'Beyblade', season: 1, episode: 20, code: 'S01E20' }} planned />);
    expect(screen.getByLabelText('Planned TV episode Beyblade, S01E20, once downloaded')).toBeInTheDocument();
  });

  test('draws a planned episode with a dashed border', () => {
    render(<EpisodeChip episode={{ showName: 'Beyblade', season: 1, episode: 20, code: 'S01E20' }} planned />);
    expect(screen.getByTestId('episode-chip')).toHaveStyle({ borderStyle: 'dashed' });
  });

  test('draws a downloaded episode with a plain border', () => {
    render(<EpisodeChip episode={EPISODE} />);
    expect(screen.getByTestId('episode-chip')).not.toHaveStyle({ borderStyle: 'dashed' });
  });

  test('turns a planned chip into a downloaded one in place without a React warning', () => {
    const planned = { showName: 'Beyblade', season: 1, episode: 20, code: 'S01E20' };
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(<EpisodeChip episode={planned} planned />);

    rerender(<EpisodeChip episode={planned} />);

    const errors = errorSpy.mock.calls.length;
    errorSpy.mockRestore();
    expect(errors).toBe(0);
  });
});
