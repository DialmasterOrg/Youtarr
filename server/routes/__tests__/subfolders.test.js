/* eslint-env jest */
const express = require('express');
const request = require('supertest');

jest.mock('../../logger', () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() }));

describe('Subfolder routes', () => {
  let app;
  let mockSubfolderModule;
  let mockLibraryLayouts;

  beforeEach(() => {
    jest.resetModules();
    mockLibraryLayouts = { tvFolderNames: jest.fn().mockReturnValue(['TV Shows']) };
    mockSubfolderModule = {
      create: jest.fn().mockResolvedValue({ name: 'Sports', layout: 'videos', created: true }),
      delete: jest.fn().mockResolvedValue({ resets: { channels: [], playlists: [] }, removedPlexMapping: false }),
      getUsage: jest.fn().mockResolvedValue([]),
    };
    const createSubfolderRoutes = require('../subfolders');
    app = express();
    app.use(express.json());
    app.use(createSubfolderRoutes({
      verifyToken: (req, res, next) => next(),
      subfolderModule: mockSubfolderModule,
      libraryLayouts: mockLibraryLayouts,
    }));
  });

  describe('GET /api/subfolders', () => {
    test('returns the usage list from the module', async () => {
      const items = [
        { name: 'Music', displayName: '__Music', usage: { channels: 2, playlists: 0, isDefault: false, plexMapped: false, hasFiles: true }, deletable: false },
      ];
      mockSubfolderModule.getUsage.mockResolvedValueOnce(items);

      const res = await request(app).get('/api/subfolders');

      expect(res.status).toBe(200);
      expect(res.body).toEqual(items);
    });

    test('returns 500 when the module throws', async () => {
      mockSubfolderModule.getUsage.mockRejectedValueOnce(new Error('boom'));
      const res = await request(app).get('/api/subfolders');
      expect(res.status).toBe(500);
      expect(res.body.error).toBeDefined();
    });
  });

  describe('GET /api/subfolders/layouts', () => {
    test('returns the TV folder names with the prefix', async () => {
      const res = await request(app).get('/api/subfolders/layouts');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ tv: ['__TV Shows'] });
    });
  });

  describe('POST /api/subfolders', () => {
    test('creates a Videos folder by default and returns 201', async () => {
      const res = await request(app).post('/api/subfolders').send({ name: 'Sports' });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ name: 'Sports', layout: 'videos', created: true });
      expect(mockSubfolderModule.create).toHaveBeenCalledWith('Sports', { layout: 'videos' });
    });

    test('answers 200 when the folder already existed', async () => {
      mockSubfolderModule.create.mockResolvedValueOnce({ name: 'Sports', layout: 'videos', created: false });
      const res = await request(app).post('/api/subfolders').send({ name: 'sports' });
      expect(res.status).toBe(200);
      expect(res.body.created).toBe(false);
    });

    test('passes the layout through', async () => {
      mockSubfolderModule.create.mockResolvedValueOnce({ name: 'TV Shows', layout: 'tv', created: true });
      const res = await request(app).post('/api/subfolders').send({ name: 'TV Shows', layout: 'tv' });
      expect(res.status).toBe(201);
      expect(mockSubfolderModule.create).toHaveBeenCalledWith('TV Shows', { layout: 'tv' });
    });

    test('answers a module error with its status and code', async () => {
      const err = new Error('layout must be "videos" or "tv"');
      err.status = 400;
      err.code = 'INVALID_LAYOUT';
      mockSubfolderModule.create.mockRejectedValueOnce(err);
      const res = await request(app).post('/api/subfolders').send({ name: 'X', layout: 'movies' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'layout must be "videos" or "tv"', code: 'INVALID_LAYOUT' });
    });

    test('includes mainFolder for MAIN_FOLDER_IN_USE', async () => {
      const err = new Error('Videos are still saved directly in the downloads folder.');
      err.status = 409;
      err.code = 'MAIN_FOLDER_IN_USE';
      err.mainFolder = { inUse: true, channels: 1, playlists: 0, isDefault: false, folders: [] };
      mockSubfolderModule.create.mockRejectedValueOnce(err);
      const res = await request(app).post('/api/subfolders').send({ name: 'TV Shows', layout: 'tv' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('MAIN_FOLDER_IN_USE');
      expect(res.body.mainFolder).toEqual(err.mainFolder);
    });

    test('answers LIBRARY_UNAVAILABLE as 409 with its message and code', async () => {
      const message = 'The downloads folder looks unavailable right now. A TV shows folder cannot be added until it is back.';
      const err = new Error(message);
      err.status = 409;
      err.code = 'LIBRARY_UNAVAILABLE';
      mockSubfolderModule.create.mockRejectedValueOnce(err);
      const res = await request(app).post('/api/subfolders').send({ name: 'TV Shows', layout: 'tv' });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: message, code: 'LIBRARY_UNAVAILABLE' });
    });

    test('returns 500 for an error without a status', async () => {
      mockSubfolderModule.create.mockRejectedValueOnce(new Error('boom'));
      const res = await request(app).post('/api/subfolders').send({ name: 'Sports' });
      expect(res.status).toBe(500);
    });

    test('rejects an empty name with 400', async () => {
      const res = await request(app).post('/api/subfolders').send({ name: '   ' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBeDefined();
      expect(mockSubfolderModule.create).not.toHaveBeenCalled();
    });

    test('rejects a sentinel name with 400', async () => {
      const res = await request(app).post('/api/subfolders').send({ name: '##ROOT##' });
      expect(res.status).toBe(400);
    });

    test('rejects an invalid name with 400', async () => {
      const res = await request(app).post('/api/subfolders').send({ name: 'bad/name' });
      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/subfolders/:name', () => {
    test('deletes and returns 200', async () => {
      const res = await request(app).delete('/api/subfolders/Old');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ deleted: true, resets: { channels: [], playlists: [] }, removedPlexMapping: false });
      expect(mockSubfolderModule.delete).toHaveBeenCalledWith('Old');
    });

    test('returns the resets, the removed Plex mapping and the mapping list as saved', async () => {
      const resets = {
        channels: [{ channelId: 'UC7', name: 'Maker', retiresShow: true }],
        playlists: [{ playlistId: 'PL9', name: 'Mix' }],
      };
      const plexSubfolderLibraryMappings = [{ subfolder: 'Kids', libraryId: '3' }];
      mockSubfolderModule.delete.mockResolvedValueOnce({ resets, removedPlexMapping: true, plexSubfolderLibraryMappings });

      const res = await request(app).delete('/api/subfolders/TV%20Shows');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ deleted: true, resets, removedPlexMapping: true, plexSubfolderLibraryMappings });
    });

    test('a 409 carries every blocker', async () => {
      const blockers = [
        { code: 'channels', count: 1, items: [{ channelId: 'UC1', name: 'Blippi' }], more: 0 },
        { code: 'files', count: 2, items: [], untracked: ['Some Folder'], more: 0 },
      ];
      const err = new Error('Subfolder is in use by 1 channel(s)');
      err.status = 409;
      err.blockers = blockers;
      mockSubfolderModule.delete.mockRejectedValueOnce(err);

      const res = await request(app).delete('/api/subfolders/Kids');

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: 'Subfolder is in use by 1 channel(s)', blockers });
    });

    test('maps a traversal attempt to 400 before calling the module', async () => {
      const res = await request(app).delete('/api/subfolders/' + encodeURIComponent('../etc'));
      expect(res.status).toBe(400);
      expect(mockSubfolderModule.delete).not.toHaveBeenCalled();
    });

    test('maps a 409 from the module', async () => {
      const err = new Error('Subfolder is in use by 1 channel(s)');
      err.status = 409;
      mockSubfolderModule.delete.mockRejectedValueOnce(err);
      const res = await request(app).delete('/api/subfolders/Used');
      expect(res.status).toBe(409);
      expect(res.body.error).toBe('Subfolder is in use by 1 channel(s)');
    });

    test('maps a 404 from the module', async () => {
      const err = new Error('Subfolder not found');
      err.status = 404;
      mockSubfolderModule.delete.mockRejectedValueOnce(err);
      const res = await request(app).delete('/api/subfolders/Ghost');
      expect(res.status).toBe(404);
    });
  });
});
