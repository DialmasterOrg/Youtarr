const crypto = require('crypto');
const { markJpeg, markPoster, readMarker, isMarkerSource, POSTER_MARKER_PREFIX, MAX_MARKER_SCAN_BYTES } = require('../posterMarker');
const { TINY_JPEG: JFIF, PNG_START: PNG } = require('./fixtures/tinyJpeg');

const APP0_END = 2 + 2 + 0x10; // SOI, then APP0's marker and its 16 counted bytes

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function segment(marker, payload) {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, marker]), length, payload]);
}

// The same image with an EXIF APP1 in place of the JFIF APP0.
function exifJpeg() {
  const exif = segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), Buffer.alloc(40, 7)]));
  return Buffer.concat([JFIF.subarray(0, 2), exif, JFIF.subarray(APP0_END)]);
}

// The image with no APP0 at all, as the container's ffmpeg 5.1 writes it.
function bareJpeg() {
  return Buffer.concat([JFIF.subarray(0, 2), JFIF.subarray(APP0_END)]);
}

// Segment markers in file order, up to the start of scan.
function markersOf(buffer) {
  const markers = [];
  let pos = 2;
  while (pos + 4 <= buffer.length) {
    const marker = buffer[pos + 1];
    markers.push(marker);
    if (marker === 0xda) break;
    pos += 2 + buffer.readUInt16BE(pos + 2);
  }
  return markers;
}

