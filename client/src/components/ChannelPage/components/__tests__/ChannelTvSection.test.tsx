import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import ChannelTvSection, { ChannelTvSectionProps } from '../ChannelTvSection';
import { ChannelTvState } from '../../../../types/tvShows';
import type { ReorganizeRun } from '../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../../shared/Reorganize/reorganizeErrors';
import { SubfolderCreateError } from '../../../../hooks/useSubfolders';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const axios = require('axios');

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
const HAS_DOWNLOADS_LINE = 'This channel has downloaded videos. Switching moves them; you review the move first.';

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

const withDownloads: ChannelTvState = { ...videosTv, hasDownloads: true };

const RUN: ReorganizeRun = {
  id: 7, kind: 'channel', scope: 'UC1', label: 'Tech Channel', status: 'running', total: 42, moved: 10, failed: 2, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail: {},
};

const REQUIRED_TEXT = 'This channel has downloaded videos. Review the move to switch it.';
// The server's answer to a switch that needs a move, with the change it resolved.
const moveRequired = (subFolder: string | null) =>
  new ReorganizeRequiredError(REQUIRED_TEXT, { kind: 'channel', channelId: 'UC1', subFolder });

function renderSection(overrides: Partial<ChannelTvSectionProps> = {}) {
  const props: ChannelTvSectionProps = {
    channelName: 'Tech Channel',
    tv: videosTv,
    loading: false,
    error: null,
    videosFolders: ['Gaming', 'Kids'],
    onSwitch: jest.fn().mockResolvedValue(undefined),
    onReviewMove: jest.fn(),
    onOpenRun: jest.fn(),
    savedHere: false,
    createSubfolder: jest.fn().mockResolvedValue(undefined),
    token: 'test-token',
    ...overrides,
  };
  render(<ChannelTvSection {...props} />);
  return { props, user: userEvent.setup() };
}

