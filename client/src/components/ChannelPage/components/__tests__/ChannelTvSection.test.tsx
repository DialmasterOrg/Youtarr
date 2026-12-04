import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ChannelTvSection, { ChannelTvSectionProps } from '../ChannelTvSection';
import { ChannelTvState } from '../../../../types/tvShows';

jest.mock('../ChannelTvMediaServers', () => {
  const { createElement } = require('react');
  return {
    __esModule: true,
    default: (props: { token: string | null; folder: string; folderPath: string | null }) =>
      createElement('div', { 'data-testid': 'tv-media-servers' }, `steps for ${props.folder} at ${props.folderPath} with ${props.token}`),
  };
});

const YOUR_STEP = 'Your step: Youtarr does not create media server libraries.';
const AFTER_CREATE = 'After you create the folder, the steps for each of your media servers appear here.';
const HAS_DOWNLOADS_LINE =
  'This channel already has downloaded videos. Moving them between Videos and TV shows is not available yet.';

const videosTv: ChannelTvState = {
  layout: 'videos',
  libraryFolder: 'Gaming',
  folderPath: null,
  show: null,
  tvFolders: ['Anime'],
  defaultFolder: '',
  hasDownloads: false,
  canSwitch: true,
};

const tvTv: ChannelTvState = {
  ...videosTv,
  layout: 'tv',
  libraryFolder: 'Anime',
  folderPath: '/usr/src/app/data/__Anime',
  show: { name: 'Tech Show', folderName: 'Tech Show', libraryFolder: 'Anime', path: '/usr/src/app/data/__Anime/Tech Show' },
};

function renderSection(overrides: Partial<ChannelTvSectionProps> = {}) {
  const props: ChannelTvSectionProps = {
    channelName: 'Tech Channel',
    tv: videosTv,
    loading: false,
    error: null,
    videosFolders: ['Gaming', 'Kids'],
    onSwitch: jest.fn().mockResolvedValue(undefined),
    createSubfolder: jest.fn().mockResolvedValue(undefined),
    token: 'test-token',
    ...overrides,
  };
  render(<ChannelTvSection {...props} />);
  return { props, user: userEvent.setup() };
}

