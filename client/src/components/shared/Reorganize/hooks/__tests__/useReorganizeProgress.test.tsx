import React from 'react';
import { act, renderHook } from '@testing-library/react';
import WebSocketContext from '../../../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../../../test-utils';
import { useReorganizeProgress } from '../useReorganizeProgress';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));

const axios = require('axios');

const RUNNING = { runId: 3, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'running', total: 10, moved: 2, failed: 0 };

function setup() {
  const socket = createMockWebSocketContext();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <WebSocketContext.Provider value={socket}>{children}</WebSocketContext.Provider>
  );
  const view = renderHook(() => useReorganizeProgress(), { wrapper });
  return { socket, ...view };
}

describe('useReorganizeProgress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('is null until a message arrives, and sends no request', () => {
    const { result } = setup();

    expect(result.current).toBeNull();
    expect(axios.get).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  test('holds the latest reorganizeProgress message', () => {
    const { socket, result } = setup();

    act(() => deliverSocketMessage(socket, { type: 'reorganizeProgress', payload: RUNNING }));
    act(() => deliverSocketMessage(socket, { type: 'reorganizeProgress', payload: { ...RUNNING, moved: 5 } }));

    expect(result.current).toEqual({ ...RUNNING, moved: 5 });
  });

  test('ignores other messages', () => {
    const { socket, result } = setup();

    act(() => deliverSocketMessage(socket, { type: 'downloadProgress', payload: RUNNING }));

    expect(result.current).toBeNull();
  });

  test('forgets a running move after a reconnect, so a missed end leaves no stale progress', () => {
    const { socket, result } = setup();
    act(() => deliverSocketMessage(socket, { type: 'reorganizeProgress', payload: RUNNING }));

    act(() => deliverSocketMessage(socket, { type: 'connectionRestored' }));

    expect(result.current).toBeNull();
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('keeps a finished move after a reconnect', () => {
    const { socket, result } = setup();
    const partial = { ...RUNNING, status: 'partial', failed: 2 };
    act(() => deliverSocketMessage(socket, { type: 'reorganizeProgress', payload: partial }));

    act(() => deliverSocketMessage(socket, { type: 'connectionRestored' }));

    expect(result.current).toEqual(partial);
  });
});
