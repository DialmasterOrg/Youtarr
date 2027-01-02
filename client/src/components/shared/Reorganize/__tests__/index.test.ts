import * as Reorganize from '..';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));

describe('shared/Reorganize index', () => {
  test('exports the dialog, the hooks, the error helpers and the texts the pages use', () => {
    expect(Reorganize.ReorganizeDialog).toEqual(expect.any(Function));
    expect(Reorganize.useReorganizePreview).toEqual(expect.any(Function));
    expect(Reorganize.useStartReorganize).toEqual(expect.any(Function));
    expect(Reorganize.useReorganizeProgress).toEqual(expect.any(Function));
    expect(Reorganize.useReorganizeRun).toEqual(expect.any(Function));
    expect(Reorganize.ReorganizeRequiredError).toEqual(expect.any(Function));
    expect(Reorganize.toReorganizeRequired).toEqual(expect.any(Function));
    expect(Reorganize.WatchRestoreLines).toEqual(expect.any(Function));
    expect(Reorganize.watchRestoreLine).toEqual(expect.any(Function));
    expect(Reorganize.notMovedLine).toEqual(expect.any(Function));
    expect(Reorganize.nothingMovedLine).toEqual(expect.any(Function));
  });
});
