import React from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChannelTitleShows, TitleShow, TitleShowConflict } from '../../../../../types/titleShows';
import { ChannelTvState } from '../../../../../types/tvShows';
import { ReorganizeChange } from '../../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../../../shared/Reorganize/reorganizeErrors';

const mockHook = {
  data: null as ChannelTitleShows | null,
  loading: false,
  error: null as string | null,
  refetch: jest.fn(),
  createShow: jest.fn(),
  updateShow: jest.fn(),
  retireShow: jest.fn(),
  restoreShow: jest.fn(),
  reorderShows: jest.fn(),
  setShowOnly: jest.fn(),
  takeDuplicateCopy: jest.fn(),
  recheck: jest.fn(),
};
const mockUseTitleShows = jest.fn();
jest.mock('../../../hooks/useTitleShows', () => ({
  ...jest.requireActual('../../../hooks/useTitleShows'),
  useTitleShows: (...args: unknown[]) => mockUseTitleShows(...args),
}));

const mockDeleteVideos = jest.fn();
jest.mock('../../../../shared/useVideoDeletion', () => ({ useVideoDeletion: () => ({ deleteVideos: mockDeleteVideos }) }));

const mockTypedForm = {
  name: 'Typed', folderName: 'Typed folder', excludeText: 'Clip',
  patterns: [{ text: 'Typed {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 2, episodeSource: 'title' }],
  seasonRows: [{ season: '2', name: 'Second' }],
};
const mockEditorProps = jest.fn();
jest.mock('../TitleShowEditorDialog', () => ({
  __esModule: true,
  default: function MockEditor(props: {
    open: boolean;
    drafts: unknown;
    onClose: () => void;
    onRestore?: (showId: number) => Promise<void>;
    onReviewMove: (change: unknown, form: unknown) => void;
  }) {
    const React = require('react');
    mockEditorProps(props);
    if (!props.open) return null;
    return React.createElement('div', null,
      React.createElement('div', { 'data-testid': 'editor' }, JSON.stringify(props.drafts)),
      React.createElement('button', { type: 'button', onClick: () => { void props.onRestore?.(5); } }, 'Restore the removed show'),
      React.createElement('button', { type: 'button', onClick: props.onClose }, 'Close the editor'),
      React.createElement('button', {
        type: 'button',
        onClick: () => props.onReviewMove({ kind: 'titleShows', channelId: 'UC1', shows: [{ name: 'Edited', patterns: [] }] }, mockTypedForm),
      }, 'Save that moves files'));
  },
}));

import TitleShowsSection from '../TitleShowsSection';

function show(id: number, extra: Partial<TitleShow> = {}): TitleShow {
  return {
    id, name: `Show ${id}`, folderName: `Show ${id}`, libraryFolder: 'TV Shows', position: id, retired: false, excludeTerms: [],
    seasonNames: {}, counts: { episodes: 4, downloaded: 2, duplicates: 0, unsupported: 0 },
    patterns: [{ text: 'Ep {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title', compiledRegex: 'x' }],
    ...extra,
  };
}

const DUPLICATE: TitleShowConflict = {
  youtubeId: 'JN49nXLOqQI', kind: 'duplicate', showId: 3, duplicateOf: 'y7xVT7DTt2k', season: 1, episode: 20, message: null,
  suppressed: true, title: 'Re-upload', downloaded: false, videoId: null, duplicateOfTitle: 'Original',
};

const STATE: ChannelTitleShows = {
  tvChannel: true,
  libraryFolder: 'TV Shows',
  shows: [show(3), show(4), show(5, { retired: true })],
  conflicts: [],
  showOnlyDownloads: false,
};

const TV: ChannelTvState = {
  layout: 'tv',
  libraryFolder: 'TV Shows',
  folderPath: null,
  show: { name: 'Beyblade Official', folderName: 'Beyblade Official', libraryFolder: 'TV Shows', path: '/data/__TV Shows/Beyblade Official' },
  tvFolders: ['TV Shows'],
  defaultFolder: '',
  hasDownloads: true,
  canSwitch: true,
};
const VIDEOS_TV: ChannelTvState = { ...TV, layout: 'videos', libraryFolder: 'Kids', show: null };
const RESTING: ChannelTitleShows = { ...STATE, tvChannel: false, libraryFolder: null, shows: [show(3), show(4, { retired: true })] };

const INTRO = 'Series inside this channel, built from video titles such as "Hermitcraft 10: Episode 43". The first show whose '
  + 'pattern matches a title takes the video; every other video stays in Beyblade Official\'s own show.';
const NEEDS_TV_LINE = 'Shows need this channel to be a TV show. Switch it to TV show above first.';
const RESTING_LINE = 'This channel\'s shows rest while it is saved as Videos. They and their episode numbers are kept, and '
  + 'apply again when you switch it back to TV show.';

describe('TitleShowsSection', () => {
  const onReviewMove = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockHook.data = STATE;
    mockHook.error = null;
    mockUseTitleShows.mockImplementation(() => mockHook);
    Object.values(mockHook).forEach((value) => {
      if (jest.isMockFunction(value)) value.mockResolvedValue(undefined);
    });
  });

  const renderSection = (props: Partial<React.ComponentProps<typeof TitleShowsSection>> = {}) => render(
    <TitleShowsSection token="token" channelId="UC1" channelName="Beyblade Official" tv={TV} onReviewMove={onReviewMove} {...props} />
  );

  describe('a TV channel', () => {
    test('loads the channel\'s shows', () => {
      renderSection();
      expect(mockUseTitleShows).toHaveBeenCalledWith('UC1', 'token', true);
    });

    test('introduces the shows with the channel\'s own show', () => {
      renderSection();
      expect(screen.getByText('Shows in this channel')).toBeInTheDocument();
      expect(screen.getByText(INTRO)).toBeInTheDocument();
    });

    test('lists the active shows in the channel\'s TV shows folder, and the removed ones', () => {
      renderSection();
      expect(screen.getByRole('button', { name: 'Edit Show 3' })).toBeInTheDocument();
      expect(screen.getByText('__TV Shows/Show 3')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Restore Show 5' })).toBeInTheDocument();
    });

    test('opens the editor for a new show with the channel\'s shows as drafts', () => {
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
      const drafts = JSON.parse(screen.getByTestId('editor').textContent || '[]');
      expect(drafts.map((draft: { id: number }) => draft.id)).toEqual([3, 4]);
      expect(drafts[0]).not.toHaveProperty('counts');
      expect(drafts[0]).not.toHaveProperty('libraryFolder');
    });

    test('gives the editor each show\'s stored poster choice in its draft, unchanged', () => {
      mockHook.data = { ...STATE, shows: [show(3, { poster: { source: 'episode', youtubeId: 'abc123DEF45' } }), show(4, { poster: { source: 'channel', youtubeId: null } })] };
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
      const drafts = JSON.parse(screen.getByTestId('editor').textContent || '[]');
      expect(drafts.map((draft: { poster: unknown }) => draft.poster)).toEqual([
        { source: 'episode', youtubeId: 'abc123DEF45' }, { source: 'channel', youtubeId: null },
      ]);
    });

    test('sends no poster for a show whose answer has none, so the stored choice stays', () => {
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
      const drafts = JSON.parse(screen.getByTestId('editor').textContent || '[]');
      expect(drafts[0]).not.toHaveProperty('poster');
    });

    test('gives the editor the channel\'s TV shows folder and whether Plex is connected', () => {
      renderSection({ plexConnected: true });
      fireEvent.click(screen.getByRole('button', { name: 'Edit Show 3' }));
      expect(mockEditorProps).toHaveBeenLastCalledWith(expect.objectContaining({
        open: true, tvFolder: 'TV Shows', channelName: 'Beyblade Official', plexConnected: true,
      }));
    });

    test('reorders the shows', async () => {
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Move Show 3 down' }));
      await waitFor(() => expect(mockHook.reorderShows).toHaveBeenCalledWith([4, 3]));
    });

    test('hands the review to the settings dialog when removing a show moves downloaded videos', async () => {
      const change: ReorganizeChange = { kind: 'titleShows', channelId: 'UC1', shows: [] };
      mockHook.retireShow.mockRejectedValueOnce(new ReorganizeRequiredError('Review the move first.', change));
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Remove Show 3' }));
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(onReviewMove).toHaveBeenCalledWith(change));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('closes the editor and hands the review over when its save moves downloaded videos', () => {
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save that moves files' }));
      expect(onReviewMove).toHaveBeenCalledWith(
        { kind: 'titleShows', channelId: 'UC1', shows: [{ name: 'Edited', patterns: [] }] },
        { onCancelled: expect.any(Function) }
      );
      expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
    });

    test('shows a refused action', async () => {
      mockHook.restoreShow.mockRejectedValueOnce(new Error('A move is running for this channel.'));
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Restore Show 5' }));
      expect(await screen.findByText('A move is running for this channel.')).toBeInTheDocument();
    });

    test('hands the review over when the editor restores a removed show whose videos move', async () => {
      const change: ReorganizeChange = { kind: 'titleShows', channelId: 'UC1', shows: [] };
      mockHook.restoreShow.mockRejectedValueOnce(new ReorganizeRequiredError('Review the move first.', change));
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
      fireEvent.click(screen.getByRole('button', { name: 'Restore the removed show' }));
      await waitFor(() => expect(onReviewMove).toHaveBeenCalledWith(change));
    });

    test('shows a refused restore from the editor', async () => {
      mockHook.restoreShow.mockRejectedValueOnce(new Error('That show isn\'t removed.'));
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
      fireEvent.click(screen.getByRole('button', { name: 'Restore the removed show' }));
      expect(await screen.findByText('That show isn\'t removed.')).toBeInTheDocument();
    });

    test('limits downloads to the shows', async () => {
      renderSection();
      expect(screen.getByText('Channel downloads skip videos no show takes. Download All queues only show episodes.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Only download videos that belong to a show' }));
      await waitFor(() => expect(mockHook.setShowOnly).toHaveBeenCalledWith(true));
    });

    test('keeps the show-only switch off without shows', () => {
      mockHook.data = { ...STATE, shows: [] };
      renderSection();
      expect(screen.getByRole('checkbox', { name: 'Only download videos that belong to a show' })).toBeDisabled();
      expect(screen.getByText('No shows yet. Add one for a series this channel uploads.')).toBeInTheDocument();
    });

    test('locks every control while the settings save', () => {
      renderSection({ disabled: true });
      expect(screen.getByRole('button', { name: 'Add show' })).toBeDisabled();
      expect(screen.getByRole('checkbox', { name: 'Only download videos that belong to a show' })).toBeDisabled();
    });

    test('uses a duplicate\'s copy', async () => {
      mockHook.data = { ...STATE, conflicts: [DUPLICATE] };
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Use this copy instead' }));
      await waitFor(() => expect(mockHook.takeDuplicateCopy).toHaveBeenCalledWith('JN49nXLOqQI'));
    });

    test('checks titles that could not be checked again', async () => {
      mockHook.data = { ...STATE, conflicts: [{ ...DUPLICATE, kind: 'classification_error', showId: null, duplicateOf: null }] };
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
      await waitFor(() => expect(mockHook.recheck).toHaveBeenCalled());
    });

    test('opens the episode assignment for a video that is not a duplicate, and reloads after a save', () => {
      mockHook.data = { ...STATE, conflicts: [DUPLICATE] };
      const renderAssignDialog = jest.fn(({ conflict, onSaved }: { conflict: TitleShowConflict; onSaved: () => void }) => (
        <button type="button" onClick={onSaved}>{`Assign ${conflict.youtubeId}`}</button>
      ));
      renderSection({ renderAssignDialog });
      expect(screen.queryByRole('button', { name: 'Assign JN49nXLOqQI' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Not a duplicate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Assign JN49nXLOqQI' }));
      expect(mockHook.refetch).toHaveBeenCalledTimes(1);
    });

    test('closes the episode assignment', () => {
      mockHook.data = { ...STATE, conflicts: [DUPLICATE] };
      renderSection({
        renderAssignDialog: ({ onClose }) => <button type="button" onClick={onClose}>Close assignment</button>,
      });
      fireEvent.click(screen.getByRole('button', { name: 'Not a duplicate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Close assignment' }));
      expect(screen.queryByRole('button', { name: 'Close assignment' })).not.toBeInTheDocument();
    });

    test('offers no hand assignment until one is wired in', () => {
      mockHook.data = { ...STATE, conflicts: [DUPLICATE] };
      renderSection();
      expect(screen.queryByRole('button', { name: 'Not a duplicate' })).not.toBeInTheDocument();
    });

    test('deletes a downloaded duplicate after confirming, then reloads', async () => {
      mockDeleteVideos.mockResolvedValueOnce({ success: true, deleted: [8], failed: [] });
      mockHook.data = { ...STATE, conflicts: [{ ...DUPLICATE, downloaded: true, videoId: 8, suppressed: false }] };
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Delete this copy' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Delete Video' }));
      await waitFor(() => expect(mockHook.refetch).toHaveBeenCalled());
      expect(mockDeleteVideos).toHaveBeenCalledWith([8], 'token');
    });

    test('shows why a duplicate could not be deleted', async () => {
      mockDeleteVideos.mockResolvedValueOnce({ success: false, deleted: [], failed: [{ videoId: 8, error: 'File is locked' }] });
      mockHook.data = { ...STATE, conflicts: [{ ...DUPLICATE, downloaded: true, videoId: 8, suppressed: false }] };
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Delete this copy' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Delete Video' }));
      expect(await screen.findByText('File is locked')).toBeInTheDocument();
    });

    test('reports a failed load', () => {
      mockHook.data = null;
      mockHook.error = 'Failed to load the channel\'s shows';
      renderSection();
      expect(screen.getByText('Failed to load the channel\'s shows')).toBeInTheDocument();
    });

    test('waits for the shows', () => {
      mockHook.data = null;
      renderSection();
      expect(screen.getByRole('progressbar')).toBeInTheDocument();
    });
  });

  test('shows nothing until the channel\'s TV state is known', () => {
    renderSection({ tv: null });
    expect(screen.queryByText('Shows in this channel')).not.toBeInTheDocument();
  });

  describe('a change of the channel\'s layout or TV shows folder', () => {
    const rerenderWith = (view: ReturnType<typeof renderSection>, tv: ChannelTvState | null) => view.rerender(
      <TitleShowsSection token="token" channelId="UC1" channelName="Beyblade Official" tv={tv} onReviewMove={onReviewMove} />
    );

    test('does not load the shows again on the first render', () => {
      renderSection();
      expect(mockHook.refetch).not.toHaveBeenCalled();
    });

    test('does not load the shows again when the TV state first arrives', () => {
      const view = renderSection({ tv: null });
      rerenderWith(view, TV);
      expect(mockHook.refetch).not.toHaveBeenCalled();
    });

    test('loads the shows again once for another TV shows folder', () => {
      const view = renderSection();
      rerenderWith(view, { ...TV, libraryFolder: 'TV Shows 2' });
      rerenderWith(view, { ...TV, libraryFolder: 'TV Shows 2', hasDownloads: false });
      expect(mockHook.refetch).toHaveBeenCalledTimes(1);
    });

    test('loads the shows again once for a switch to Videos', () => {
      const view = renderSection();
      rerenderWith(view, VIDEOS_TV);
      expect(mockHook.refetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('a switch between Videos and TV show while the dialog is open', () => {
    const startOnTv = () => {
      const view = renderSection();
      const switchTo = (tv: ChannelTvState) => view.rerender(
        <TitleShowsSection token="token" channelId="UC1" channelName="Beyblade Official" tv={tv} onReviewMove={onReviewMove} />
      );
      return { switchTo };
    };

    test('offers no Add show right after a switch to Videos', () => {
      const { switchTo } = startOnTv();
      switchTo(VIDEOS_TV);
      expect(screen.queryByRole('button', { name: 'Add show' })).not.toBeInTheDocument();
      expect(screen.getByText(RESTING_LINE)).toBeInTheDocument();
    });

    test('closes an open editor, and does not open it again on the way back', () => {
      const { switchTo } = startOnTv();
      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));
      switchTo(VIDEOS_TV);
      expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
      switchTo(TV);
      expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
    });

    test('closes an inline remove confirmation', () => {
      const { switchTo } = startOnTv();
      fireEvent.click(screen.getByRole('button', { name: 'Remove Show 3' }));
      expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
      switchTo(VIDEOS_TV);
      switchTo(TV);
      expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    });

    test('closes an open delete confirmation', async () => {
      mockHook.data = { ...STATE, conflicts: [{ ...DUPLICATE, downloaded: true, videoId: 8, suppressed: false }] };
      const { switchTo } = startOnTv();
      fireEvent.click(screen.getByRole('button', { name: 'Delete this copy' }));
      expect(await screen.findByRole('button', { name: 'Delete Video' })).toBeInTheDocument();
      switchTo(VIDEOS_TV);
      switchTo(TV);
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Video' })).not.toBeInTheDocument());
    });
  });

  describe('telling the settings dialog a change was saved', () => {
    const ERROR_CONFLICT: TitleShowConflict = { ...DUPLICATE, youtubeId: 'errerrerr01', kind: 'classification_error', showId: null, duplicateOf: null };
    const clickButton = (name: string) => () => fireEvent.click(screen.getByRole('button', { name }));
    const DOWNLOADED_DUPLICATE: TitleShowConflict = { ...DUPLICATE, downloaded: true, videoId: 8, suppressed: false };

    test.each([
      ['a reorder', clickButton('Move Show 3 down'), 'reorderShows'],
      ['a removal', () => { clickButton('Remove Show 3')(); clickButton('Remove')(); }, 'retireShow'],
      ['a restore', clickButton('Restore Show 5'), 'restoreShow'],
      ['the show-only switch', () => fireEvent.click(screen.getByRole('checkbox', { name: 'Only download videos that belong to a show' })), 'setShowOnly'],
      ['a duplicate\'s copy used', clickButton('Use this copy instead'), 'takeDuplicateCopy'],
      ['a check of the titles', clickButton('Check again'), 'recheck'],
    ] as Array<[string, () => void, keyof typeof mockHook]>)('after %s', async (_name, trigger, method) => {
      mockHook.data = { ...STATE, conflicts: [DUPLICATE, ERROR_CONFLICT] };
      const onChanged = jest.fn();
      renderSection({ onChanged });

      trigger();

      await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
      expect(mockHook[method]).toHaveBeenCalledTimes(1);
    });

    test('after an editor save', async () => {
      const onChanged = jest.fn();
      renderSection({ onChanged });
      fireEvent.click(screen.getByRole('button', { name: 'Edit Show 3' }));
      const { onSave } = mockEditorProps.mock.calls[mockEditorProps.mock.calls.length - 1][0];

      await act(async () => { await onSave({ id: 3, name: 'Show 3', patterns: [] }); });

      expect(mockHook.updateShow).toHaveBeenCalledWith(3, { id: 3, name: 'Show 3', patterns: [] });
      expect(onChanged).toHaveBeenCalledTimes(1);
    });

    test('after a deleted duplicate copy', async () => {
      mockDeleteVideos.mockResolvedValueOnce({ success: true, deleted: [8], failed: [] });
      mockHook.data = { ...STATE, conflicts: [DOWNLOADED_DUPLICATE] };
      const onChanged = jest.fn();
      renderSection({ onChanged });
      fireEvent.click(screen.getByRole('button', { name: 'Delete this copy' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Delete Video' }));
      await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    });

    test('after a saved episode assignment', () => {
      mockHook.data = { ...STATE, conflicts: [DUPLICATE] };
      const onChanged = jest.fn();
      renderSection({ onChanged, renderAssignDialog: ({ onSaved }) => <button type="button" onClick={onSaved}>Assigned</button> });
      fireEvent.click(screen.getByRole('button', { name: 'Not a duplicate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Assigned' }));
      expect(onChanged).toHaveBeenCalledTimes(1);
    });

    test('not after a refused change', async () => {
      mockHook.reorderShows.mockRejectedValueOnce(new Error('A move is running for this channel.'));
      const onChanged = jest.fn();
      renderSection({ onChanged });
      fireEvent.click(screen.getByRole('button', { name: 'Move Show 3 down' }));
      expect(await screen.findByText('A move is running for this channel.')).toBeInTheDocument();
      expect(onChanged).not.toHaveBeenCalled();
    });

    test('not when a change hands its review over', async () => {
      mockHook.retireShow.mockRejectedValueOnce(new ReorganizeRequiredError('Review the move first.', { kind: 'titleShows', channelId: 'UC1', shows: [] }));
      const onChanged = jest.fn();
      renderSection({ onChanged });
      fireEvent.click(screen.getByRole('button', { name: 'Remove Show 3' }));
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(onReviewMove).toHaveBeenCalledTimes(1));
      expect(onChanged).not.toHaveBeenCalled();
    });
  });

  describe('an editor save whose move review is closed without a move', () => {
    const lastEditor = () => mockEditorProps.mock.calls[mockEditorProps.mock.calls.length - 1][0];
    const handOverFrom = (opener: string): (() => void) => {
      fireEvent.click(screen.getByRole('button', { name: opener }));
      fireEvent.click(screen.getByRole('button', { name: 'Save that moves files' }));
      return onReviewMove.mock.calls[onReviewMove.mock.calls.length - 1][1].onCancelled;
    };
    const rerenderWith = (view: ReturnType<typeof renderSection>, props: Partial<React.ComponentProps<typeof TitleShowsSection>>) => view.rerender(
      <TitleShowsSection token="token" channelId="UC1" channelName="Beyblade Official" tv={TV} onReviewMove={onReviewMove} {...props} />
    );

    test('reopens a new show with every typed value', () => {
      renderSection();
      const cancelled = handOverFrom('Add show');
      expect(screen.queryByTestId('editor')).not.toBeInTheDocument();

      act(() => cancelled());

      expect(lastEditor()).toEqual(expect.objectContaining({ open: true, show: null, initialForm: mockTypedForm }));
    });

    test('reopens the edited show with its changes', () => {
      renderSection();
      const cancelled = handOverFrom('Edit Show 3');

      act(() => cancelled());

      expect(lastEditor()).toEqual(expect.objectContaining({ open: true, show: expect.objectContaining({ id: 3 }), initialForm: mockTypedForm }));
    });

    test('keeps nothing once the move started: the next Add show is blank', () => {
      renderSection();
      handOverFrom('Add show');

      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));

      expect(lastEditor()).toEqual(expect.objectContaining({ open: true, show: null, initialForm: null }));
    });

    test('starts blank again once the reopened editor is closed', () => {
      renderSection();
      const cancelled = handOverFrom('Add show');
      act(() => cancelled());
      fireEvent.click(screen.getByRole('button', { name: 'Close the editor' }));

      fireEvent.click(screen.getByRole('button', { name: 'Add show' }));

      expect(lastEditor()).toEqual(expect.objectContaining({ open: true, initialForm: null }));
    });

    test('keeps no draft for a removal that needs a move', async () => {
      mockHook.retireShow.mockRejectedValueOnce(new ReorganizeRequiredError('Review the move first.', { kind: 'titleShows', channelId: 'UC1', shows: [] }));
      renderSection();
      fireEvent.click(screen.getByRole('button', { name: 'Remove Show 3' }));
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
      await waitFor(() => expect(onReviewMove).toHaveBeenCalledTimes(1));
      expect(onReviewMove.mock.calls[0]).toHaveLength(1);
    });

    test('drops the draft when the channel switches layout meanwhile', () => {
      const view = renderSection();
      const cancelled = handOverFrom('Add show');
      rerenderWith(view, { tv: VIDEOS_TV });
      rerenderWith(view, { tv: TV });

      act(() => cancelled());

      expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
    });

    test('drops the draft of another channel', () => {
      const view = renderSection();
      const cancelled = handOverFrom('Add show');
      rerenderWith(view, { channelId: 'UC2' });

      act(() => cancelled());

      expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
    });
  });

  describe('a channel saved as Videos', () => {
    test('with no shows says shows need a TV show, and offers nothing else', () => {
      mockHook.data = { ...RESTING, shows: [] };
      renderSection({ tv: VIDEOS_TV });
      expect(screen.getByText(NEEDS_TV_LINE)).toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.queryByText(INTRO)).not.toBeInTheDocument();
    });

    test('with only removed shows says shows need a TV show', () => {
      mockHook.data = { ...RESTING, shows: [show(4, { retired: true })] };
      renderSection({ tv: VIDEOS_TV });
      expect(screen.getByText(NEEDS_TV_LINE)).toBeInTheDocument();
      expect(screen.queryByText('Show 4')).not.toBeInTheDocument();
    });

    test('with stored shows lists them read-only with their counts', () => {
      mockHook.data = { ...RESTING, conflicts: [DUPLICATE], showOnlyDownloads: true };
      renderSection({ tv: VIDEOS_TV });
      expect(screen.getByText(RESTING_LINE)).toBeInTheDocument();
      const list = screen.getByRole('list', { name: 'Shows' });
      expect(within(list).getByText('Show 3')).toBeInTheDocument();
      expect(within(list).getByText('4 episodes, 2 downloaded')).toBeInTheDocument();
      expect(screen.queryByText('Show 4')).not.toBeInTheDocument();
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.queryByText('Duplicates and errors')).not.toBeInTheDocument();
    });
  });
});
