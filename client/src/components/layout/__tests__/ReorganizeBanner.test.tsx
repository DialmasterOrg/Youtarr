import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import WebSocketContext from '../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../test-utils';
import { CONFIG_PATCHED_EVENT } from '../../../hooks/useConfig';
import { ReorganizeBanner } from '../ReorganizeBanner';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('../../shared/Reorganize/ReorganizeDialog', () => ({
  __esModule: true,
  default: function MockReorganizeDialog({ open, initialRunId }: { open: boolean; initialRunId?: number | null }) {
    const React = require('react');
    return open ? React.createElement('div', { 'data-testid': 'reorganize-dialog' }, `run ${initialRunId}`) : null;
  },
}));

const axios = require('axios');

const progress = (fields: Record<string, unknown> = {}) => ({
  type: 'reorganizeProgress',
  payload: { runId: 5, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'running', total: 10, moved: 3, failed: 1, ...fields },
});

function setup() {
  const socket = createMockWebSocketContext();
  render(
    <WebSocketContext.Provider value={socket}>
      <ReorganizeBanner token="token" />
    </WebSocketContext.Provider>
  );
  return { socket, user: userEvent.setup() };
}

const SERVER_CONFIG = { defaultSubfolder: 'Videos', preferredResolution: '1080', libraryFolders: { hasTvFolders: true } };

describe('ReorganizeBanner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    axios.get.mockResolvedValue({ data: SERVER_CONFIG });
  });

  describe('the settings after a main folder move', () => {
    const main = { kind: 'mainFolder', scope: '', label: 'the main folder' };
    let patches: unknown[];
    const onPatch = (event: Event) => patches.push((event as CustomEvent).detail);

    beforeEach(() => {
      patches = [];
      window.addEventListener(CONFIG_PATCHED_EVENT, onPatch);
    });

    afterEach(() => {
      window.removeEventListener(CONFIG_PATCHED_EVENT, onPatch);
    });

    test("hands the open settings the server's default folder and TV shows folder state once the move ends", async () => {
      const { socket } = setup();
      act(() => deliverSocketMessage(socket, progress({ ...main, total: 2, moved: 1, failed: 0 })));
      expect(axios.get).not.toHaveBeenCalled();

      act(() => deliverSocketMessage(socket, progress({ ...main, status: 'completed', total: 2, moved: 2, failed: 0 })));

      await waitFor(() => expect(patches).toEqual([{ defaultSubfolder: 'Videos', libraryFolders: { hasTvFolders: true } }]));
      expect(axios.get).toHaveBeenCalledWith('/getconfig', { headers: { 'x-access-token': 'token' } });
    });

    test('asks once per final message of a main folder move, and never for a channel move', async () => {
      const { socket } = setup();
      act(() => deliverSocketMessage(socket, progress({ status: 'completed', moved: 10, failed: 0 })));
      act(() => deliverSocketMessage(socket, progress({ ...main, runId: 6, status: 'partial', total: 2, moved: 1, failed: 1 })));
      await waitFor(() => expect(axios.get).toHaveBeenCalledTimes(1));

      // The final message comes again once the scans are stored.
      act(() => deliverSocketMessage(socket, progress({ ...main, runId: 6, status: 'partial', total: 2, moved: 1, failed: 1 })));

      await waitFor(() => expect(patches).toHaveLength(2));
      expect(axios.get).toHaveBeenCalledTimes(2);
    });
  });

  test('shows nothing and asks nothing without a message', () => {
    setup();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(axios.get).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('shows the moving line while a move runs, and View opens it', async () => {
    const { socket, user } = setup();

    act(() => deliverSocketMessage(socket, progress()));

    expect(screen.getByText('Moving videos: 4 of 10')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View' }));
    expect(screen.getByTestId('reorganize-dialog')).toHaveTextContent('run 5');
  });

  test('after a partial end shows what did not move until closed', async () => {
    const { socket, user } = setup();
    act(() => deliverSocketMessage(socket, progress()));

    act(() => deliverSocketMessage(socket, progress({ status: 'partial', moved: 8, failed: 2 })));

    expect(screen.getByText('2 videos not moved yet')).toBeInTheDocument();
    expect(screen.queryByText(/Moving videos/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('2 videos not moved yet')).not.toBeInTheDocument();
  });

  test("a repeat of a closed run's final message does not bring the line back", async () => {
    const { socket, user } = setup();
    act(() => deliverSocketMessage(socket, progress({ status: 'partial', moved: 8, failed: 2 })));
    await user.click(screen.getByRole('button', { name: 'Close' }));

    act(() => deliverSocketMessage(socket, progress({ status: 'partial', moved: 8, failed: 2 })));

    expect(screen.queryByText('2 videos not moved yet')).not.toBeInTheDocument();
  });

  test('counts folders for a main folder move', async () => {
    const { socket, user } = setup();
    const main = { kind: 'mainFolder', scope: '', label: 'the main folder' };

    act(() => deliverSocketMessage(socket, progress({ ...main, total: 6, moved: 2, failed: 0 })));
    expect(screen.getByText('Moving folders: 2 of 6')).toBeInTheDocument();

    act(() => deliverSocketMessage(socket, progress({ ...main, status: 'partial', total: 6, moved: 5, failed: 1 })));
    expect(screen.getByText('1 folder not moved yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('1 folder not moved yet')).not.toBeInTheDocument();
  });

  test('shows nothing after a complete end', () => {
    const { socket } = setup();
    act(() => deliverSocketMessage(socket, progress()));

    act(() => deliverSocketMessage(socket, progress({ status: 'completed', moved: 10, failed: 0 })));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('a new move shows again after an earlier one was closed', async () => {
    const { socket, user } = setup();
    act(() => deliverSocketMessage(socket, progress({ status: 'failed', moved: 0, failed: 10 })));
    await user.click(screen.getByRole('button', { name: 'Close' }));

    act(() => deliverSocketMessage(socket, progress({ runId: 6, moved: 0, failed: 0 })));

    expect(screen.getByText('Moving videos: 0 of 10')).toBeInTheDocument();
  });
});
