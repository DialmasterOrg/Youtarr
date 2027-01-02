import { act, renderHook } from '@testing-library/react';
import { TARGET_PREVIEW_DEBOUNCE_MS, useMainFolderTarget } from '../useMainFolderTarget';
import type { MainFolderReorganizePreview, ReorganizeChange } from '../../../../../types/reorganize';

const MAIN: ReorganizeChange = { kind: 'mainFolder', tvFolder: 'TV Shows' };
const preview = (target: string): MainFolderReorganizePreview => ({
  kind: 'mainFolder', label: 'the main folder', needed: true, change: { kind: 'mainFolder', tvFolder: 'TV Shows' },
  totals: { directories: 1, videos: 2 }, items: [], itemsMore: 0, problems: [], problemsMore: 0, watchState: [], blocked: null,
  videosFolders: [target],
  mainFolder: {
    target, targetExists: false, tvFolder: 'TV Shows', settings: { channels: 0, playlists: 0, isDefault: true },
    directories: [], rootFiles: 0, joins: [], stays: [], staysMore: 0, totals: { directories: 1, videos: 2 },
  },
});

function renderTarget(change: ReorganizeChange | null = MAIN, open = true) {
  return renderHook(
    (props: { change: ReorganizeChange | null; open: boolean }) => useMainFolderTarget(props.change, props.open),
    { initialProps: { change, open } },
  );
}

describe('useMainFolderTarget', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const learned = () => {
    const view = renderTarget();
    act(() => view.result.current.learn(preview('Videos')));
    return view;
  };
  const type = (view: ReturnType<typeof renderTarget>, value: string) => act(() => view.result.current.setValue(value));
  const rest = () => act(() => { jest.advanceTimersByTime(TARGET_PREVIEW_DEBOUNCE_MS); });

  test('is hidden until the first preview names the server\'s choice, which it then holds', () => {
    const view = renderTarget();
    expect(view.result.current.shown).toBe(false);
    act(() => view.result.current.learn(preview('Videos 2')));
    expect(view.result.current.shown).toBe(true);
    expect(view.result.current.value).toBe('Videos 2');
    expect(view.result.current.change).toBe(MAIN);
  });

  test('a typed name becomes the target only once typing rests', () => {
    const view = learned();
    type(view, ' Media ');
    expect(view.result.current.pending).toBe(true);
    expect(view.result.current.change).toEqual(MAIN);
    expect(view.result.current.folderName).toBe('Media');

    rest();

    expect(view.result.current.pending).toBe(false);
    expect(view.result.current.change).toEqual({ ...MAIN, target: 'Media' });
    expect(view.result.current.named).toBe(true);
  });

  test.each(['videos', '', '   '])('%p (the server\'s choice or nothing) sends no target', (typed) => {
    const view = learned();
    type(view, typed);
    rest();
    expect(view.result.current.change).toEqual(MAIN);
    expect(view.result.current.named).toBe(false);
  });

  test('a later preview never changes the server\'s choice', () => {
    const view = learned();
    type(view, 'Media');
    rest();
    act(() => view.result.current.learn(preview('Media')));
    type(view, '');
    expect(view.result.current.folderName).toBe('Videos');
  });

  test('a new review starts from the server\'s choice again', () => {
    const view = learned();
    type(view, 'Media');
    rest();
    view.rerender({ change: MAIN, open: false });
    view.rerender({ change: MAIN, open: true });
    expect(view.result.current.shown).toBe(false);
    expect(view.result.current.change).toBe(MAIN);
  });

  test('another kind of change passes through and shows no field', () => {
    const channel: ReorganizeChange = { kind: 'channel', channelId: 'UC1', layout: 'tv' };
    const view = renderTarget(channel);
    expect(view.result.current.change).toBe(channel);
    expect(view.result.current.shown).toBe(false);
    expect(view.result.current.pending).toBe(false);
  });
});
