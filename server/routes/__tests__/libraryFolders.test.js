jest.mock('../../logger', () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }));

const express = require('express');
const request = require('supertest');
const logger = require('../../logger');
const createLibraryFolderRoutes = require('../libraryFolders');

describe('library folder routes', () => {
  let app;
  let libraryFolders;
  let folderDetail;
  let libraryCheck;
  let verifyToken;

  beforeEach(() => {
    jest.clearAllMocks();
    verifyToken = jest.fn((req, res, next) => next());
    libraryFolders = { listLibraryFolders: jest.fn().mockResolvedValue([{ name: '' }]) };
    folderDetail = { getFolderDetail: jest.fn().mockResolvedValue({ name: 'Kids' }) };
    libraryCheck = {
      check: jest.fn().mockResolvedValue({ servers: [], folders: [] }),
      applyPlexMapping: jest.fn().mockResolvedValue({ mappedLibraryId: '41', choice: 'library', plexSubfolderLibraryMappings: [] }),
    };
    app = express();
    app.use(express.json());
    app.use(createLibraryFolderRoutes({ verifyToken, libraryFolders, folderDetail, libraryCheck }));
  });

  describe('GET /api/library-folders', () => {
    test('lists without include', async () => {
      const res = await request(app).get('/api/library-folders');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ folders: [{ name: '' }] });
      expect(libraryFolders.listLibraryFolders).toHaveBeenCalledWith();
      expect(verifyToken).toHaveBeenCalled();
    });

    test('passes include through', async () => {
      const res = await request(app).get('/api/library-folders?include=usage,files');

      expect(res.status).toBe(200);
      expect(libraryFolders.listLibraryFolders).toHaveBeenCalledWith({ include: ['usage', 'files'] });
    });

    test('400s an unknown include', async () => {
      const res = await request(app).get('/api/library-folders?include=bogus');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'include must be usage and/or files' });
      expect(libraryFolders.listLibraryFolders).not.toHaveBeenCalled();
    });

    test('passes a refusal status through', async () => {
      libraryFolders.listLibraryFolders.mockRejectedValue(Object.assign(new Error('nope'), { status: 404 }));

      const res = await request(app).get('/api/library-folders');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'nope' });
    });

    test('answers 500 and logs for a plain error', async () => {
      libraryFolders.listLibraryFolders.mockRejectedValue(new Error('boom'));

      const res = await request(app).get('/api/library-folders');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to list library folders' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('GET /api/library-folders/folder/:key', () => {
    test('answers the detail', async () => {
      const res = await request(app).get('/api/library-folders/folder/Kids');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ name: 'Kids' });
      expect(folderDetail.getFolderDetail).toHaveBeenCalledWith('Kids');
    });

    test('400s a key over 100 characters', async () => {
      const res = await request(app).get(`/api/library-folders/folder/${'a'.repeat(101)}`);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'key must be a folder name or ~main' });
      expect(folderDetail.getFolderDetail).not.toHaveBeenCalled();
    });

    test('passes a 404 through', async () => {
      folderDetail.getFolderDetail.mockRejectedValue(Object.assign(new Error('Library folder not found'), { status: 404 }));

      const res = await request(app).get('/api/library-folders/folder/Nope');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Library folder not found' });
    });

    test('answers 500 and logs for a plain error', async () => {
      folderDetail.getFolderDetail.mockRejectedValue(new Error('boom'));

      const res = await request(app).get('/api/library-folders/folder/Kids');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to load the library folder' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('GET /api/library-folders/check', () => {
    test('checks every folder when none is given', async () => {
      const res = await request(app).get('/api/library-folders/check');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ servers: [], folders: [] });
      expect(libraryCheck.check).toHaveBeenCalledWith({});
      expect(verifyToken).toHaveBeenCalled();
    });

    test('passes the folders given, the main folder included', async () => {
      const res = await request(app).get('/api/library-folders/check?folder=TV%20Shows&folder=');

      expect(res.status).toBe(200);
      expect(libraryCheck.check).toHaveBeenCalledWith({ folders: ['TV Shows', ''] });
    });

    test('ignores a layout parameter', async () => {
      const res = await request(app).get('/api/library-folders/check?folder=TV&layout=tv');

      expect(res.status).toBe(200);
      expect(libraryCheck.check).toHaveBeenCalledWith({ folders: ['TV'] });
    });

    test('400s a folder over 100 characters', async () => {
      const res = await request(app).get(`/api/library-folders/check?folder=${'a'.repeat(101)}`);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'folder must be a folder name ("" for the main folder)' });
      expect(libraryCheck.check).not.toHaveBeenCalled();
    });

    test('400s a folder that is not a string', async () => {
      const res = await request(app).get('/api/library-folders/check?folder[a]=TV');

      expect(res.status).toBe(400);
      expect(libraryCheck.check).not.toHaveBeenCalled();
    });

    test('answers 500 and logs for a plain error', async () => {
      libraryCheck.check.mockRejectedValue(new Error('boom'));

      const res = await request(app).get('/api/library-folders/check');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to check the media server libraries' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('PUT /api/library-folders/plex-mapping', () => {
    test('applies the mapping', async () => {
      const res = await request(app).put('/api/library-folders/plex-mapping').send({ folder: ' TV ', libraryId: '41' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ mappedLibraryId: '41', choice: 'library', plexSubfolderLibraryMappings: [] });
      expect(libraryCheck.applyPlexMapping).toHaveBeenCalledWith('TV', '41');
      expect(verifyToken).toHaveBeenCalled();
    });

    test.each([
      ['an empty folder', { folder: '  ', libraryId: '41' }],
      ['a missing folder', { libraryId: '41' }],
      ['a folder over 100 characters', { folder: 'a'.repeat(101), libraryId: '41' }],
    ])('400s %s', async (_label, body) => {
      const res = await request(app).put('/api/library-folders/plex-mapping').send(body);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'folder must be a subfolder name' });
      expect(libraryCheck.applyPlexMapping).not.toHaveBeenCalled();
    });

    test.each([
      ['a number', 41],
      ['null', null],
      ['letters', 'abc'],
      ['an empty string', ''],
    ])('400s a libraryId that is %s', async (_label, libraryId) => {
      const res = await request(app).put('/api/library-folders/plex-mapping').send({ folder: 'TV', libraryId });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'libraryId must be a Plex library id' });
      expect(libraryCheck.applyPlexMapping).not.toHaveBeenCalled();
    });

    test('passes a 409 through', async () => {
      libraryCheck.applyPlexMapping.mockRejectedValue(
        Object.assign(new Error('__TV already refreshes another Plex library.'), { status: 409 })
      );

      const res = await request(app).put('/api/library-folders/plex-mapping').send({ folder: 'TV', libraryId: '41' });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: '__TV already refreshes another Plex library.' });
    });

    test('answers 500 and logs for a plain error', async () => {
      libraryCheck.applyPlexMapping.mockRejectedValue(new Error('boom'));

      const res = await request(app).put('/api/library-folders/plex-mapping').send({ folder: 'TV', libraryId: '41' });

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Failed to save the Plex library mapping' });
      expect(logger.error).toHaveBeenCalled();
    });
  });
});
