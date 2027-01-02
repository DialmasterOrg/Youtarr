import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import WebSocketContext from '../../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../../test-utils';
import ReorganizeDialog from '../ReorganizeDialog';
import { BLOCKED_RECHECK_MS } from '../hooks/useReorganizePreview';
import { TARGET_PREVIEW_DEBOUNCE_MS } from '../hooks/useMainFolderTarget';
import { WATCH_RESTORE_REFRESH_MS } from '../hooks/useReorganizeRun';
import type {
  ChannelReorganizePreview, MainFolderReorganizePreview, ReorganizeChange, ReorganizeRun, TitleShowsReorganizePreview,
} from '../../../../types/reorganize';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));
const mockCheckRefetch = jest.fn();
jest.mock('../../../../hooks/useLibraryCheck', () => ({
  useLibraryCheck: () => ({ data: null, loading: false, error: null, lastCheckedAt: null, refetch: mockCheckRefetch, applyPlexMapping: jest.fn() }),
}));

const axios = require('axios');

const CHANGE: ReorganizeChange = { kind: 'channel', channelId: 'UC1', layout: 'tv' };
const RESOLVED = { kind: 'channel' as const, channelId: 'UC1', subFolder: 'TV Shows' };
const PREVIEW: ChannelReorganizePreview = {
  kind: 'channel',
  label: 'Rick Astley',
  needed: true,
  change: RESOLVED,
  channel: {
    channelId: 'UC1',
    name: 'Rick Astley',
    from: { layout: 'videos', libraryFolder: 'Videos' },
    to: { layout: 'tv', libraryFolder: 'TV Shows' },
    show: { action: 'create', id: null, name: 'Rick Astley', libraryFolder: 'TV Shows', folderName: 'Rick Astley', from: null },
    showFolderMove: null,
  },
  totals: {
    videos: 2, toTv: 2, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0, moving: 2, unchanged: 0, problems: 0,
  },
  items: [],
  itemsMore: 0,
  problems: [],
  problemsMore: 0,
  watchState: [],
  blocked: null,
};
const BLOCKER = { reason: 'download-running', message: 'Wait for running and queued downloads to finish, then try again.' };
const RUN: ReorganizeRun = {
  id: 7, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'running', total: 2, moved: 0, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail: {}, watchState: [],
};

const mockPostRoutes = (start: () => Promise<unknown>, preview: unknown = PREVIEW) => {
  axios.post.mockImplementation((url: string) => (url === '/api/tv/reorganize/preview' ? Promise.resolve({ data: preview }) : start()));
};

function renderDialog(props: Partial<React.ComponentProps<typeof ReorganizeDialog>> = {}) {
  const socket = createMockWebSocketContext();
  const handlers = { onClose: jest.fn(), onStarted: jest.fn(), onFinished: jest.fn() };
  const element = (next: Partial<React.ComponentProps<typeof ReorganizeDialog>>) => (
    <WebSocketContext.Provider value={socket}>
      <ReorganizeDialog open token="token" change={CHANGE} {...handlers} {...next} />
    </WebSocketContext.Provider>
  );
  const view = render(element(props));
  const rerender = (next: Partial<React.ComponentProps<typeof ReorganizeDialog>>) => view.rerender(element(next));
  return { socket, rerender, ...handlers };
}

const MAIN_PREVIEW: MainFolderReorganizePreview = {
  kind: 'mainFolder',
  label: 'the main folder',
  needed: false,
  change: { kind: 'mainFolder', tvFolder: 'TV Shows' },
  totals: { directories: 0, videos: 0 },
  items: [],
  itemsMore: 0,
  problems: [],
  problemsMore: 0,
  watchState: [],
  blocked: null,
  videosFolders: ['Videos'],
  mainFolder: {
    target: 'Videos', targetExists: true, tvFolder: 'TV Shows', settings: { channels: 0, playlists: 0, isDefault: false },
    directories: [], rootFiles: 0, joins: [], stays: ['Stray'], staysMore: 0, totals: { directories: 0, videos: 0 },
  },
};
const finalMessage = (runId: number, fields: Record<string, unknown> = {}) => ({
  type: 'reorganizeProgress',
  payload: { runId, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'completed', total: 2, moved: 2, failed: 0, ...fields },
});

