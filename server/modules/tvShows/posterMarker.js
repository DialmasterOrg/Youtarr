/**
 * The marker that makes a poster.jpg Youtarr's own: a JPEG comment (COM)
 * segment `Youtarr-Poster:<source>:<digest>`. source is the YouTube id the
 * poster was made from, or `channel` for the channel's picture; digest is the
 * sha256 (hex) of the file's bytes without that segment, so an image the
 * user edited (a tool that keeps comments carries the marker along) no
 * longer matches. It lives in the file, so it survives a database reset.
 * Pure: buffers in, buffers out.
 */

const crypto = require('crypto');

const POSTER_MARKER_PREFIX = 'Youtarr-Poster:';
// The header walk looks at no more than this; the marker sits right after
// SOI (and a leading JFIF APP0).
const MAX_MARKER_SCAN_BYTES = 64 * 1024;
const MAX_SEGMENT_PAYLOAD = 0xffff - 2;
const SOURCE_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const JFIF_IDENTIFIER = Buffer.from('JFIF\0', 'latin1');

const MARKER = Object.freeze({
  PREFIX: 0xff,
  SOI: 0xd8,
  EOI: 0xd9,
  SOS: 0xda,
  COM: 0xfe,
  APP0: 0xe0,
  TEM: 0x01,
  RST0: 0xd0,
  RST7: 0xd7,
});

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/** Whether a value can be a marker's source (a YouTube id or `channel`). */
function isMarkerSource(value) {
  return typeof value === 'string' && SOURCE_PATTERN.test(value);
}

function isJpegStart(buffer) {
  return Boolean(buffer) && buffer.length >= 2 && buffer[0] === MARKER.PREFIX && buffer[1] === MARKER.SOI;
}

function isStandalone(marker) {
  return marker === MARKER.TEM || (marker >= MARKER.RST0 && marker <= MARKER.RST7);
}

/**
 * Walk the header segments after SOI up to the start of scan. visit(marker,
 * start, end) gets each segment with a length (start = its FF byte, end =
 * past its payload) and returns true to stop. Answers the offset where the
 * walk stopped, or -1 for bytes that are not a well-formed header (and when
 * SOS or EOI comes first).
 */
function walkSegments(buffer, visit) {
  let pos = 2;
  while (pos + 2 <= buffer.length) {
    if (buffer[pos] !== MARKER.PREFIX) return -1;
    // Fill bytes: any number of FF may precede a marker.
    let markerPos = pos + 1;
    while (markerPos < buffer.length && buffer[markerPos] === MARKER.PREFIX) markerPos += 1;
    if (markerPos >= buffer.length) return -1;
    const marker = buffer[markerPos];
    if (marker === MARKER.SOS || marker === MARKER.EOI) return -1;
    if (isStandalone(marker)) {
      pos = markerPos + 1;
      continue;
    }
    if (markerPos + 3 > buffer.length) return -1;
    const length = buffer.readUInt16BE(markerPos + 1);
    const end = markerPos + 1 + length;
    if (length < 2 || end > buffer.length) return -1;
    const start = markerPos - 1;
    if (visit(marker, start, end)) return start;
    pos = end;
  }
  return -1;
}

// Where the marker goes: right after SOI, or after a JFIF APP0 directly
// following it (JFIF readers expect APP0 first). Never after other APPn
// segments: a large ICC profile (APP2) would push it past the scan limit.
function insertionPoint(buffer) {
  if (buffer.length < 4 || buffer[2] !== MARKER.PREFIX || buffer[3] !== MARKER.APP0) return 2;
  if (buffer.length < 6) return -1;
  const end = 4 + buffer.readUInt16BE(4);
  if (end > buffer.length) return -1;
  const isJfif = buffer.subarray(6, 6 + JFIF_IDENTIFIER.length).equals(JFIF_IDENTIFIER);
  return isJfif ? end : 2;
}

/**
 * Insert a COM segment holding text right after SOI (and a leading JFIF APP0).
 * @param {Buffer} buffer - A JPEG
 * @param {string} text - ASCII
 * @returns {Buffer|null} The marked JPEG, or null when buffer is not a well-formed JPEG header
 */
function markJpeg(buffer, text) {
  if (!isJpegStart(buffer)) return null;
  const payload = Buffer.from(text, 'ascii');
  if (payload.length > MAX_SEGMENT_PAYLOAD) return null;
  if (!hasScanStart(buffer)) return null;
  const at = insertionPoint(buffer);
  if (at < 0) return null;
  const header = Buffer.from([MARKER.PREFIX, MARKER.COM, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([buffer.subarray(0, at), header, payload, buffer.subarray(at)]);
}

// Whether the segments after SOI lead to the start of scan (a complete header).
function hasScanStart(buffer) {
  let pos = 2;
  while (pos + 4 <= buffer.length) {
    if (buffer[pos] !== MARKER.PREFIX) return false;
    const marker = buffer[pos + 1];
    if (marker === MARKER.SOS) return true;
    if (isStandalone(marker)) {
      pos += 2;
      continue;
    }
    const length = buffer.readUInt16BE(pos + 2);
    if (length < 2) return false;
    pos += 2 + length;
  }
  return false;
}

/**
 * Mark a poster as made from source: `Youtarr-Poster:<source>:<sha256 of buffer>`.
 * @param {Buffer} buffer - An unmarked JPEG
 * @param {string} source - A YouTube id or 'channel'
 * @returns {Buffer|null} null for a source that is not one, or a buffer that is not a JPEG
 */
function markPoster(buffer, source) {
  if (!isMarkerSource(source)) return null;
  return markJpeg(buffer, `${POSTER_MARKER_PREFIX}${source}:${sha256(buffer || Buffer.alloc(0))}`);
}

/**
 * Youtarr's marker in a file's header (a COM segment before the start of
 * scan, within the first 64 KiB; never an APPn payload or image data).
 * @param {Buffer|null} buffer - The whole file (the digest covers it all)
 * @returns {{source: string, digest: string|null, intact: boolean}|null} digest null for a
 *   marker without one (never intact); intact when the digest matches the bytes without
 *   the marker segment. null for no marker or anything malformed. Never throws.
 */
function readMarker(buffer) {
  if (!isJpegStart(buffer)) return null;
  const head = buffer.subarray(0, MAX_MARKER_SCAN_BYTES);
  let found = null;
  try {
    walkSegments(head, (marker, start, end) => {
      if (marker !== MARKER.COM) return false;
      const text = head.subarray(start + 4, end).toString('latin1');
      if (!text.startsWith(POSTER_MARKER_PREFIX)) return false;
      const [source, digest, ...rest] = text.slice(POSTER_MARKER_PREFIX.length).split(':');
      const valid = isMarkerSource(source) && rest.length === 0 && (digest === undefined || DIGEST_PATTERN.test(digest));
      found = valid ? { source, digest: digest === undefined ? null : digest, start, end } : null;
      return true;
    });
    if (!found) return null;
    const intact = found.digest !== null
      && sha256(Buffer.concat([buffer.subarray(0, found.start), buffer.subarray(found.end)])) === found.digest;
    return { source: found.source, digest: found.digest, intact };
  } catch (err) {
    return null;
  }
}

module.exports = {
  POSTER_MARKER_PREFIX,
  MAX_MARKER_SCAN_BYTES,
  isMarkerSource,
  markJpeg,
  markPoster,
  readMarker,
};
