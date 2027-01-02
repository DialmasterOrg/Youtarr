import { folder } from '../../__tests__/renderPage';
import { notOnDiskYet, offersSetup, rendersAsLine, rendersAsRow, showsPlexControl } from '../serverCardRules';
import type { ServerStatus } from '../../../../utils/libraryAttention';

const status = (display: ServerStatus['display'], report: ServerStatus['report']): ServerStatus => ({
  serverType: 'plex', name: 'Plex', display, word: '', report,
});
const report = { serverType: 'plex' as const, status: 'ok' as const, libraries: [], issues: [] };

describe('serverCardRules', () => {
  test('a server without a report renders as a line', () => {
    expect(rendersAsLine(status('unchecked', null))).toBe(true);
  });

  test('a server with issues renders as a card', () => {
    expect(rendersAsLine(status('issues', report))).toBe(false);
  });

  test('a server that is fine takes a row', () => {
    expect(rendersAsRow(status('ok', report))).toBe(true);
  });

  test('a server that only lacks a check takes a row', () => {
    expect(rendersAsRow(status('unchecked', null))).toBe(true);
  });

  test('a server with issues keeps its card', () => {
    expect(rendersAsRow(status('issues', { ...report, status: 'warning', issues: [{ code: 'nfoSaver', message: 'x', libraryId: '1' }] }))).toBe(false);
  });

  test('a folder missing its library keeps the card', () => {
    expect(rendersAsRow(status('noLibrary', { ...report, status: 'missing' }))).toBe(false);
  });

  test('the Plex control shows for a folder that needs a library', () => {
    expect(showsPlexControl(folder('Kids', { channels: 1 }))).toBe(true);
  });

  test('the Plex control shows for an unused folder that has a mapping', () => {
    expect(showsPlexControl(folder('Empty', { plexMapping: { choice: 'default', libraryId: null } }))).toBe(true);
  });

  test('the Plex control is hidden for an unused folder without a mapping', () => {
    expect(showsPlexControl(folder('Empty'))).toBe(false);
  });

  test('the main folder is offered a library while every folder is a Videos folder', () => {
    const main = folder('', { isDefault: true });
    expect(offersSetup(main, [main, folder('Kids', { channels: 1 })])).toBe(true);
  });

  test('the main folder is never offered a library while a TV shows folder exists', () => {
    const main = folder('', { isDefault: true });
    expect(offersSetup(main, [main, folder('TV', { layout: 'tv', channels: 1 })])).toBe(false);
  });

  test('a subfolder is offered a library beside TV shows folders', () => {
    const kids = folder('Kids', { channels: 1 });
    expect(offersSetup(kids, [folder(''), kids, folder('TV', { layout: 'tv' })])).toBe(true);
  });

  test('a Videos subfolder with nothing on disk does not exist yet', () => {
    expect(notOnDiskYet(folder('Scratch'))).toBe(true);
    expect(notOnDiskYet(folder('Kids', { hasFiles: true }))).toBe(false);
    expect(notOnDiskYet(folder('Kids', { fileCount: 2 }))).toBe(false);
  });

  test('the main folder and TV shows folders always exist on disk', () => {
    expect(notOnDiskYet(folder(''))).toBe(false);
    expect(notOnDiskYet(folder('TV', { layout: 'tv' }))).toBe(false);
  });
});