describe('ReorganizeDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: RUN });
  });

  test('reviews the change under its title, with the count to move on the apply button', async () => {
    mockPostRoutes(() => Promise.resolve({ data: { runId: 7 } }));
    renderDialog();

    expect(await screen.findByRole('button', { name: 'Move 2 videos' })).toBeEnabled();
    expect(screen.getByText('Move Rick Astley to TV show?')).toBeInTheDocument();
    expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize/preview', { change: CHANGE }, { headers: { 'x-access-token': 'token' } });
  });

  test('labels the button Switch when nothing has to move', async () => {
    mockPostRoutes(() => Promise.resolve({ data: { runId: 7 } }), { ...PREVIEW, needed: false });
    renderDialog();

    expect(await screen.findByRole('button', { name: 'Switch' })).toBeInTheDocument();
  });

  describe('a blocked preview', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.runOnlyPendingTimers();
      jest.useRealTimers();
    });

    test("disables the apply button and shows the blocker's message until a refetch finds none", async () => {
      axios.post
        .mockResolvedValueOnce({ data: { ...PREVIEW, blocked: BLOCKER } })
        .mockResolvedValueOnce({ data: PREVIEW });
      renderDialog();

      expect(await screen.findByText(BLOCKER.message)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Move 2 videos' })).toBeDisabled();

      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS); });

      await waitFor(() => expect(screen.getByRole('button', { name: 'Move 2 videos' })).toBeEnabled());
      expect(screen.queryByText(BLOCKER.message)).not.toBeInTheDocument();
    });

    test("shows a refused recheck's text in place of the old blocker", async () => {
      const refusal = '__TV Shows already exists. Choose another name for the TV shows folder.';
      axios.post
        .mockResolvedValueOnce({ data: { ...PREVIEW, blocked: BLOCKER } })
        .mockRejectedValueOnce({ response: { status: 400, data: { error: refusal } } });
      renderDialog();
      expect(await screen.findByText(BLOCKER.message)).toBeInTheDocument();

      await act(async () => { jest.advanceTimersByTime(BLOCKED_RECHECK_MS); });

      expect(await screen.findByText(refusal)).toBeInTheDocument();
      expect(screen.queryByText(BLOCKER.message)).not.toBeInTheDocument();
    });
  });

  test('apply runs beforeApply, then starts the resolved change, then reports the run and shows it', async () => {
    const calls: string[] = [];
    const beforeApply = jest.fn(async () => { calls.push('beforeApply'); });
    mockPostRoutes(() => {
      calls.push('start');
      return Promise.resolve({ data: { runId: 7 } });
    });
    const { onStarted } = renderDialog({ beforeApply });

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Move 2 videos' }));

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(7, RESOLVED));
    expect(calls).toEqual(['beforeApply', 'start']);
    expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize', { change: RESOLVED }, { headers: { 'x-access-token': 'token' } });
    expect(await screen.findByText('Moving 0 of 2 videos...')).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledWith('/api/tv/reorganize/runs/7', { headers: { 'x-access-token': 'token' } });
  });

  test('does not start when beforeApply rejects, and says why', async () => {
    const beforeApply = jest.fn().mockRejectedValue(new Error('Could not save the channel settings.'));
    mockPostRoutes(() => Promise.resolve({ data: { runId: 7 } }));
    const { onStarted } = renderDialog({ beforeApply });

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Move 2 videos' }));

    expect(await screen.findByText('Could not save the channel settings.')).toBeInTheDocument();
    expect(axios.post).not.toHaveBeenCalledWith('/api/tv/reorganize', expect.anything(), expect.anything());
    expect(onStarted).not.toHaveBeenCalled();
  });

  test("shows the server's refusal of the start and stays on the review", async () => {
    mockPostRoutes(() => Promise.reject({ response: { status: 409, data: { error: 'Downloads are being moved. Try again when that finishes.', code: 'moving-downloads' } } }));
    const { onStarted } = renderDialog();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Move 2 videos' }));

    expect(await screen.findByText('Downloads are being moved. Try again when that finishes.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move 2 videos' })).toBeInTheDocument();
    expect(onStarted).not.toHaveBeenCalled();
  });

  test('Cancel, the close button and Escape do nothing while the start request is in flight', async () => {
    let answerStart: (value: unknown) => void = () => {};
    mockPostRoutes(() => new Promise((resolve) => { answerStart = resolve; }));
    const { onClose } = renderDialog();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Move 2 videos' }));
    await waitFor(() => expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize', expect.anything(), expect.anything()));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { answerStart({ data: { runId: 7 } }); });
    expect(await screen.findByText('Moving 0 of 2 videos...')).toBeInTheDocument();
  });

  test('opens on a run without previewing anything', async () => {
    renderDialog({ change: null, initialRunId: 7 });

    expect(await screen.findByText('Moving 0 of 2 videos...')).toBeInTheDocument();
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('Escape during a run closes the dialog without any request', async () => {
    const { onClose } = renderDialog({ change: null, initialRunId: 7 });
    await screen.findByText('Moving 0 of 2 videos...');
    axios.get.mockClear();

    await userEvent.setup().keyboard('{Escape}');

    expect(onClose).toHaveBeenCalled();
    expect(axios.get).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('a retry switches the dialog to the new run', async () => {
    axios.get.mockImplementation((url: string) => Promise.resolve({
      data: url.endsWith('/7')
        ? { ...RUN, status: 'partial', moved: 1, failed: 1, failures: [{ youtubeId: 'a1', title: 'First', reason: 'Busy.' }] }
        : { ...RUN, id: 8, status: 'running', total: 1 },
    }));
    axios.post.mockResolvedValueOnce({ data: { runId: 8 } });
    renderDialog({ change: null, initialRunId: 7 });

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Retry' }));

    expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize/runs/7/retry', undefined, { headers: { 'x-access-token': 'token' } });
    expect(await screen.findByText('Moving 0 of 1 video...')).toBeInTheDocument();
  });

  test("shows a refused retry's text", async () => {
    axios.get.mockResolvedValue({ data: { ...RUN, status: 'partial', moved: 1, failed: 1 } });
    axios.post.mockRejectedValueOnce({ response: { status: 409, data: { error: 'Wait for running and queued downloads to finish, then try again.' } } });
    renderDialog({ change: null, initialRunId: 7 });

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Wait for running and queued downloads to finish, then try again.')).toBeInTheDocument();
  });

  test('reports a run that reaches a final status once', async () => {
    const { socket, onFinished } = renderDialog({ change: null, initialRunId: 7 });
    await screen.findByText('Moving 0 of 2 videos...');
    const done = { ...RUN, status: 'completed', moved: 2 };
    axios.get.mockResolvedValue({ data: done });

    act(() => deliverSocketMessage(socket, {
      type: 'reorganizeProgress',
      payload: { runId: 7, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'completed', total: 2, moved: 2, failed: 0 },
    }));

    expect(await screen.findByText('Youtarr moved 2 videos.')).toBeInTheDocument();
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledWith(done);
  });

  test('picks up the scans from the repeated final message, and still reports the run once', async () => {
    const { socket, onFinished } = renderDialog({ change: null, initialRunId: 7 });
    await screen.findByText('Moving 0 of 2 videos...');
    const done = { ...RUN, status: 'completed', moved: 2 };
    axios.get.mockResolvedValueOnce({ data: done });

    act(() => deliverSocketMessage(socket, finalMessage(7)));
    expect(await screen.findByText('Youtarr moved 2 videos.')).toBeInTheDocument();
    expect(screen.queryByText(/Youtarr asked/)).not.toBeInTheDocument();

    axios.get.mockResolvedValueOnce({ data: { ...done, detail: { scans: [{ serverType: 'jellyfin', ok: true, error: null }] } } });
    act(() => deliverSocketMessage(socket, finalMessage(7)));

    expect(await screen.findByText('Youtarr asked Jellyfin to scan.')).toBeInTheDocument();
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  test('closing and reopening for a new review shows no old run or preview and asks nothing about the old run', async () => {
    mockPostRoutes(() => Promise.resolve({ data: { runId: 7 } }));
    const { rerender } = renderDialog({ change: null, initialRunId: 7 });
    await screen.findByText('Moving 0 of 2 videos...');

    rerender({ open: false, change: null, initialRunId: 7 });
    axios.get.mockClear();
    axios.post.mockClear();
    rerender({ open: true, change: CHANGE, initialRunId: null });

    expect(screen.queryByText('Moving 0 of 2 videos...')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Move 2 videos' })).toBeInTheDocument();
    expect(axios.get).not.toHaveBeenCalledWith('/api/tv/reorganize/runs/7', expect.anything());
    expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize/preview', { change: CHANGE }, { headers: { 'x-access-token': 'token' } });
  });

  test('closing and reopening the same review starts from a fresh preview', async () => {
    mockPostRoutes(() => Promise.reject({ response: { status: 409, data: { error: 'Downloads are being moved. Try again when that finishes.' } } }));
    const { rerender } = renderDialog();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Move 2 videos' }));
    await screen.findByText('Downloads are being moved. Try again when that finishes.');

    rerender({ open: false });
    rerender({ open: true });

    expect(screen.queryByText('Downloads are being moved. Try again when that finishes.')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Move 2 videos' })).toBeInTheDocument();
  });

  test('a double click on apply runs beforeApply and the start once', async () => {
    let saved: () => void = () => {};
    const beforeApply = jest.fn(() => new Promise<void>((resolve) => { saved = resolve; }));
    mockPostRoutes(() => Promise.resolve({ data: { runId: 7 } }));
    const { onStarted } = renderDialog({ beforeApply });

    await userEvent.setup().dblClick(await screen.findByRole('button', { name: 'Move 2 videos' }));
    await act(async () => { saved(); });

    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(beforeApply).toHaveBeenCalledTimes(1);
    expect(axios.post.mock.calls.filter(([url]: [string]) => url === '/api/tv/reorganize')).toHaveLength(1);
  });

  test('a main folder change with nothing to move still moves, shows the run and reports its end', async () => {
    const mainRun = { ...RUN, id: 9, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'running', total: 0 };
    axios.get.mockResolvedValue({ data: mainRun });
    mockPostRoutes(() => Promise.resolve({ data: { runId: 9 } }), MAIN_PREVIEW);
    const { socket, onStarted, onFinished, onClose } = renderDialog({ change: { kind: 'mainFolder', tvFolder: 'TV Shows' } });

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Move and add __TV Shows' }));

    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(9, { kind: 'mainFolder', tvFolder: 'TV Shows' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByText('Moving folder 0 of 0...')).toBeInTheDocument();
    const done = {
      ...mainRun,
      status: 'completed',
      detail: {
        target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true, videos: 0,
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: '/yt', rootLibraries: [] }],
      },
    };
    axios.get.mockResolvedValue({ data: done });
    act(() => deliverSocketMessage(socket, finalMessage(9, { kind: 'mainFolder', scope: '', total: 0, moved: 0 })));
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith(done));
  });

  describe('the Videos folder name of a main folder move', () => {
    const MAIN_CHANGE: ReorganizeChange = { kind: 'mainFolder', tvFolder: 'TV Shows' };
    const MOVING: MainFolderReorganizePreview = { ...MAIN_PREVIEW, needed: true, totals: { directories: 2, videos: 33 } };
    const REFUSAL = "__TV already exists as a TV shows folder. A folder's type cannot be changed.";
    const previewCalls = () => axios.post.mock.calls.filter(([url]: [string]) => url === '/api/tv/reorganize/preview');
    const lastPreviewChange = () => previewCalls()[previewCalls().length - 1][1].change;

    // The preview answers for the target the request named: the plan moves into it, the change echoes it.
    const answerFor = (body: { change: { target?: string } }) => {
      const { target } = body.change;
      if (target === 'TV') return Promise.reject({ response: { status: 400, data: { error: REFUSAL } } });
      if (!target) return Promise.resolve({ data: MOVING });
      return Promise.resolve({ data: {
        ...MOVING, change: { ...MOVING.change, target }, mainFolder: { ...MOVING.mainFolder, target, targetExists: false },
      } });
    };

    beforeEach(() => {
      jest.useFakeTimers();
      axios.post.mockImplementation((url: string, body: { change: { target?: string } }) => (
        url === '/api/tv/reorganize/preview' ? answerFor(body) : Promise.resolve({ data: { runId: 9 } })
      ));
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    // The preview answers in a microtask: let it settle inside act.
    const settle = () => act(async () => { await Promise.resolve(); });
    const setup = async (change: ReorganizeChange = MAIN_CHANGE) => {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      const view = renderDialog({ change });
      await settle();
      return { user, ...view };
    };
    const waitOut = async () => {
      await act(async () => { jest.advanceTimersByTime(TARGET_PREVIEW_DEBOUNCE_MS); });
      await settle();
    };

    test("starts with the server's choice from the first preview, and says where the videos go", async () => {
      await setup();
      expect(await screen.findByLabelText('Videos folder name')).toHaveValue('Videos');
      expect(screen.getByText('Your videos move into __Videos.')).toBeInTheDocument();
      expect(previewCalls()).toHaveLength(1);
      expect(lastPreviewChange()).toEqual(MAIN_CHANGE);
    });

    test('a changed name re-reads the review after a pause, the move button disabled until then', async () => {
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'Media');

      expect(screen.getByText('Your videos move into __Media.')).toBeInTheDocument();
      expect(previewCalls()).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Move and add __TV Shows' })).toBeDisabled();

      await waitOut();

      await waitFor(() => expect(lastPreviewChange()).toEqual({ ...MAIN_CHANGE, target: 'Media' }));
      expect(previewCalls()).toHaveLength(2);
      expect(await screen.findByText('Youtarr creates __Media.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Move and add __TV Shows' })).toBeEnabled();
    });

    test("a refused name shows the server's sentence under the field and disables the move button", async () => {
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'TV');
      await waitOut();

      expect(await screen.findByText(REFUSAL)).toBeInTheDocument();
      expect(screen.getAllByText(REFUSAL)).toHaveLength(1);
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('button', { name: 'Move and add __TV Shows' })).toBeDisabled();
    });

    test('the move starts with the change the review showed, the name included', async () => {
      const { user, onStarted } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'Media');
      await waitOut();
      await screen.findByText('Youtarr creates __Media.');

      await user.click(screen.getByRole('button', { name: 'Move and add __TV Shows' }));

      await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
        '/api/tv/reorganize', { change: { ...MAIN_CHANGE, target: 'Media' } }, { headers: { 'x-access-token': 'token' } },
      ));
      expect(onStarted).toHaveBeenCalledWith(9, { ...MAIN_CHANGE, target: 'Media' });
    });

    test("the server's own choice, typed back or emptied, sends no target", async () => {
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'Media');
      await waitOut();
      await screen.findByText('Youtarr creates __Media.');

      await user.clear(field);
      await user.type(field, 'Videos');
      await waitOut();
      await waitFor(() => expect(lastPreviewChange()).toEqual(MAIN_CHANGE));

      await user.clear(field);
      await waitOut();
      expect(lastPreviewChange()).toEqual(MAIN_CHANGE);
      expect(screen.getByText('Your videos move into __Videos.')).toBeInTheDocument();
    });

    // A preview request held open until the test answers it.
    const deferred = () => {
      let answer: (value: unknown) => void = () => undefined;
      const promise = new Promise((resolve) => { answer = resolve; });
      return { promise, answer };
    };
    const planFor = (target: string) => ({
      data: { ...MOVING, change: { ...MOVING.change, target }, mainFolder: { ...MOVING.mainFolder, target, targetExists: false } },
    });
    const routeWith = (byTarget: Record<string, () => Promise<unknown>>) => {
      axios.post.mockImplementation((url: string, body: { change: { target?: string } }) => {
        if (url !== '/api/tv/reorganize/preview') return Promise.resolve({ data: { runId: 9 } });
        const answer = body.change.target ? byTarget[body.change.target] : undefined;
        return answer ? answer() : answerFor(body);
      });
    };
    const startCalls = () => axios.post.mock.calls.filter(([url]: [string]) => url === '/api/tv/reorganize');

    test('the move button stays disabled from the moment typing rests until the preview for that name answers', async () => {
      const media = deferred();
      routeWith({ Media: () => media.promise });
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'Media');
      // Watched across the rest: an enabled button for even one commit (before the effect marks it loading) could start
      // the move with the earlier name's preview.
      const button = screen.getByRole('button', { name: 'Move and add __TV Shows' });
      const seen: MutationRecord[] = [];
      const observer = new MutationObserver((list) => { seen.push(...list); });
      observer.observe(button, { attributes: true, attributeFilter: ['disabled'] });
      await waitOut();
      seen.push(...observer.takeRecords());
      observer.disconnect();
      expect(seen).toHaveLength(0);

      expect(button).toBeDisabled();
      // The review for the earlier name stays on screen meanwhile.
      expect(screen.getByText('__Videos already exists; folders are merged into it and nothing is overwritten.')).toBeInTheDocument();

      await act(async () => { media.answer(planFor('Media')); });
      await settle();

      expect(await screen.findByText('Youtarr creates __Media.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Move and add __TV Shows' })).toBeEnabled();
      expect(startCalls()).toHaveLength(0);
    });

    test("an older name's answer arriving after a newer request is never shown nor sent", async () => {
      const media = deferred();
      routeWith({ Media: () => media.promise });
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'Media');
      await waitOut();
      await user.clear(field);
      await user.type(field, 'Music');
      await waitOut();
      expect(await screen.findByText('Youtarr creates __Music.')).toBeInTheDocument();

      await act(async () => { media.answer(planFor('Media')); });
      await settle();

      expect(screen.queryByText('Youtarr creates __Media.')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Move and add __TV Shows' }));
      await waitFor(() => expect(startCalls()).toHaveLength(1));
      expect(startCalls()[0][1]).toEqual({ change: { ...MAIN_CHANGE, target: 'Music' } });
    });

    test("the move sends the preview's echoed change, in the server's spelling, and the helper names that spelling", async () => {
      routeWith({ kids: () => Promise.resolve(planFor('Kids')) });
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'kids');
      await waitOut();

      expect(await screen.findByText('Your videos move into __Kids.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Move and add __TV Shows' }));
      await waitFor(() => expect(startCalls()).toHaveLength(1));
      expect(startCalls()[0][1]).toEqual({ change: { ...MAIN_CHANGE, target: 'Kids' } });
    });

    test("a move without a TV shows folder starts with the server's echo, tvFolder null included", async () => {
      axios.post.mockImplementation((url: string) => (url === '/api/tv/reorganize/preview'
        ? Promise.resolve({ data: { ...MOVING, change: { kind: 'mainFolder', tvFolder: null }, mainFolder: { ...MOVING.mainFolder, tvFolder: null } } })
        : Promise.resolve({ data: { runId: 9 } })));
      const { user } = await setup({ kind: 'mainFolder' });

      await user.click(await screen.findByRole('button', { name: 'Move 33 videos' }));

      await waitFor(() => expect(startCalls()).toHaveLength(1));
      expect(startCalls()[0][1]).toEqual({ change: { kind: 'mainFolder', tvFolder: null } });
    });

    test("typing the server's choice in another case names the server's spelling", async () => {
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'videos');
      await waitOut();
      expect(screen.getByText('Your videos move into __Videos.')).toBeInTheDocument();
    });

    test('a refusal never comes back under a new name when typing rests, not even for one commit', async () => {
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'TV');
      await waitOut();
      expect(await screen.findByText(REFUSAL)).toBeInTheDocument();
      await user.type(field, 'x');
      expect(field).toHaveAttribute('aria-invalid', 'false');

      const seen: MutationRecord[] = [];
      const observer = new MutationObserver((list) => { seen.push(...list); });
      observer.observe(field, { attributes: true, attributeFilter: ['aria-invalid'] });
      await waitOut();
      seen.push(...observer.takeRecords());
      observer.disconnect();

      expect(seen).toHaveLength(0);
      expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument();
    });

    test('while typing has not rested, no refusal shows, under the field or above the review', async () => {
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'TV');
      await waitOut();
      expect(await screen.findByText(REFUSAL)).toBeInTheDocument();

      await user.type(field, 'x');

      expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(field).toHaveAttribute('aria-invalid', 'false');
    });

    test('a failure other than a 400 shows in the review alert, not under the field', async () => {
      routeWith({ Media: () => Promise.reject({ response: { status: 500, data: { error: 'Server trouble.' } } }) });
      const { user } = await setup();
      const field = await screen.findByLabelText('Videos folder name');
      await user.clear(field);
      await user.type(field, 'Media');
      await waitOut();

      expect(await screen.findByRole('alert')).toHaveTextContent('Server trouble.');
      expect(screen.getAllByText('Server trouble.')).toHaveLength(1);
      expect(field).toHaveAttribute('aria-invalid', 'false');
    });

    test('without a TV shows folder the button counts the videos', async () => {
      axios.post.mockImplementation((url: string) => (url === '/api/tv/reorganize/preview'
        ? Promise.resolve({ data: { ...MOVING, change: { kind: 'mainFolder', tvFolder: null }, mainFolder: { ...MOVING.mainFolder, tvFolder: null } } })
        : Promise.resolve({ data: { runId: 9 } })));
      await setup({ kind: 'mainFolder' });
      expect(await screen.findByRole('button', { name: 'Move 33 videos' })).toBeEnabled();
    });

    test('without a TV shows folder and nothing to move, the move button stays disabled', async () => {
      axios.post.mockImplementation((url: string) => (url === '/api/tv/reorganize/preview'
        ? Promise.resolve({ data: { ...MAIN_PREVIEW, change: { kind: 'mainFolder', tvFolder: null }, mainFolder: { ...MAIN_PREVIEW.mainFolder, tvFolder: null } } })
        : Promise.resolve({ data: { runId: 9 } })));
      await setup({ kind: 'mainFolder' });
      expect(await screen.findByRole('button', { name: 'Switch to __Videos' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: /^Move 0/ })).not.toBeInTheDocument();
    });

    test.each([
      ['it is the default folder', { channels: 0, playlists: 0, isDefault: true }],
      ['channels save to it', { channels: 2, playlists: 0, isDefault: false }],
      ['playlists save to it', { channels: 0, playlists: 1, isDefault: false }],
    ])('without a TV shows folder and no video to move, the switch starts while %s', async (_label, settings) => {
      axios.post.mockImplementation((url: string) => (url === '/api/tv/reorganize/preview'
        ? Promise.resolve({ data: {
          ...MAIN_PREVIEW, change: { kind: 'mainFolder', tvFolder: null }, mainFolder: { ...MAIN_PREVIEW.mainFolder, tvFolder: null, settings },
        } })
        : Promise.resolve({ data: { runId: 9 } })));
      await setup({ kind: 'mainFolder' });
      expect(await screen.findByRole('button', { name: 'Switch to __Videos' })).toBeEnabled();
    });
  });

  describe('Check again in a main folder move result', () => {
    const EDIT = {
      serverType: 'jellyfin' as const, serverName: 'Jellyfin', downloadsPath: 'Q:\\Y', libraryId: '1', libraryName: 'Youtarr',
      location: 'Q:\\Y', state: 'todo' as const, videosFolders: ['Videos', 'Kids'],
    };
    const resultWith = (state: 'todo' | 'done') => ({
      ...RUN, id: 9, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1,
      detail: {
        target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true, videos: 3,
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: 'Q:\\Y', rootLibraries: [] }],
      },
      libraryEdits: [{ ...EDIT, state }],
    });
    const HINT = 'If videos do not show up in Jellyfin afterwards: go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.';

    test('asks the server of an edit that turned Done to scan, once, and says so under the edit', async () => {
      axios.get.mockResolvedValue({ data: resultWith('todo') });
      axios.post.mockResolvedValue({ data: { serverType: 'jellyfin', ok: true, error: null } });
      renderDialog({ change: null, initialRunId: 9 });
      expect(await screen.findByText(HINT)).toBeInTheDocument();

      axios.get.mockResolvedValue({ data: resultWith('done') });
      await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }));

      const edits = screen.getByRole('list', { name: 'Library edits' });
      expect(await within(edits).findByText('Youtarr asked Jellyfin to scan. If videos do not show up: '
        + 'go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.')).toBeInTheDocument();
      expect(within(edits).queryByText(HINT)).not.toBeInTheDocument();
      expect(axios.post).toHaveBeenCalledTimes(1);
      expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'jellyfin', folders: ['Videos', 'Kids'] },
        { headers: { 'x-access-token': 'token' } });

      await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }));
      await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(3));
      expect(axios.post).toHaveBeenCalledTimes(1);
    });

    test('asks nothing for an edit that was Done already', async () => {
      axios.get.mockResolvedValue({ data: resultWith('done') });
      renderDialog({ change: null, initialRunId: 9 });
      await screen.findByText('Done');

      await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }));
      await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));

      expect(axios.post).not.toHaveBeenCalled();
      expect(screen.getByText(HINT)).toBeInTheDocument();
    });
  });

  describe('a main folder move opened on its run (View the last move)', () => {
    const EDIT = {
      serverType: 'jellyfin' as const, serverName: 'Jellyfin', downloadsPath: 'Q:\\Y', libraryId: '1', libraryName: 'Youtarr',
      location: 'Q:\\Y', state: 'todo' as const, videosFolders: ['Videos'],
    };
    const mainRunOf = (status: ReorganizeRun['status'], detail: Record<string, unknown> = {}) => ({
      ...RUN, id: 9, kind: 'mainFolder', scope: '', label: 'the main folder', status, total: 2, moved: status === 'failed' ? 0 : 2,
      failed: status === 'completed' ? 0 : 1,
      detail: {
        target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true, videos: 3,
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: 'Q:\\Y', rootLibraries: [] }], ...detail,
      },
      libraryEdits: [EDIT],
    });

    test.each([
      ['completed', 'Videos moved out of the main folder'],
      ['partial', 'Move of the main folder'],
      ['failed', 'Move of the main folder'],
    ] as const)('a %s run shows its title and its steps by server, with live states', async (status, title) => {
      axios.get.mockResolvedValue({ data: mainRunOf(status) });
      renderDialog({ change: null, initialRunId: 9 });

      expect(await screen.findByRole('heading', { name: '1. Re-point your existing library' })).toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
      expect(screen.getByText('Two things to do on Jellyfin. Youtarr cannot change your libraries for you.')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '2. Add a TV shows library' })).toBeInTheDocument();
      expect(screen.getByText('To do')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Full Jellyfin guide' })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
    });

    test('a run without a TV shows folder shows no steps', async () => {
      axios.get.mockResolvedValue({ data: { ...mainRunOf('completed', { tvFolder: null, tvFolderCreated: false }), libraryEdits: [] } });
      renderDialog({ change: null, initialRunId: 9 });

      expect(await screen.findByRole('dialog', { name: 'Videos moved out of the main folder' })).toBeInTheDocument();
      expect(screen.queryByText('Your steps')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
    });

    test('Check again reads the run and the TV shows folder\'s libraries again', async () => {
      axios.get.mockResolvedValue({ data: mainRunOf('completed') });
      renderDialog({ change: null, initialRunId: 9 });
      await screen.findByText('To do');

      await userEvent.setup().click(screen.getByRole('button', { name: 'Check again' }));

      await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(2));
      expect(mockCheckRefetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('a watch state restore still waiting in the result', () => {
    const waiting = { serverType: 'jellyfin', held: 2, restored: 0, pending: 2, unchanged: 0 };
    const EDIT = {
      serverType: 'jellyfin' as const, serverName: 'Jellyfin', downloadsPath: 'Q:\\Y', libraryId: '1', libraryName: 'Youtarr',
      location: 'Q:\\Y', state: 'todo' as const, videosFolders: ['Videos', 'Kids'],
    };
    const mainResult = (state: 'todo' | 'done') => ({
      ...RUN, id: 9, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1,
      detail: {
        target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true, videos: 3,
        servers: [{ serverType: 'jellyfin', name: 'Jellyfin', downloadsPath: 'Q:\\Y', rootLibraries: [] }],
      },
      libraryEdits: [{ ...EDIT, state }],
      watchState: [waiting],
    });
    const runReads = (id: number) => axios.get.mock.calls.filter(([url]: [string]) => url === `/api/tv/reorganize/runs/${id}`).length;
    const scanRequests = () => axios.post.mock.calls.filter(([url]: [string]) => url === '/api/library-folders/scan').length;

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(async () => {
      await act(async () => { jest.runOnlyPendingTimers(); });
      jest.useRealTimers();
    });

    test('reads a finished channel run again after 30 seconds', async () => {
      axios.get.mockResolvedValue({ data: { ...RUN, status: 'completed', moved: 2, watchState: [waiting] } });
      renderDialog({ change: null, initialRunId: 7 });
      expect(await screen.findByText('Youtarr moved 2 videos.')).toBeInTheDocument();
      expect(runReads(7)).toBe(1);

      await act(async () => { jest.advanceTimersByTime(WATCH_RESTORE_REFRESH_MS); });

      expect(runReads(7)).toBe(2);
    });

    test('leaves a library edit To do for Check again, which then asks the server to scan once', async () => {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      axios.get.mockResolvedValue({ data: mainResult('todo') });
      axios.post.mockResolvedValue({ data: { serverType: 'jellyfin', ok: true, error: null } });
      renderDialog({ change: null, initialRunId: 9 });
      expect(await screen.findByText('To do')).toBeInTheDocument();

      // The user edits the library on the server; more than 30 seconds pass before they press Check again.
      axios.get.mockResolvedValue({ data: mainResult('done') });
      await act(async () => { jest.advanceTimersByTime(WATCH_RESTORE_REFRESH_MS); });
      expect(runReads(9)).toBe(1);
      expect(screen.getByText('To do')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Check again' }));

      await waitFor(() => expect(scanRequests()).toBe(1));
      expect(await screen.findByText('Youtarr asked Jellyfin to scan. If videos do not show up: '
        + 'go to Dashboard > Libraries, open the library\'s menu (the three dots) and choose Scan library.')).toBeInTheDocument();
      expect(scanRequests()).toBe(1);
    });
  });

  test('hands where focus goes once it has closed to the dialog', async () => {
    const onCloseAutoFocus = jest.fn();
    const { rerender } = renderDialog({ change: null, initialRunId: 7, onCloseAutoFocus });
    await screen.findByText('Moving 0 of 2 videos...');

    rerender({ open: false, change: null, initialRunId: 7, onCloseAutoFocus });

    await waitFor(() => expect(onCloseAutoFocus).toHaveBeenCalledTimes(1));
  });

  describe("a change to a channel's shows", () => {
    const DRAFT = {
      name: 'Recaps', patterns: [{ text: 'Recap {episode}', kind: 'simple' as const, seasonSource: 'fixed' as const, seasonFixed: 1, episodeSource: 'title' as const }],
    };
    const TITLE_CHANGE: ReorganizeChange = { kind: 'titleShows', channelId: 'UC2', shows: [DRAFT] };
    const TV = { layout: 'tv' as const, libraryFolder: 'TV Shows' };
    const TITLE_PREVIEW: TitleShowsReorganizePreview = {
      kind: 'titleShows',
      label: 'Hermitcraft',
      needed: true,
      change: { kind: 'titleShows', channelId: 'UC2', shows: [DRAFT], overrides: [] },
      channel: { channelId: 'UC2', name: 'Hermitcraft', from: TV, to: TV },
      shows: [{ key: 'new:0', name: 'Recaps', folderName: 'Recaps', action: 'create', items: 2 }],
      totals: {
        videos: 6, toTv: 2, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0, toShows: 2, duplicates: 0,
        moving: 2, unchanged: 4, problems: 0,
      },
      items: [],
      itemsMore: 0,
      problems: [],
      problemsMore: 0,
      watchState: [],
      blocked: null,
    };
    const TITLE_RUN = { ...RUN, id: 11, kind: 'titleShows', scope: 'UC2', label: 'Hermitcraft' };

    test('reviews under its own title, then starts the change the review showed and follows the run', async () => {
      axios.get.mockResolvedValue({ data: TITLE_RUN });
      mockPostRoutes(() => Promise.resolve({ data: { runId: 11 } }), TITLE_PREVIEW);
      const { onStarted, onClose } = renderDialog({ change: TITLE_CHANGE });

      expect(await screen.findByText("Move Hermitcraft's videos to match its shows?")).toBeInTheDocument();
      await userEvent.setup().click(screen.getByRole('button', { name: 'Move 2 videos' }));

      await waitFor(() => expect(onStarted).toHaveBeenCalledWith(11, TITLE_PREVIEW.change));
      expect(axios.post).toHaveBeenCalledWith('/api/tv/reorganize', { change: TITLE_PREVIEW.change }, { headers: { 'x-access-token': 'token' } });
      expect(await screen.findByText('Moving 0 of 2 videos...')).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    test('still starts when no video can move, since the move is what saves the shows, and says they are saved', async () => {
      axios.get.mockResolvedValue({ data: { ...TITLE_RUN, status: 'completed', total: 0, moved: 0, failed: 0 } });
      mockPostRoutes(() => Promise.resolve({ data: { runId: 11 } }), {
        ...TITLE_PREVIEW,
        shows: [{ ...TITLE_PREVIEW.shows[0], items: 0 }],
        totals: { ...TITLE_PREVIEW.totals, toTv: 0, toShows: 0, moving: 0, problems: 1 },
        problems: [{ youtubeId: 'm1', title: 'Lost', problem: 'missing', detail: null }],
      });
      const { onStarted, onClose } = renderDialog({ change: TITLE_CHANGE });

      const apply = await screen.findByRole('button', { name: 'Save the shows' });
      expect(apply).toBeEnabled();
      await userEvent.setup().click(apply);

      await waitFor(() => expect(onStarted).toHaveBeenCalledWith(11, TITLE_PREVIEW.change));
      expect(await screen.findByText('The shows are saved. No video moved.')).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  test('a channel change with nothing to move saves the switch and closes', async () => {
    mockPostRoutes(() => Promise.resolve({ data: { runId: 7 } }), { ...PREVIEW, needed: false });
    const { onStarted, onClose } = renderDialog();

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Switch' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onStarted).toHaveBeenCalledWith(7, RESOLVED);
  });
});
