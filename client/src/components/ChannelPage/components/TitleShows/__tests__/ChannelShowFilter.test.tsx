import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ChannelShowFilter from '../ChannelShowFilter';

const SHOWS = [{ id: 3, name: 'Beyblade' }, { id: 4, name: 'Clips' }];

describe('ChannelShowFilter', () => {
  test('renders nothing for a channel without shows', () => {
    const { container } = render(<ChannelShowFilter shows={[]} value={null} onChange={jest.fn()} onShowMissing={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  test('lists every video until a show is chosen', () => {
    render(<ChannelShowFilter shows={SHOWS} value={null} onChange={jest.fn()} onShowMissing={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Show' })).toHaveTextContent('All videos');
  });

  test('chooses a show', async () => {
    const onChange = jest.fn();
    render(<ChannelShowFilter shows={SHOWS} value={null} onChange={onChange} onShowMissing={jest.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    await userEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Clips' }));
    expect(onChange).toHaveBeenCalledWith(4);
  });

  test('goes back to every video', async () => {
    const onChange = jest.fn();
    render(<ChannelShowFilter shows={SHOWS} value={3} onChange={onChange} onShowMissing={jest.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    await userEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'All videos' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  test('offers the missing episodes of the chosen show', async () => {
    const onShowMissing = jest.fn();
    render(<ChannelShowFilter shows={SHOWS} value={4} onChange={jest.fn()} onShowMissing={onShowMissing} />);
    await userEvent.click(screen.getByRole('button', { name: 'Missing episodes' }));
    expect(onShowMissing).toHaveBeenCalledWith(4);
  });

  test('offers no missing episodes while every video is listed', () => {
    render(<ChannelShowFilter shows={SHOWS} value={null} onChange={jest.fn()} onShowMissing={jest.fn()} />);
    expect(screen.queryByRole('button', { name: 'Missing episodes' })).not.toBeInTheDocument();
  });
});
