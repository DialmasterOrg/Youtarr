const rateLimit = require('express-rate-limit');

const ONE_MINUTE_MS = 60 * 1000;
// Routes that can start a Python title classification: the show preview, the
// per-video episode routes and the move preview.
const CLASSIFICATION_LIMIT_PER_MINUTE = 60;
const TOO_MANY_REQUESTS_MESSAGE = 'Too many requests, please try again shortly';

/**
 * Build a rate limiter on the app's defaults: a one minute window, the
 * standard RateLimit-* headers only, and no trust proxy warning (the app runs
 * in Docker behind a proxy).
 *
 * @param {Object} options - express-rate-limit options, which win over the
 *   defaults above (`validate: { ... }` overrides them key by key), plus:
 * @param {string} [options.error] - answer a limited request with
 *   `{ error }` as JSON. Leave it out to pass `message` or `handler`.
 * @returns {Function} Express middleware
 */
function createRateLimiter({ error, validate, ...options }) {
  // A custom key replaces the client IP, so the IP check has nothing to check.
  const validateDefaults = { trustProxy: false, ...(options.keyGenerator ? { ip: false } : {}) };
  const isOverrideObject = typeof validate === 'object' && validate !== null;

  return rateLimit({
    windowMs: ONE_MINUTE_MS,
    standardHeaders: true,
    legacyHeaders: false,
    ...(error ? { message: { error } } : {}),
    ...options,
    validate: isOverrideObject ? { ...validateDefaults, ...validate } : validate ?? validateDefaults,
  });
}

/**
 * A limiter for one route that can start a Python title classification
 * (60 a minute, answered with `{ error }`). Each call counts on its own.
 * @returns {Function} Express middleware
 */
function createClassificationLimiter() {
  return createRateLimiter({ max: CLASSIFICATION_LIMIT_PER_MINUTE, error: TOO_MANY_REQUESTS_MESSAGE });
}

module.exports = { createRateLimiter, createClassificationLimiter };
