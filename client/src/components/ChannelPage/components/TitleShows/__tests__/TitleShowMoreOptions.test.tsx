import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import TitleShowMoreOptions from '../TitleShowMoreOptions';

const EXCLUDE_INFO = 'One per line. A title containing any of them never joins this show (another show can still take it).';

function renderOptions(props: Partial<React.ComponentProps<typeof TitleShowMoreOptions>> = {}) {
  const handlers = { onExcludeChange: jest.fn(), onSeasonRowsChange: jest.fn(), onPosterChange: jest.fn() };
  render(
    <TitleShowMoreOptions
      excludeText="" seasonRows={[]} poster={{ source: 'first', youtubeId: null }} preview={null} showKey="title:3"
      defaultOpen={false} forceOpen={false} {...handlers} {...props}
    />
  );
  return handlers;
}

const trigger = () => screen.getByRole('button', { name: 'More options' });

describe('TitleShowMoreOptions', () => {
  test('starts collapsed', () => {
    renderOptions();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  test('starts open when asked to', () => {
    renderOptions({ defaultOpen: true });
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });

  test('opens on a click', () => {
    renderOptions();
    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });

  test('stays open while it holds a problem', () => {
    renderOptions({ forceOpen: true });
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });

  test('edits the exclude terms', () => {
    const { onExcludeChange } = renderOptions({ defaultOpen: true });
    fireEvent.change(screen.getByLabelText('Exclude titles containing'), { target: { value: 'Trailer' } });
    expect(onExcludeChange).toHaveBeenCalledWith('Trailer');
  });

  test('shows an example exclude term with its label on the border', () => {
    renderOptions({ defaultOpen: true });
    const field = screen.getByLabelText('Exclude titles containing');
    expect(field).toHaveAttribute('placeholder', 'Official Trailer');
    expect(field).not.toHaveClass('placeholder-transparent');
  });

  test('explains the exclude terms behind an info icon, not under the field', async () => {
    const user = userEvent.setup();
    renderOptions({ defaultOpen: true });
    expect(screen.queryByText(EXCLUDE_INFO)).not.toBeInTheDocument();
    await user.hover(screen.getByRole('button', { name: 'About Exclude titles containing' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(EXCLUDE_INFO);
  });

  test('holds the season names', () => {
    const { onSeasonRowsChange } = renderOptions({ defaultOpen: true });
    fireEvent.click(screen.getByRole('button', { name: 'Name a season' }));
    expect(onSeasonRowsChange).toHaveBeenCalledWith([{ season: '1', name: '' }]);
  });

  test('holds the poster choice', async () => {
    const { onPosterChange } = renderOptions({ defaultOpen: true });
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Poster from' }));
    await userEvent.click(await screen.findByRole('option', { name: 'The channel\'s picture' }));
    expect(onPosterChange).toHaveBeenCalledWith({ source: 'channel', youtubeId: null });
  });

  test('passes the Plex note on to the season names', () => {
    renderOptions({ defaultOpen: true, plexConnected: true });
    expect(screen.getByRole('button', { name: 'About Season names' })).toBeInTheDocument();
  });
});