describe('ChannelTvSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: RUN });
  });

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

  test('says Saved. after a switch saved in this dialog', () => {
    renderSection({ savedHere: true });

    expect(screen.getByText('Saved.')).toBeInTheDocument();
  });

  test('says nothing about saving before a switch', () => {
    renderSection();

    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });

  test('sends no request for a channel with no move', () => {
    renderSection({ tv: { ...withDownloads, reorganize: { running: false, runId: null, unmoved: null } } });

    expect(axios.get).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  describe('a channel with downloads', () => {
    test('says that switching moves its videos after a review, with both choices open', () => {
      renderSection({ tv: withDownloads });

      expect(screen.getByText(HAS_DOWNLOADS_LINE)).toBeInTheDocument();
      expect(screen.queryByText('Switching saves right away.')).not.toBeInTheDocument();
      expect(screen.queryByText(/not available yet/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Videos' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'TV show' })).toBeEnabled();
    });

    test("asks the server to switch, and reviews the move with the server's change, showing no error", async () => {
      const { props, user } = renderSection({
        tv: withDownloads,
        onSwitch: jest.fn().mockRejectedValue(moveRequired('Anime')),
      });

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      await waitFor(() => {
        expect(props.onReviewMove).toHaveBeenCalledWith({ kind: 'channel', channelId: 'UC1', subFolder: 'Anime' });
      });
      expect(props.onSwitch).toHaveBeenCalledWith('tv', undefined);
      expect(screen.queryByText(REQUIRED_TEXT)).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('asks which TV shows folder first when there are several, then reviews the move into it', async () => {
      const { props, user } = renderSection({
        tv: { ...withDownloads, tvFolders: ['Anime', 'Kids TV'] },
        onSwitch: jest.fn().mockRejectedValue(moveRequired('Kids TV')),
      });

      await user.click(screen.getByRole('button', { name: 'TV show' }));
      expect(props.onSwitch).not.toHaveBeenCalled();
      await user.click(screen.getByLabelText('TV shows folder'));
      await user.click(await screen.findByRole('option', { name: '__Kids TV' }));
      await user.click(screen.getByRole('button', { name: 'Switch to TV show' }));

      await waitFor(() => {
        expect(props.onReviewMove).toHaveBeenCalledWith({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids TV' });
      });
      expect(props.onSwitch).toHaveBeenCalledWith('tv', 'Kids TV');
      expect(screen.queryByLabelText('TV shows folder')).not.toBeInTheDocument();
    });

    test('opens the Videos picker when the server asks for a folder, then reviews the move into the one picked', async () => {
      const onSwitch = jest.fn()
        .mockRejectedValueOnce(new Error('Choose a Videos folder.'))
        .mockRejectedValueOnce(moveRequired('Kids'));
      const { props, user } = renderSection({ tv: { ...tvTv, hasDownloads: true }, onSwitch });

      await user.click(screen.getByRole('button', { name: 'Videos' }));
      expect(props.onReviewMove).not.toHaveBeenCalled();
      await user.click(await screen.findByLabelText('Videos folder'));
      await user.click(await screen.findByRole('option', { name: '__Kids' }));
      await user.click(screen.getByRole('button', { name: 'Switch to Videos' }));

      await waitFor(() => {
        expect(props.onReviewMove).toHaveBeenCalledWith({ kind: 'channel', channelId: 'UC1', subFolder: 'Kids' });
      });
      expect(onSwitch).toHaveBeenNthCalledWith(1, 'videos', undefined);
      expect(onSwitch).toHaveBeenNthCalledWith(2, 'videos', 'Kids');
      expect(screen.queryByText(REQUIRED_TEXT)).not.toBeInTheDocument();
    });

    test('creates the first TV shows folder, then reviews the move into it', async () => {
      const { props, user } = renderSection({
        tv: { ...withDownloads, tvFolders: [] },
        onSwitch: jest.fn().mockRejectedValue(moveRequired('TV Shows')),
      });

      await user.click(screen.getByRole('button', { name: 'TV show' }));
      await user.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

      await waitFor(() => {
        expect(props.onReviewMove).toHaveBeenCalledWith({ kind: 'channel', channelId: 'UC1', subFolder: 'TV Shows' });
      });
      expect(props.createSubfolder).toHaveBeenCalledWith('TV Shows', 'tv');
      expect(props.onSwitch).toHaveBeenCalledWith('tv', 'TV Shows');
      expect(screen.queryByText(REQUIRED_TEXT)).not.toBeInTheDocument();
    });
  });

  describe('a channel loaded as having no downloads', () => {
    test('switches at once when the server saves the switch', async () => {
      const { props, user } = renderSection();

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(props.onSwitch).toHaveBeenCalledWith('tv', undefined);
      expect(props.onReviewMove).not.toHaveBeenCalled();
    });

    test('reviews the move when the server answers that the switch needs one', async () => {
      const { props, user } = renderSection({ onSwitch: jest.fn().mockRejectedValue(moveRequired('Anime')) });

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      await waitFor(() => {
        expect(props.onReviewMove).toHaveBeenCalledWith({ kind: 'channel', channelId: 'UC1', subFolder: 'Anime' });
      });
      expect(screen.queryByText(REQUIRED_TEXT)).not.toBeInTheDocument();
    });
  });

  describe('while a move covers the channel', () => {
    const moving: ChannelTvState = {
      ...withDownloads,
      canSwitch: false,
      reorganize: { running: true, runId: 7, unmoved: null },
    };

    test('locks both choices and says how far the move is', async () => {
      renderSection({ tv: moving });

      expect(screen.getByRole('button', { name: 'Videos' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'TV show' })).toBeDisabled();
      expect(await screen.findByText("This channel's videos are being moved (12 of 42).")).toBeInTheDocument();
      expect(axios.get).toHaveBeenCalledWith('/api/tv/reorganize/runs/7', { headers: { 'x-access-token': 'test-token' } });
    });

    test("during a main folder move, shows the lock's text instead of a count", async () => {
      axios.get.mockResolvedValue({ data: { ...RUN, kind: 'mainFolder', scope: '', label: 'the main folder', total: 5, moved: 2, failed: 0 } });
      renderSection({ tv: moving });

      expect(await screen.findByText('Downloads are being moved. Try again when that finishes.')).toBeInTheDocument();
      expect(screen.queryByText(/being moved \(/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Videos' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'TV show' })).toBeDisabled();
    });

    test("gives the locked choices the lock's reason while the move's counts are not known", async () => {
      axios.get.mockRejectedValue(new Error('Network Error'));
      renderSection({ tv: moving });

      expect(screen.getByText("This channel's downloads are being moved. Try again when that finishes.")).toBeInTheDocument();
      await waitFor(() => expect(axios.get).toHaveBeenCalled());
      expect(screen.getByText("This channel's downloads are being moved. Try again when that finishes.")).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'TV show' })).toBeDisabled();
    });

    test('offers no retry while the move runs', async () => {
      renderSection({ tv: { ...moving, reorganize: { running: true, runId: 7, unmoved: { runId: 6, moved: 1, failed: 3, status: 'partial' } } } });

      await screen.findByText("This channel's videos are being moved (12 of 42).");
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });
  });

  describe('after a move that left videos behind', () => {
    const unmoved = (moved: number, failed: number): ChannelTvState['reorganize'] => ({
      running: false, runId: null, unmoved: { runId: 7, moved, failed, status: moved > 0 ? 'partial' : 'failed' },
    });
    const finishedRun = (moved: number, failed: number): ReorganizeRun => ({
      ...RUN,
      status: moved > 0 ? 'partial' : 'failed',
      moved,
      failed,
      detail: { from: { layout: 'videos', libraryFolder: 'Gaming' }, to: { layout: 'tv', libraryFolder: 'Anime' } },
    });

    test('says how many are not moved yet, with Retry and See why', async () => {
      axios.get.mockResolvedValue({ data: finishedRun(30, 12) });
      renderSection({ tv: { ...tvTv, hasDownloads: true, reorganize: unmoved(30, 12) } });

      expect(screen.getByText('12 videos not moved yet.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'See why' })).toBeInTheDocument();
      await waitFor(() => expect(axios.get).toHaveBeenCalledWith('/api/tv/reorganize/runs/7', expect.anything()));
    });

    test('says the channel is set to TV show while its videos stay where they were when none moved', async () => {
      axios.get.mockResolvedValue({ data: finishedRun(0, 5) });
      renderSection({ tv: { ...tvTv, hasDownloads: true, reorganize: unmoved(0, 5) } });

      expect(await screen.findByText(
        'This channel is set to TV show, but its existing videos are still in __Gaming. Retry, or switch it back to Videos.'
      )).toBeInTheDocument();
    });

    test('says how many are not moved yet after a Retry that moved none once earlier runs had moved some', async () => {
      const retried: ReorganizeRun = { ...finishedRun(0, 5), detail: { ...finishedRun(0, 5).detail, movedBefore: 95 } };
      let resolveRun: (value: unknown) => void = () => {};
      axios.get.mockImplementation(() => new Promise((resolve) => { resolveRun = resolve; }));
      renderSection({ tv: { ...tvTv, hasDownloads: true, reorganize: unmoved(0, 5) } });

      await act(async () => { resolveRun({ data: retried }); });

      expect(screen.getByText('5 videos not moved yet.')).toBeInTheDocument();
      expect(screen.queryByText(/This channel is set to/)).not.toBeInTheDocument();
    });

    test('says how many are not moved yet after a move between two TV shows folders that moved none', async () => {
      const tvToTv: ReorganizeRun = {
        ...finishedRun(0, 5),
        detail: { from: { layout: 'tv', libraryFolder: 'Anime' }, to: { layout: 'tv', libraryFolder: 'Kids TV' } },
      };
      let resolveRun: (value: unknown) => void = () => {};
      axios.get.mockImplementation(() => new Promise((resolve) => { resolveRun = resolve; }));
      renderSection({ tv: { ...tvTv, hasDownloads: true, reorganize: unmoved(0, 5) } });

      await act(async () => { resolveRun({ data: tvToTv }); });

      expect(axios.get).toHaveBeenCalledWith('/api/tv/reorganize/runs/7', expect.anything());
      expect(screen.getByText('5 videos not moved yet.')).toBeInTheDocument();
      expect(screen.queryByText(/This channel is set to/)).not.toBeInTheDocument();
    });

    test('See why opens the move', async () => {
      axios.get.mockResolvedValue({ data: finishedRun(30, 12) });
      const { props, user } = renderSection({ tv: { ...tvTv, hasDownloads: true, reorganize: unmoved(30, 12) } });

      await user.click(screen.getByRole('button', { name: 'See why' }));

      expect(props.onOpenRun).toHaveBeenCalledWith(7);
    });

    test('Retry runs the move again and opens the new one', async () => {
      axios.get.mockResolvedValue({ data: finishedRun(30, 12) });
      axios.post.mockResolvedValueOnce({ data: { runId: 8 } });
      const { props, user } = renderSection({ tv: { ...tvTv, hasDownloads: true, reorganize: unmoved(30, 12) } });

      await user.click(screen.getByRole('button', { name: 'Retry' }));

      await waitFor(() => expect(props.onOpenRun).toHaveBeenCalledWith(8));
      expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize/runs/7/retry', undefined, {
        headers: { 'x-access-token': 'test-token' },
      });
    });

    test("shows the server's text when Retry is refused", async () => {
      const refusal = 'Downloads are being moved. Try again when that finishes.';
      axios.get.mockResolvedValue({ data: finishedRun(30, 12) });
      axios.post.mockRejectedValueOnce({ response: { status: 409, data: { error: refusal } } });
      const { props, user } = renderSection({ tv: { ...tvTv, hasDownloads: true, reorganize: unmoved(30, 12) } });

      await user.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await screen.findByText(refusal)).toBeInTheDocument();
      expect(props.onOpenRun).not.toHaveBeenCalled();
    });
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

    test('with the main folder in use, setting up links Start using TV shows instead of the form', async () => {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <ChannelTvSection channelName="Tech Channel" tv={{ ...videosTv, tvFolders: [], mainFolderInUse: true }} loading={false} error={null}
            videosFolders={['Gaming']} onSwitch={jest.fn()} onReviewMove={jest.fn()} onOpenRun={jest.fn()} savedHere={false}
            createSubfolder={jest.fn()} token="test-token" />
        </MemoryRouter>
      );

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(screen.getByRole('link', { name: 'Start using TV shows' })).toHaveAttribute('href', '/settings/library?start=tv');
      expect(screen.queryByRole('button', { name: 'Create TV shows folder' })).not.toBeInTheDocument();
      expect(screen.queryByText(YOUR_STEP)).not.toBeInTheDocument();
      expect(screen.queryByText(AFTER_CREATE)).not.toBeInTheDocument();
    });

    test('a create refused because the main folder is in use drops the step lines with the form', async () => {
      const user = userEvent.setup();
      render(
        <MemoryRouter>
          <ChannelTvSection channelName="Tech Channel" tv={{ ...videosTv, tvFolders: [] }} loading={false} error={null}
            videosFolders={['Gaming']} onSwitch={jest.fn()} onReviewMove={jest.fn()} onOpenRun={jest.fn()} savedHere={false}
            createSubfolder={jest.fn().mockRejectedValue(new SubfolderCreateError('In use.', 'MAIN_FOLDER_IN_USE'))} token="test-token" />
        </MemoryRouter>
      );

      await user.click(screen.getByRole('button', { name: 'TV show' }));
      expect(screen.getByText(AFTER_CREATE)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

      expect(await screen.findByRole('link', { name: 'Start using TV shows' })).toBeInTheDocument();
      expect(screen.queryByText(YOUR_STEP)).not.toBeInTheDocument();
      expect(screen.queryByText(AFTER_CREATE)).not.toBeInTheDocument();
    });

    test('an answer without mainFolderInUse keeps the form', async () => {
      const { user } = renderSection({ tv: { ...videosTv, tvFolders: [] } });

      await user.click(screen.getByRole('button', { name: 'TV show' }));

      expect(screen.getByRole('button', { name: 'Create TV shows folder' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Start using TV shows' })).not.toBeInTheDocument();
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
          onReviewMove: jest.fn(),
          onOpenRun: jest.fn(),
          savedHere: false,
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
