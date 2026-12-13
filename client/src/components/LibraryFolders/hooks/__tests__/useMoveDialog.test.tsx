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
  const focusPage = jest.fn();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <WebSocketContext.Provider value={socket}>{children}</WebSocketContext.Provider>
  );
  const view = renderHook(() => useMoveDialog({ select, focusPage }), { wrapper });
  const dialog = () => {
    const current = view.result.current.dialog;
    if (!current) throw new Error('no move dialog');
    return current;
  };
  return { ...view, socket, select, focusPage, dialog };
}

describe('useMoveDialog', () => {
  test('a main folder move without a TV shows folder sends no tvFolder', () => {
    const { result } = renderMoveDialog();
    act(() => result.current.reviewMainFolderMove(null));
    expect(result.current.dialog?.change).toEqual({ kind: 'mainFolder' });
    act(() => result.current.reviewMainFolderMove('Shows'));
    expect(result.current.dialog?.change).toEqual({ kind: 'mainFolder', tvFolder: 'Shows' });
  });

  test('a move that created the TV shows folder selects it, and closing the move dialog opens nothing after it', () => {
    const { result, dialog, select } = renderMoveDialog();
    act(() => result.current.reviewMainFolderMove('Shows'));
    act(() => dialog().onFinished(CREATED));

    expect(select).toHaveBeenCalledWith('Shows');

    act(() => dialog().onClose());

    expect(result.current.dialog).toBeNull();
  });

  test('a partial move that still created the TV shows folder selects it too', () => {
    const { result, dialog, select } = renderMoveDialog();
    act(() => result.current.reviewMainFolderMove('Shows'));
    act(() => dialog().onFinished({ ...CREATED, status: 'partial', moved: 1, failed: 1, total: 2 }));

    expect(select).toHaveBeenCalledWith('Shows');
  });

  test('a move that created no TV shows folder selects nothing, and still tells the caller', () => {
    const { result, dialog, select } = renderMoveDialog();
    const onFinished = jest.fn();
    act(() => result.current.reviewMainFolderMove(null, { onFinished }));
    act(() => dialog().onFinished(NOT_CREATED));
    act(() => dialog().onClose());

    expect(onFinished).toHaveBeenCalledWith(NOT_CREATED);
    expect(select).not.toHaveBeenCalled();
  });

  test('the caller hears when the move starts, so the dialog it came from can close; a cancelled review tells it nothing', () => {
    const { result, dialog } = renderMoveDialog();
    const onStarted = jest.fn();
    act(() => result.current.reviewMainFolderMove('Shows', { onStarted }));
    act(() => dialog().onClose());
    expect(onStarted).not.toHaveBeenCalled();

    act(() => result.current.reviewMainFolderMove('Shows', { onStarted }));
    act(() => dialog().onStarted());
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(result.current.dialog).not.toBeNull();
  });

  describe('focus once the move dialog closes', () => {
    const closeEvent = () => new Event('close', { cancelable: true });

    test('after a move started from a dialog that has closed since, focus goes to the page', () => {
      const { result, dialog, focusPage } = renderMoveDialog();
      act(() => result.current.reviewMainFolderMove('Shows', { onStarted: jest.fn() }));
      act(() => dialog().onStarted());
      const event = closeEvent();

      dialog().onCloseAutoFocus?.(event);

      expect(focusPage).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    test('a cancelled review leaves focus to the dialog it came from', () => {
      const { result, dialog, focusPage } = renderMoveDialog();
      const own = jest.fn();
      act(() => result.current.reviewMainFolderMove('Shows', { onStarted: jest.fn(), onCloseAutoFocus: own }));

      dialog().onCloseAutoFocus?.(closeEvent());

      expect(own).toHaveBeenCalledTimes(1);
      expect(focusPage).not.toHaveBeenCalled();
    });

    test("a caller's own focus wins over the page", () => {
      const { result, dialog, focusPage } = renderMoveDialog();
      act(() => result.current.reviewMainFolderMove('Shows', {
        onStarted: jest.fn(), onCloseAutoFocus: (event: Event) => event.preventDefault(),
      }));
      act(() => dialog().onStarted());

      dialog().onCloseAutoFocus?.(closeEvent());

      expect(focusPage).not.toHaveBeenCalled();
    });

    test('a move only viewed, or reviewed without a dialog under it, leaves focus as it was', () => {
      const { result } = renderMoveDialog();
      act(() => result.current.openRun(5));
      expect(result.current.dialog?.onCloseAutoFocus).toBeUndefined();
      act(() => result.current.reviewMainFolderMove(null));
      expect(result.current.dialog?.onCloseAutoFocus).toBeUndefined();
    });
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