describe('ChannelTvSection', () => {
  describe('destination', () => {
    test('describes where a Videos channel saves its videos', () => {
      renderSection();

      expect(screen.getByText('Videos are saved movie-style in __Gaming.')).toBeInTheDocument();
    });

    test('names the main folder for a Videos channel saved there', () => {
      renderSection({ tv: { ...videosTv, libraryFolder: '' } });

      expect(screen.getByText('Videos are saved movie-style in Main folder.')).toBeInTheDocument();
    });

    test("describes where a TV channel's episodes go", () => {
      renderSection({ tv: tvTv });

      expect(screen.getByText('Episodes go to __Anime/Tech Show/Season YYYY/')).toBeInTheDocument();
    });

    test('uses the channel name before the show exists', () => {
      renderSection({ tv: { ...tvTv, show: null } });

      expect(screen.getByText('Episodes go to __Anime/Tech Channel/Season YYYY/')).toBeInTheDocument();
    });
  });

  test('marks the current layout as pressed', () => {
    renderSection({ tv: tvTv });

    expect(screen.getByRole('button', { name: 'TV show' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Videos' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('says that switching saves right away', () => {
    renderSection();

    expect(screen.getByText('Switching saves right away.')).toBeInTheDocument();
  });

  test('locks both choices and explains why when the channel has downloads', () => {
    renderSection({ tv: { ...videosTv, hasDownloads: true, canSwitch: false } });

    expect(screen.getByRole('button', { name: 'Videos' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'TV show' })).toBeDisabled();
    expect(screen.getByText(HAS_DOWNLOADS_LINE)).toBeInTheDocument();
    expect(screen.queryByText('Switching saves right away.')).not.toBeInTheDocument();
  });

  test('locks both choices while disabled', () => {
    renderSection({ disabled: true });

    expect(screen.getByRole('button', { name: 'Videos' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'TV show' })).toBeDisabled();
  });

  describe('switching to TV', () => {
    test('switches straight to the only TV folder', async () => {
      const { props, user } = renderSection();

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(props.onSwitch).toHaveBeenCalledWith('tv', undefined);
    });

    test('asks which TV folder to use when there are several', async () => {
      const { props, user } = renderSection({ tv: { ...videosTv, tvFolders: ['Anime', 'Kids TV'] } });

      await user.click(screen.getByRole('button', { name: 'TV show' }));
      expect(props.onSwitch).not.toHaveBeenCalled();

      await user.click(screen.getByLabelText('TV shows folder'));
      await user.click(await screen.findByRole('option', { name: '__Kids TV' }));
      await user.click(screen.getByRole('button', { name: 'Switch to TV show' }));

      expect(props.onSwitch).toHaveBeenCalledWith('tv', 'Kids TV');
    });

    test('offers to set up a TV folder when none exists', async () => {
      const { props, user } = renderSection({ tv: { ...videosTv, tvFolders: [] } });

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(screen.getByRole('button', { name: 'Create TV shows folder' })).toBeInTheDocument();
      expect(props.onSwitch).not.toHaveBeenCalled();
    });

    test('creates the TV folder, then switches to it', async () => {
      const calls: string[] = [];
      const { user } = renderSection({
        tv: { ...videosTv, tvFolders: [] },
        createSubfolder: jest.fn(async (name: string, layout: string) => { calls.push(`create:${name}:${layout}`); }),
        onSwitch: jest.fn(async (layout: string, target?: string) => { calls.push(`switch:${layout}:${target}`); }),
      });

      await user.click(screen.getByRole('button', { name: 'TV show' }));
      await user.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

      await waitFor(() => {
        expect(calls).toEqual(['create:TV Shows:tv', 'switch:tv:TV Shows']);
      });
    });

    test('tells what the user does during setup, with no check to run yet', async () => {
      const { user } = renderSection({ tv: { ...videosTv, tvFolders: [] } });

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(screen.getByText(YOUR_STEP)).toBeInTheDocument();
      expect(screen.getByText(AFTER_CREATE)).toBeInTheDocument();
      expect(screen.queryByTestId('tv-media-servers')).not.toBeInTheDocument();
    });

    describe('when the switch after creating the folder is refused', () => {
      const refusal = 'Wait for the current download to finish before switching this channel between Videos and TV show.';

      const renderFailedSetup = async () => {
        const user = userEvent.setup();
        const props: ChannelTvSectionProps = {
          channelName: 'Tech Channel',
          tv: { ...videosTv, tvFolders: [] },
          loading: false,
          error: null,
          videosFolders: ['Gaming'],
          onSwitch: jest.fn().mockRejectedValueOnce(new Error(refusal)).mockResolvedValue(undefined),
          createSubfolder: jest.fn().mockResolvedValue(undefined),
          token: 'test-token',
        };
        const { rerender } = render(<ChannelTvSection {...props} />);
        await user.click(screen.getByRole('button', { name: 'TV show' }));
        await user.click(screen.getByRole('button', { name: 'Create TV shows folder' }));
        expect(await screen.findByText(refusal)).toBeInTheDocument();
        return { props, rerender, user };
      };

      test('closes the setup form once the TV folder is known, keeping the refusal', async () => {
        const { props, rerender } = await renderFailedSetup();

        rerender(<ChannelTvSection {...props} tv={{ ...videosTv, tvFolders: ['TV Shows'] }} />);

        expect(screen.queryByLabelText('Folder name')).not.toBeInTheDocument();
        expect(screen.getByText(refusal)).toBeInTheDocument();
      });

      test('then switches straight to the new folder', async () => {
        const { props, rerender, user } = await renderFailedSetup();
        rerender(<ChannelTvSection {...props} tv={{ ...videosTv, tvFolders: ['TV Shows'] }} />);

        await user.click(screen.getByRole('button', { name: 'TV show' }));

        expect(props.onSwitch).toHaveBeenLastCalledWith('tv', undefined);
        expect(screen.queryByLabelText('Folder name')).not.toBeInTheDocument();
      });

      test('keeps the setup form, with the refusal shown once, while no TV folder is known', async () => {
        await renderFailedSetup();

        expect(screen.getByLabelText('Folder name')).toBeInTheDocument();
        expect(screen.getAllByText(refusal)).toHaveLength(1);
      });
    });

    test("shows the server's refusal", async () => {
      const refusal = "TV shows are video-only. Change this channel's download type to Video Only first.";
      const { user } = renderSection({ onSwitch: jest.fn().mockRejectedValue(new Error(refusal)) });

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(await screen.findByText(refusal)).toBeInTheDocument();
    });

    test('says what failed when the error carries no text', async () => {
      const { user } = renderSection({ onSwitch: jest.fn().mockRejectedValue(new Error('')) });

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(await screen.findByText("Couldn't switch this channel between Videos and TV show.")).toBeInTheDocument();
    });
  });

  describe('switching to Videos', () => {
    test('switches back without asking when the server knows the folder', async () => {
      const { props, user } = renderSection({ tv: tvTv });

      await user.click(screen.getByRole('button', { name: 'Videos' }));

      expect(props.onSwitch).toHaveBeenCalledWith('videos', undefined);
    });

    test('asks for a Videos folder when the server needs one, then retries with it', async () => {
      const onSwitch = jest.fn()
        .mockRejectedValueOnce(new Error('Choose a Videos folder.'))
        .mockResolvedValueOnce(undefined);
      const { user } = renderSection({ tv: tvTv, onSwitch });

      await user.click(screen.getByRole('button', { name: 'Videos' }));
      await user.click(await screen.findByLabelText('Videos folder'));
      await user.click(await screen.findByRole('option', { name: '__Kids' }));
      await user.click(screen.getByRole('button', { name: 'Switch to Videos' }));

      expect(onSwitch).toHaveBeenLastCalledWith('videos', 'Kids');
    });

    test('lists the Videos folders it was given', async () => {
      const onSwitch = jest.fn().mockRejectedValueOnce(new Error('Choose a Videos folder.'));
      const { user } = renderSection({ tv: tvTv, onSwitch });

      await user.click(screen.getByRole('button', { name: 'Videos' }));
      await user.click(await screen.findByLabelText('Videos folder'));

      const options = await screen.findAllByRole('option');
      expect(options.map((option) => option.textContent)).toEqual(['__Gaming', '__Kids']);
    });

    test('says so when there is no Videos folder to choose', async () => {
      const onSwitch = jest.fn().mockRejectedValueOnce(new Error('Choose a Videos folder.'));
      const { user } = renderSection({ tv: tvTv, onSwitch, videosFolders: [] });

      await user.click(screen.getByRole('button', { name: 'Videos' }));

      expect(await screen.findByText('No Videos folder exists yet.')).toBeInTheDocument();
    });

    test("shows any other refusal's text", async () => {
      const refusal = 'Choose a TV shows folder.';
      const { user } = renderSection({ tv: tvTv, onSwitch: jest.fn().mockRejectedValue(new Error(refusal)) });

      await user.click(screen.getByRole('button', { name: 'Videos' }));

      expect(await screen.findByText(refusal)).toBeInTheDocument();
      expect(screen.queryByLabelText('Videos folder')).not.toBeInTheDocument();
    });
  });

  test("shows the media server steps for a TV channel's folder, with its path and the token", () => {
    renderSection({ tv: tvTv });

    expect(screen.getByTestId('tv-media-servers'))
      .toHaveTextContent('steps for Anime at /usr/src/app/data/__Anime with test-token');
  });

  test("checks the show's own folder once it exists", () => {
    renderSection({ tv: { ...tvTv, libraryFolder: 'Other' } });

    expect(screen.getByTestId('tv-media-servers')).toHaveTextContent('steps for Anime');
  });

  test('shows no media server steps for a Videos channel', () => {
    renderSection();

    expect(screen.queryByTestId('tv-media-servers')).not.toBeInTheDocument();
    expect(screen.queryByText(YOUR_STEP)).not.toBeInTheDocument();
  });

  test('asks for the TV shows folder in the folder picker', async () => {
    const { user } = renderSection({ tv: { ...videosTv, tvFolders: ['Anime', 'Kids TV'] } });

    await user.click(screen.getByRole('button', { name: 'TV show' }));

    expect(screen.getByText("Choose the TV shows folder for this channel's show.")).toBeInTheDocument();
  });

  test('shows a spinner while the TV state loads', () => {
    renderSection({ tv: null, loading: true });

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  test('shows the load error when the TV state could not load', () => {
    renderSection({ tv: null, error: "Failed to load the channel's TV settings" });

    expect(screen.getByText("Failed to load the channel's TV settings")).toBeInTheDocument();
  });
});
