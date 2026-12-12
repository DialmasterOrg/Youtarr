import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MainFolderNotice } from '../MainFolderNotice';
import { makePageValue, renderInPage } from '../../__tests__/renderPage';

describe('MainFolderNotice', () => {
  test('is a region named by its title, in the info tone', () => {
    renderInPage(<MainFolderNotice />);
    const notice = screen.getByRole('region', { name: 'Videos are saved directly in the downloads folder' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(notice).toHaveTextContent('This still works. To use TV shows, Youtarr first moves these videos into a Videos folder; '
      + 'you review the move before anything moves.');
    expect(notice).toHaveClass('text-info');
    expect(notice).not.toHaveClass('text-destructive');
  });

  test('Start using TV shows opens the Start using TV shows dialog', async () => {
    const value = makePageValue();
    renderInPage(<MainFolderNotice />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Start using TV shows' }));
    expect(value.openStartTv).toHaveBeenCalledTimes(1);
    expect(value.reviewMainFolderMove).not.toHaveBeenCalled();
  });

  test('Move into a Videos folder opens the move review without a TV shows folder', async () => {
    const value = makePageValue();
    renderInPage(<MainFolderNotice />, { value });
    await userEvent.click(screen.getByRole('button', { name: 'Move into a Videos folder' }));
    expect(value.reviewMainFolderMove).toHaveBeenCalledWith(null, { onCloseAutoFocus: expect.any(Function) });
    expect(value.openStartTv).not.toHaveBeenCalled();
  });

  describe('once the move dialog closes', () => {
    const openMove = async (onGone = jest.fn()) => {
      const value = makePageValue();
      const view = renderInPage(<MainFolderNotice onGone={onGone} />, { value });
      await userEvent.click(screen.getByRole('button', { name: 'Move into a Videos folder' }));
      const [, options] = (value.reviewMainFolderMove as jest.Mock).mock.calls[0];
      return { ...view, value, onGone, closeFocus: options.onCloseAutoFocus as (event: Event) => void };
    };

    test('with the notice still shown, focus is left to the dialog', async () => {
      const { closeFocus, onGone } = await openMove();
      const event = new Event('close', { cancelable: true });
      closeFocus(event);
      expect(event.defaultPrevented).toBe(false);
      expect(onGone).not.toHaveBeenCalled();
    });

    test('with the notice gone (the move emptied the main folder), focus goes where the panel says', async () => {
      const { closeFocus, onGone, unmount } = await openMove();
      unmount();
      const event = new Event('close', { cancelable: true });
      closeFocus(event);
      expect(event.defaultPrevented).toBe(true);
      expect(onGone).toHaveBeenCalledTimes(1);
    });
  });

  test('on phones both buttons take the full width and a 44px target, so they wrap instead of overflowing', () => {
    renderInPage(<MainFolderNotice />, { value: makePageValue({ phone: true }) });
    expect(screen.getByRole('button', { name: 'Start using TV shows' })).toHaveClass('min-h-[44px]', 'w-full');
    expect(screen.getByRole('button', { name: 'Move into a Videos folder' })).toHaveClass('min-h-[44px]', 'w-full');
  });
});
