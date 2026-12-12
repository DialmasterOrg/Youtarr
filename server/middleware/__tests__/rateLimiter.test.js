/* eslint-env jest */
const express = require('express');
const request = require('supertest');
const { createRateLimiter, createClassificationLimiter } = require('../rateLimiter');

function appWith(limiter) {
  const app = express();
  app.get('/', limiter, (_req, res) => res.json({ ok: true }));
  return app;
}

describe('createRateLimiter', () => {
  test('answers a limited request with the error as JSON and the standard headers only', async () => {
    const app = appWith(createRateLimiter({ max: 1, error: 'Slow down' }));

    expect((await request(app).get('/')).status).toBe(200);
    const limited = await request(app).get('/');

    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({ error: 'Slow down' });
    // One request per the default 60 second window.
    expect(limited.headers).toHaveProperty('ratelimit-policy', '1;w=60');
    expect(limited.headers).not.toHaveProperty('x-ratelimit-limit');
  });

  test('uses the status code the caller sets', async () => {
    const app = appWith(createRateLimiter({ max: 1, statusCode: 503, error: 'Slow down' }));

    await request(app).get('/');
    const limited = await request(app).get('/');

    expect(limited.status).toBe(503);
    expect(limited.body).toEqual({ error: 'Slow down' });
  });

  test('sends a message as given when no error is set', async () => {
    const app = appWith(createRateLimiter({ max: 1, message: 'Plain text' }));

    await request(app).get('/');
    const limited = await request(app).get('/');

    expect(limited.status).toBe(429);
    expect(limited.text).toBe('Plain text');
  });

  test('counts requests per key when a key generator is given', async () => {
    const app = appWith(createRateLimiter({ max: 1, keyGenerator: (req) => req.get('x-key'), error: 'Slow down' }));
    const get = (key) => request(app).get('/').set('x-key', key);

    expect((await get('a')).status).toBe(200);
    expect((await get('b')).status).toBe(200);
    expect((await get('a')).status).toBe(429);
  });
});

describe('createClassificationLimiter', () => {
  test('lets 60 requests a minute through and answers the next with the sentence', async () => {
    const app = appWith(createClassificationLimiter());
    const statuses = [];
    for (let i = 0; i < 60; i += 1) statuses.push((await request(app).get('/')).status);
    const limited = await request(app).get('/');

    expect(statuses.every((status) => status === 200)).toBe(true);
    expect([limited.status, limited.body]).toEqual([429, { error: 'Too many requests, please try again shortly' }]);
    expect(limited.headers).toHaveProperty('ratelimit-policy', '60;w=60');
  });

  test('counts each limiter on its own', async () => {
    const first = appWith(createClassificationLimiter());
    const second = appWith(createClassificationLimiter());
    for (let i = 0; i < 60; i += 1) await request(first).get('/');

    expect((await request(second).get('/')).status).toBe(200);
  });
});

describe('createRateLimiter validate option', () => {
  const keyGenerator = () => 'key';
  let rateLimit;
  let create;

  beforeEach(() => {
    jest.resetModules();
    rateLimit = jest.fn();
    jest.doMock('express-rate-limit', () => rateLimit);
    create = require('../rateLimiter').createRateLimiter;
  });

  afterEach(() => jest.dontMock('express-rate-limit'));

  test.each([
    ['turns off only the proxy check by default', {}, { trustProxy: false }],
    ['also turns off the IP check for a custom key', { keyGenerator }, { trustProxy: false, ip: false }],
    ['merges a caller override over the defaults', { keyGenerator, validate: { trustProxy: true } }, { trustProxy: true, ip: false }],
    ['keeps a caller boolean as given', { validate: false }, false],
  ])('%s', (_name, options, expected) => {
    create(options);
    expect(rateLimit.mock.calls[0][0].validate).toEqual(expected);
  });
});
