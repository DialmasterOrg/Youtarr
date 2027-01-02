import React from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChannelLinks } from '../ChannelLinks';
import { makePageValue, renderInPage } from '../../__tests__/renderPage';

describe('ChannelLinks', () => {
  test('shows eight, then expands the rest', async () => {
    const channels = Array.from({ length: 10 }, (_, i) => ({ channelId: `UC${i}`, name: `Channel ${i}` }));
    renderInPage(<ChannelLinks channels={channels} />);
    expect(screen.getAllByRole('link')).toHaveLength(8);
    await userEvent.click(screen.getByRole('button', { name: 'and 2 more' }));
    expect(screen.getAllByRole('link')).toHaveLength(10);
  });

  test('on a phone the link and its count share one inline wrapper inside the row', () => {
    renderInPage(
      <ChannelLinks channels={[{ channelId: 'UC1', name: 'Comedy Central', videoCount: 2 }]} unit={{ one: 'episode', many: 'episodes' }} />,
      { value: makePageValue({ phone: true }) },
    );
    const wrapper = screen.getByText((_, element) => element?.tagName === 'SPAN' && element.textContent === 'Comedy Central 2 episodes');
    expect(within(wrapper).getByRole('link', { name: 'Comedy Central' })).toBeInTheDocument();
    expect(within(screen.getByRole('listitem')).getByText('2 episodes')).toBeInTheDocument();
  });

  test('names how many shows a TV channel has after its count', () => {
    renderInPage(
      <ChannelLinks channels={[{ channelId: 'UC1', name: 'Hermitcraft', videoCount: 12, titleShows: 2 }]} unit={{ one: 'episode', many: 'episodes' }} />,
    );
    expect(screen.getByText('12 episodes - 2 shows')).toBeInTheDocument();
  });

  test('says nothing about shows for a channel without any', () => {
    renderInPage(
      <ChannelLinks channels={[{ channelId: 'UC1', name: 'Hermitcraft', videoCount: 12, titleShows: 0 }]} unit={{ one: 'episode', many: 'episodes' }} />,
    );
    expect(screen.getByText('12 episodes')).toBeInTheDocument();
    expect(screen.queryByText(/show/)).not.toBeInTheDocument();
  });
});
