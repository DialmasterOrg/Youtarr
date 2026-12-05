const {
  ReorganizeLock,
  REORGANIZE_BLOCK_REASON,
  REORGANIZE_RUNNING_CODE,
} = require('../reorganizeLock');

describe('reorganizeLock', () => {
  let lock;

  beforeEach(() => {
    lock = new ReorganizeLock();
  });

  it('is free until acquired', () => {
    expect(lock.isActive()).toBe(false);
    expect(lock.runBlocker()).toBeNull();
  });

  it('answers false or null to every read while inactive', () => {
    expect(lock.getActive()).toBeNull();
    expect(lock.coversChannel('UC1')).toBe(false);
    expect(lock.coversAnyVideo({ ids: [7], youtubeIds: ['abc'] })).toBe(false);
    expect(lock.coversEverything()).toBe(false);
    expect(() => lock.assertInactive()).not.toThrow();
    expect(() => lock.assertChannelFree('UC1')).not.toThrow();
    expect(() => lock.assertVideosFree({ ids: [7] })).not.toThrow();
  });

  it('refuses a second move with a 409 and its code', () => {
    lock.acquire({ label: 'Chan', kind: 'channel' });

    expect(() => lock.acquire({ label: 'Other', kind: 'channel' })).toThrow(
      expect.objectContaining({ status: 409, code: REORGANIZE_RUNNING_CODE })
    );
  });

  it('reports the scope it covers', () => {
    const token = lock.acquire({ label: 'Chan', kind: 'channel' });
    lock.setScope(token, { runId: 4, channelIds: ['UC1'], videoIds: [7], youtubeIds: ['abc'] });

    expect(lock.getActive()).toMatchObject({ runId: 4, kind: 'channel', label: 'Chan' });
    expect(lock.getActive().startedAt).toBeInstanceOf(Date);
    expect(lock.coversChannel('UC1')).toBe(true);
    expect(lock.coversChannel('UC2')).toBe(false);
    expect(lock.coversAnyVideo({ ids: ['7'] })).toBe(true);
    expect(lock.coversAnyVideo({ youtubeIds: ['abc'] })).toBe(true);
    expect(lock.coversAnyVideo({ ids: [8], youtubeIds: ['xyz'] })).toBe(false);
    expect(lock.coversEverything()).toBe(false);
  });

  it('covers every channel and video when everything is set', () => {
    const token = lock.acquire({ label: 'the main folder', kind: 'mainFolder' });
    lock.setScope(token, { runId: 9, everything: true });

    expect(lock.coversEverything()).toBe(true);
    expect(lock.coversChannel('UCx')).toBe(true);
    expect(lock.coversAnyVideo({ ids: [7] })).toBe(true);
    expect(lock.coversAnyVideo({ youtubeIds: ['zzz'] })).toBe(true);
    expect(lock.coversAnyVideo({})).toBe(false);
  });

  it('blocks scheduled tasks while held', () => {
    lock.acquire({ label: 'Chan', kind: 'channel' });

    expect(lock.runBlocker()).toEqual({
      reason: REORGANIZE_BLOCK_REASON,
      message: 'Waiting for the move of Chan to finish.',
    });
    expect(REORGANIZE_BLOCK_REASON).toBe('moving-downloads');
  });

  it('throws 409 errors with the exact messages', () => {
    const token = lock.acquire({ label: 'Chan', kind: 'channel' });
    lock.setScope(token, { channelIds: ['UC1'], youtubeIds: ['abc'] });

    expect(() => lock.assertChannelFree('UC1')).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'REORGANIZE_RUNNING',
        message: 'This channel\'s downloads are being moved. Try again when that finishes.',
      })
    );
    expect(() => lock.assertChannelFree('UC2')).not.toThrow();
    expect(() => lock.assertVideosFree({ youtubeIds: ['abc'] })).toThrow(
      expect.objectContaining({
        status: 409,
        message: 'This video is being moved. Try again when that finishes.',
      })
    );
    expect(() => lock.assertInactive()).toThrow(
      expect.objectContaining({
        status: 409,
        message: 'Downloads are being moved. Try again when that finishes.',
      })
    );
  });

  it('emits released and frees the lock on release', () => {
    const released = jest.fn();
    lock.on('released', released);
    const token = lock.acquire({ label: 'Chan', kind: 'channel' });

    lock.release(token);

    expect(lock.isActive()).toBe(false);
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('leaves the lock held when released with another token', () => {
    const released = jest.fn();
    lock.on('released', released);
    lock.release({});
    const token = lock.acquire({ label: 'Chan', kind: 'channel' });
    lock.release({});

    expect(lock.isActive()).toBe(true);
    expect(released).not.toHaveBeenCalled();
    lock.release(token);
    expect(lock.isActive()).toBe(false);
  });
});
