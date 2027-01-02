jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('../../../logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

const { TINY_JPEG, PNG_START } = require('./fixtures/tinyJpeg');

const ID = 'dQw4w9WgXcQ';
const ONE_HOUR_MS = 60 * 60 * 1000;

function httpError(status) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status, data: Buffer.from('<html>not found</html>') },
    config: { url: `https://i.ytimg.com/vi/${ID}/x.jpg?secret=1` },
  });
}

function timeoutError() {
  return Object.assign(new Error('timeout of 8000ms exceeded'), { code: 'ECONNABORTED' });
}

const ok = (data) => ({ status: 200, data });

describe('thumbnailFetch', () => {
  let axios;
  let logger;
  let thumbnailFetch;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    jest.restoreAllMocks();
    axios = require('axios');
    logger = require('../../../logger');
    thumbnailFetch = require('../thumbnailFetch');
  });

  const urls = () => axios.get.mock.calls.map(([url]) => url);

  it('takes the largest 16:9 size when it answers 200 with a JPEG', async () => {
    axios.get.mockResolvedValueOnce(ok(TINY_JPEG));
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toEqual(TINY_JPEG);
    expect(urls()).toEqual([`https://i.ytimg.com/vi/${ID}/maxresdefault.jpg`]);
  });

  it('asks with no redirects, the size cap, a timeout, no cookies and an exact 200', async () => {
    axios.get.mockResolvedValueOnce(ok(TINY_JPEG));
    await thumbnailFetch.fetchVideoThumbnail(ID);
    const options = axios.get.mock.calls[0][1];
    expect(options).toMatchObject({
      responseType: 'arraybuffer',
      maxRedirects: 0,
      maxContentLength: thumbnailFetch.MAX_THUMBNAIL_BYTES,
      timeout: thumbnailFetch.THUMBNAIL_FETCH_TIMEOUT_MS,
    });
    expect(options.signal).toBeDefined();
    expect(options.headers || {}).not.toHaveProperty('Cookie');
    expect(options.validateStatus(200)).toBe(true);
    expect(options.validateStatus(204)).toBe(false);
    expect(options.validateStatus(302)).toBe(false);
    expect(thumbnailFetch.MAX_THUMBNAIL_BYTES).toBe(5 * 1024 * 1024);
    expect(thumbnailFetch.THUMBNAIL_FETCH_TIMEOUT_MS).toBe(8000);
  });

  it('tries the next size after a 404', async () => {
    axios.get.mockRejectedValueOnce(httpError(404)).mockResolvedValueOnce(ok(TINY_JPEG));
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toEqual(TINY_JPEG);
    expect(urls()).toEqual([
      `https://i.ytimg.com/vi/${ID}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${ID}/hq720.jpg`,
    ]);
  });

  it('answers null after a 404 on every size, never asking for a 4:3 size', async () => {
    axios.get.mockRejectedValue(httpError(404));
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toBeNull();
    expect(urls()).toEqual([
      `https://i.ytimg.com/vi/${ID}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${ID}/hq720.jpg`,
      `https://i.ytimg.com/vi/${ID}/mqdefault.jpg`,
    ]);
  });

  it('asks no other size after a size gets no answer at all', async () => {
    axios.get.mockRejectedValue(timeoutError());
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toBeNull();
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a DNS failure', Object.assign(new Error('getaddrinfo ENOTFOUND i.ytimg.com'), { code: 'ENOTFOUND' })],
    ['a refused connection', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })],
  ])('treats %s as no answer', async (label, error) => {
    axios.get.mockRejectedValue(error);
    await thumbnailFetch.fetchVideoThumbnail(ID);
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  describe('after no answer', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-12T10:00:00Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('fetches nothing in this process for five minutes, then asks again', async () => {
      axios.get.mockRejectedValueOnce(timeoutError());
      await thumbnailFetch.fetchVideoThumbnail(ID);
      expect(await thumbnailFetch.fetchVideoThumbnail('otherother1')).toBeNull();
      expect(axios.get).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(thumbnailFetch.NO_ANSWER_PAUSE_MS);
      axios.get.mockResolvedValueOnce(ok(TINY_JPEG));
      expect(await thumbnailFetch.fetchVideoThumbnail('otherother1')).toEqual(TINY_JPEG);
      expect(axios.get).toHaveBeenCalledTimes(2);
      expect(thumbnailFetch.NO_ANSWER_PAUSE_MS).toBe(5 * 60 * 1000);
    });

    it('does not remember the video itself as failed: it is asked again once the pause ends', async () => {
      axios.get.mockRejectedValueOnce(timeoutError());
      await thumbnailFetch.fetchVideoThumbnail(ID);
      jest.advanceTimersByTime(thumbnailFetch.NO_ANSWER_PAUSE_MS);
      axios.get.mockResolvedValueOnce(ok(TINY_JPEG));
      expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toEqual(TINY_JPEG);
    });
  });

  it('resolves the host through the c-ares lookup of youtubeExistenceCheck', async () => {
    axios.get.mockResolvedValueOnce(ok(TINY_JPEG));
    await thumbnailFetch.fetchVideoThumbnail(ID);
    expect(axios.get.mock.calls[0][1].lookup).toBe(require('../../youtubeExistenceCheck').lookup);
  });

  it('does not take a 200 that is not a JPEG', async () => {
    axios.get.mockResolvedValueOnce(ok(PNG_START)).mockResolvedValueOnce(ok(TINY_JPEG));
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toEqual(TINY_JPEG);
    expect(axios.get).toHaveBeenCalledTimes(2);
  });

  it('does not take an answer over the size cap', async () => {
    const big = Buffer.concat([TINY_JPEG, Buffer.alloc(thumbnailFetch.MAX_THUMBNAIL_BYTES)]);
    axios.get.mockResolvedValueOnce(ok(big)).mockRejectedValueOnce(
      Object.assign(new Error('maxContentLength size of 5242880 exceeded'), { code: 'ERR_BAD_RESPONSE' })
    ).mockResolvedValueOnce(ok(TINY_JPEG));
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toEqual(TINY_JPEG);
    expect(axios.get).toHaveBeenCalledTimes(3);
  });

  it('builds no URL from an id that is not a video id', async () => {
    expect(await thumbnailFetch.fetchVideoThumbnail('../../x')).toBeNull();
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('remembers a failed video for an hour, then asks again', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    axios.get.mockRejectedValue(httpError(404));
    await thumbnailFetch.fetchVideoThumbnail(ID);
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toBeNull();
    expect(axios.get).toHaveBeenCalledTimes(3);

    now.mockReturnValue(1000 + ONE_HOUR_MS + 1);
    axios.get.mockReset();
    axios.get.mockResolvedValueOnce(ok(TINY_JPEG));
    expect(await thumbnailFetch.fetchVideoThumbnail(ID)).toEqual(TINY_JPEG);
  });

  it('keeps at most a fixed number of failed videos, forgetting the oldest', async () => {
    axios.get.mockRejectedValue(httpError(404));
    const cap = thumbnailFetch.MAX_REMEMBERED_FAILURES;
    const ids = Array.from({ length: cap + 1 }, (unused, index) => `id${String(index).padStart(9, '0')}`);
    for (const id of ids) await thumbnailFetch.fetchVideoThumbnail(id);
    axios.get.mockClear();
    await thumbnailFetch.fetchVideoThumbnail(ids[0]);
    expect(axios.get).toHaveBeenCalledTimes(3);
    axios.get.mockClear();
    await thumbnailFetch.fetchVideoThumbnail(ids[cap]);
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('logs a failure without the URL or the response body', async () => {
    axios.get.mockRejectedValue(httpError(404));
    await thumbnailFetch.fetchVideoThumbnail(ID);
    const logged = JSON.stringify([...logger.debug.mock.calls, ...logger.warn.mock.calls]);
    expect(logged).not.toContain('i.ytimg.com');
    expect(logged).not.toContain('secret');
    expect(logged).not.toContain('not found');
  });
});