describe('posterMarker', () => {
  describe('markJpeg', () => {
    it('writes a COM segment right after the JFIF APP0, which still follows SOI', () => {
      const marked = markJpeg(JFIF, `${POSTER_MARKER_PREFIX}dQw4w9WgXcQ`);
      const text = Buffer.from('Youtarr-Poster:dQw4w9WgXcQ', 'ascii');
      expect(marked.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
      expect(marked[3]).toBe(0xe0);
      expect(marked.subarray(APP0_END, APP0_END + 4)).toEqual(Buffer.from([0xff, 0xfe, 0x00, text.length + 2]));
      expect(marked.subarray(APP0_END + 4, APP0_END + 4 + text.length)).toEqual(text);
      expect(marked.subarray(APP0_END + 4 + text.length)).toEqual(JFIF.subarray(APP0_END));
    });

    it('writes the marker right after SOI when no JFIF APP0 leads, before an EXIF APP1', () => {
      expect(markersOf(markJpeg(exifJpeg(), `${POSTER_MARKER_PREFIX}channel`)).slice(0, 2)).toEqual([0xfe, 0xe1]);
    });

    it('writes the marker right after SOI in a JPEG without any APPn', () => {
      const marked = markJpeg(bareJpeg(), `${POSTER_MARKER_PREFIX}channel`);
      expect(marked.subarray(0, 4)).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xfe]));
    });

    it('writes the marker before a large APP2 that follows the JFIF APP0', () => {
      const icc = segment(0xe2, Buffer.alloc(0xfff0, 1));
      const withIcc = Buffer.concat([JFIF.subarray(0, APP0_END), icc, JFIF.subarray(APP0_END)]);
      const marked = markPoster(withIcc, 'channel');
      expect(markersOf(marked).slice(0, 3)).toEqual([0xe0, 0xfe, 0xe2]);
      expect(readMarker(marked)).toMatchObject({ source: 'channel', intact: true });
    });

    it('answers null for a buffer that is not a JPEG', () => {
      expect(markJpeg(PNG, `${POSTER_MARKER_PREFIX}channel`)).toBeNull();
      expect(markJpeg(Buffer.alloc(0), `${POSTER_MARKER_PREFIX}channel`)).toBeNull();
    });

    it('answers null for a JPEG cut inside its APP0', () => {
      expect(markJpeg(JFIF.subarray(0, 10), `${POSTER_MARKER_PREFIX}channel`)).toBeNull();
    });
  });

  describe('markPoster', () => {
    it('writes the source and the sha256 of the unmarked bytes', () => {
      const marked = markPoster(JFIF, 'dQw4w9WgXcQ');
      expect(marked.toString('latin1')).toContain(`Youtarr-Poster:dQw4w9WgXcQ:${sha256(JFIF)}`);
    });

    it('answers null for a source that is not an id or channel', () => {
      expect(markPoster(JFIF, '../x')).toBeNull();
    });
  });

  describe('readMarker', () => {
    it('reads the source and digest back, intact while the image is unchanged', () => {
      expect(readMarker(markPoster(JFIF, 'dQw4w9WgXcQ'))).toEqual({ source: 'dQw4w9WgXcQ', digest: sha256(JFIF), intact: true });
    });

    it('reads a marker whose image bytes were edited as not intact', () => {
      const marked = markPoster(JFIF, 'dQw4w9WgXcQ');
      const edited = Buffer.from(marked);
      edited[edited.length - 5] ^= 0xff;
      expect(readMarker(edited)).toMatchObject({ source: 'dQw4w9WgXcQ', intact: false });
    });

    it('reads a marker without a digest (an earlier build) with a null digest, not intact', () => {
      expect(readMarker(markJpeg(JFIF, `${POSTER_MARKER_PREFIX}channel`))).toEqual({ source: 'channel', digest: null, intact: false });
    });

    it('ignores a COM segment that is not Youtarr\'s', () => {
      expect(readMarker(JFIF)).toBeNull();
    });

    it('finds the marker beside another COM segment', () => {
      const other = segment(0xfe, Buffer.from('made by hand', 'ascii'));
      const withOther = Buffer.concat([JFIF.subarray(0, APP0_END), other, JFIF.subarray(APP0_END)]);
      expect(readMarker(markPoster(withOther, 'channel'))).toMatchObject({ source: 'channel', intact: true });
    });

    // Full marker texts, digest included, so only the segment walk keeps them out.
    const forgedText = () => `${POSTER_MARKER_PREFIX}channel:${sha256(JFIF)}`;

    it('does not read marker text inside an APPn payload', () => {
      const forged = segment(0xe1, Buffer.from(forgedText(), 'ascii'));
      expect(readMarker(Buffer.concat([JFIF.subarray(0, 2), forged, JFIF.subarray(2)]))).toBeNull();
    });

    it('does not read marker text after the start of scan', () => {
      const sos = JFIF.indexOf(Buffer.from([0xff, 0xda]));
      const forged = segment(0xfe, Buffer.from(forgedText(), 'ascii'));
      expect(readMarker(Buffer.concat([JFIF.subarray(0, sos + 20), forged, JFIF.subarray(sos + 20)]))).toBeNull();
    });

    it.each([
      ['a truncated file', () => markPoster(JFIF, 'channel').subarray(0, APP0_END + 6)],
      ['a PNG', () => PNG],
      ['an empty file', () => Buffer.alloc(0)],
      ['a segment length below 2', () => Buffer.concat([JFIF.subarray(0, 2), Buffer.from([0xff, 0xe0, 0x00, 0x01])])],
      ['bytes that are not a marker', () => Buffer.concat([JFIF.subarray(0, 2), Buffer.from([0x12, 0x34, 0x56, 0x78])])],
      ['a marker with a source that is not an id', () => markJpeg(JFIF, `${POSTER_MARKER_PREFIX}../x`)],
      ['an empty source', () => markJpeg(JFIF, POSTER_MARKER_PREFIX)],
      ['a digest that is not sha256 hex', () => markJpeg(JFIF, `${POSTER_MARKER_PREFIX}channel:nothex`)],
    ])('answers null for %s, without throwing', (label, build) => {
      expect(readMarker(build())).toBeNull();
    });

    it('answers null for no buffer', () => {
      expect(readMarker(null)).toBeNull();
    });

    it('looks for the marker only in the first 64 KiB', () => {
      const filler = segment(0xe2, Buffer.alloc(60000));
      const late = markJpeg(Buffer.concat([JFIF.subarray(0, 2), filler, filler, JFIF.subarray(2)]), `${POSTER_MARKER_PREFIX}channel`);
      expect(MAX_MARKER_SCAN_BYTES).toBe(64 * 1024);
      // markJpeg puts it first; move it past both fillers by hand.
      const markerSegment = late.subarray(2, late.indexOf(Buffer.from([0xff, 0xe2])));
      const moved = Buffer.concat([JFIF.subarray(0, 2), filler, filler, markerSegment, JFIF.subarray(2)]);
      expect(readMarker(moved)).toBeNull();
    });
  });

  describe('isMarkerSource', () => {
    it.each([['dQw4w9WgXcQ', true], ['channel', true], ['../x', false], ['', false], ['a:b', false]])('%s -> %s', (value, ok) => {
      expect(isMarkerSource(value)).toBe(ok);
    });
  });
});
