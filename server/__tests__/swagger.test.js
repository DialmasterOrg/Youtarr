const fs = require('fs');
const path = require('path');

const { discoverSwaggerFiles, swaggerSpec } = require('../swagger');

describe('Swagger contract', () => {
  test('produces a non-empty OpenAPI 3 document', () => {
    expect(swaggerSpec.openapi).toMatch(/^3\./);
    expect(Object.keys(swaggerSpec.paths || {})).not.toHaveLength(0);
  });

  test('discovers every annotated JavaScript route source', () => {
    const routeDir = path.join(__dirname, '..', 'routes');
    const annotatedRoutes = fs.readdirSync(routeDir)
      .filter((fileName) => fileName.endsWith('.js'))
      .filter((fileName) => fs.readFileSync(path.join(routeDir, fileName), 'utf8').includes('@swagger'))
      .map((fileName) => path.join(routeDir, fileName));

    expect(discoverSwaggerFiles()).toEqual(expect.arrayContaining(annotatedRoutes));
  });

  test('keeps server initialization compatible with minimal filesystem adapters', () => {
    expect(discoverSwaggerFiles({})).toEqual([
      path.join(__dirname, '..', 'server.js'),
    ]);
  });

  test('contains representative paths from previously omitted route modules', () => {
    expect(swaggerSpec.paths).toEqual(expect.objectContaining({
      '/api/maintenance/rescan-files': expect.any(Object),
      '/api/subscriptions/imports': expect.any(Object),
      '/api/mediaservers/watch-status': expect.any(Object),
    }));
  });

  // An annotation whose YAML does not parse is dropped with only a console
  // message, so the operation silently leaves the document.
  test('documents the sync status on the playlist detail route', () => {
    const detail = swaggerSpec.paths['/api/playlists/{playlistId}'];

    expect(detail.get.description).toContain('sync_status');
  });

  // A comma ends an unquoted value inside a YAML flow mapping ({ description: a, b }).
  test('documents every title show route with its whole response descriptions', () => {
    const base = '/api/channels/{channelId}/tv';
    const operations = [
      [`${base}/shows`, 'get'], [`${base}/shows`, 'post'], [`${base}/shows/order`, 'put'],
      [`${base}/shows/{showId}`, 'put'], [`${base}/shows/{showId}`, 'delete'], [`${base}/shows/{showId}/restore`, 'post'],
      [`${base}/shows/{showId}/missing`, 'get'], [`${base}/preview`, 'post'], [`${base}/show-only`, 'put'],
      [`${base}/conflicts/{youtubeId}/use-copy`, 'post'], [`${base}/recheck`, 'post'],
      ['/api/videos/{youtubeId}/episode', 'get'], ['/api/videos/{youtubeId}/episode', 'put'],
    ];
    const missing = operations.filter(([route, method]) => !(swaggerSpec.paths[route] || {})[method]);
    const responses = (route, method) => swaggerSpec.paths[route][method].responses;

    expect(missing).toEqual([]);
    expect([
      responses(`${base}/shows/{showId}/restore`, 'post')[400].description,
      responses(`${base}/preview`, 'post')[400].description,
      responses(`${base}/conflicts/{youtubeId}/use-copy`, 'post')[404].description,
      responses('/api/videos/{youtubeId}/episode', 'put')[400].description,
    ]).toEqual([
      'Invalid show id, or the show isn\'t removed',
      'Invalid show or pattern, a pattern check that took too long, or a suggestionTitles that is not a boolean',
      'Channel not found, or the video is not a duplicate of the channel',
      'Invalid assignment, or the video\'s channel has no shows',
    ]);
  });
});
