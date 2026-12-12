import React from 'react';
import { act, renderHook } from '@testing-library/react';
import WebSocketContext from '../../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../../test-utils';
import type { ReorganizeRun } from '../../../../types/reorganize';
import { useMoveDialog } from '../useMoveDialog';

const mainRun = (detail: ReorganizeRun['detail']): ReorganizeRun => ({
  id: 3, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail,
});
const CREATED = mainRun({ target: 'Videos', tvFolder: 'Shows', tvFolderCreated: true });
const NOT_CREATED = mainRun({ target: 'Videos', tvFolder: null, tvFolderCreated: false });

function renderMoveDialog() {
  const socket = createMockWebSocketContext();
  const select = jest.fn();
  const onServersStep = jest.fn();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <WebSocketContext.Provider value={socket}>{children}</WebSocketContext.Provider>
  );
  const view = renderHook(() => useMoveDialog({ select, onServersStep }), { wrapper });
  const dialog = () => {
    const current = view.result.current.dialog;
    if (!current) throw new Error('no move dialog');
    return current;
  };
  return { ...view, socket, select, onServersStep, dialog };
}

describe('useMoveDialog', () => {
  test('a main folder move without a TV shows folder sends no tvFolder', () => {
    const { result } = renderMoveDialog();
    act(() => result.current.reviewMainFolderMove(null));
    expect(result.current.dialog?.change).toEqual({ kind: 'mainFolder' });
    act(() => result.current.reviewMainFolderMove('Shows'));
    expect(result.current.dialog?.change).toEqual({ kind: 'mainFolder', tvFolder: 'Shows' });
  });

  test('a move that created the TV shows folder selects it and hands its media server step over when the dialog closes', () => {
    const { result, dialog, select, onServersStep } = renderMoveDialog();
    act(() => result.current.reviewMainFolderMove('Shows'));
    act(() => dialog().onFinished(CREATED));

    expect(select).toHaveBeenCalledWith('Shows');
    expect(onServersStep).not.toHaveBeenCalled();

    act(() => dialog().onClose());

    expect(onServersStep).toHaveBeenCalledWith('Shows');
    expect(result.current.dialog).toBeNull();
  });

  test('a partial move that still created the TV shows folder selects it and hands its step over too', () => {
    const { result, dialog, select, onServersStep } = renderMoveDialog();
    act(() => result.current.reviewMainFolderMove('Shows'));
    act(() => dialog().onFinished({ ...CREATED, status: 'partial', moved: 1, failed: 1, total: 2 }));
    act(() => dialog().onClose());

    expect(select).toHaveBeenCalledWith('Shows');
    expect(onServersStep).toHaveBeenCalledWith('Shows');
  });

  test('the created folder is forgotten after the hand-over: a later move dialog closes without one', () => {
    const { result, dialog, onServersStep } = renderMoveDialog();
    act(() => result.current.reviewMainFolderMove('Shows'));
    act(() => dialog().onFinished(CREATED));
    act(() => dialog().onClose());
    act(() => result.current.openRun(5));
    act(() => dialog().onClose());

    expect(onServersStep).toHaveBeenCalledTimes(1);
  });

  test('a caller that shows the step itself gets the folder, and nothing is handed over', () => {
    const { result, dialog, select, onServersStep } = renderMoveDialog();
    const onTvFolderCreated = jest.fn();
    act(() => result.current.reviewMainFolderMove('Shows', { onTvFolderCreated }));
    act(() => dialog().onFinished(CREATED));
    act(() => dialog().onClose());

    expect(select).toHaveBeenCalledWith('Shows');
    expect(onTvFolderCreated).toHaveBeenCalledWith('Shows');
    expect(onServersStep).not.toHaveBeenCalled();
  });

  test('a move that created no TV shows folder selects and hands over nothing, and still tells the caller', () => {
    const { result, dialog, select, onServersStep } = renderMoveDialog();
    const onFinished = jest.fn();
    act(() => result.current.reviewMainFolderMove(null, { onFinished }));
    act(() => dialog().onFinished(NOT_CREATED));
    act(() => dialog().onClose());

    expect(onFinished).toHaveBeenCalledWith(NOT_CREATED);
    expect(select).not.toHaveBeenCalled();
    expect(onServersStep).not.toHaveBeenCalled();
  });

  test('closing while the move it started runs tells the caller; closing before it started does not', () => {
    const { result, dialog } = renderMoveDialog();
    const onClosedWhileRunning = jest.fn();
    act(() => result.current.reviewMainFolderMove('Shows', { onClosedWhileRunning }));
    act(() => dialog().onClose());
    expect(onClosedWhileRunning).not.toHaveBeenCalled();

    act(() => result.current.reviewMainFolderMove('Shows', { onClosedWhileRunning }));
    act(() => dialog().onStarted());
    act(() => dialog().onClose());
    expect(onClosedWhileRunning).toHaveBeenCalledTimes(1);
  });

  test('a Retry of the finished move running when the dialog closes tells the caller', () => {
    const { result, dialog, socket } = renderMoveDialog();
    const onClosedWhileRunning = jest.fn();
    act(() => result.current.reviewMainFolderMove('Shows', { onClosedWhileRunning }));
    act(() => dialog().onStarted());
    act(() => dialog().onFinished(CREATED));
    act(() => deliverSocketMessage(socket, {
      type: 'reorganizeProgress',
      payload: { runId: 4, kind: 'mainFolder', scope: '', label: 'x', status: 'running', total: 2, moved: 0, failed: 0 },
    }));
    act(() => dialog().onClose());
    expect(onClosedWhileRunning).toHaveBeenCalledTimes(1);
  });

  test('a reviewed move that finishes reloads the folders; one only viewed does not', () => {
    const reloaded = jest.fn();
    window.addEventListener('library-folders-updated', reloaded);
    const { result, dialog } = renderMoveDialog();
    act(() => result.current.openRun(5));
    act(() => dialog().onFinished(CREATED));
    expect(reloaded).not.toHaveBeenCalled();
    act(() => dialog().onClose());

    act(() => result.current.reviewMainFolderMove('Shows'));
    act(() => dialog().onFinished(CREATED));
    expect(reloaded).toHaveBeenCalledTimes(1);
    window.removeEventListener('library-folders-updated', reloaded);
  });
});
