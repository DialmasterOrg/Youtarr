import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { PreviewEpisode, PreviewShow, TitleShow, TitleShowDraft, TitleShowPreview } from '../../../../../types/titleShows';
import { ReorganizeChange } from '../../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../../../shared/Reorganize/reorganizeErrors';
import { ShowFolderTakenError } from '../../../hooks/useTitleShows';

const mockPreviewHook = jest.fn();
jest.mock('../../../hooks/useTitleShowPreview', () => ({
  useTitleShowPreview: (...args: unknown[]) => mockPreviewHook(...args),
}));
jest.mock('../TitleShowPreviewTabs', () => ({
  __esModule: true,
  default: function MockTabs(props: { showKey: string; channelName: string }) {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'preview-tabs' }, `${props.showKey} ${props.channelName}`);
  },
}));

import TitleShowEditorDialog from '../TitleShowEditorDialog';
import type { TitleShowForm } from '../useTitleShowForm';

const SHOW: TitleShow = {
  id: 3, name: 'Beyblade', folderName: 'Beyblade', libraryFolder: 'TV Shows', position: 0, retired: false,
  excludeTerms: ['Official Clip'], seasonNames: { 2: 'V-Force' }, counts: null,
  patterns: [{ text: 'BEYBLADE EN Episode {episode}: {title}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title', compiledRegex: '(?i)x' }],
};
const OTHER: TitleShowDraft = { id: 4, name: 'Clips', patterns: [{ text: '{title} | Clip', kind: 'simple', seasonSource: 'fixed', seasonFixed: 0, episodeSource: 'order' }] };
const CHANGE: ReorganizeChange = { kind: 'titleShows', channelId: 'UC1', shows: [] };

function renderEditor(props: Partial<React.ComponentProps<typeof TitleShowEditorDialog>> = {}) {
  const handlers = { onClose: jest.fn(), onSave: jest.fn().mockResolvedValue(undefined), onReviewMove: jest.fn(), onRestore: jest.fn() };
  render(
    <TitleShowEditorDialog
      open
      token="token"
      channelId="UC1"
      channelName="Beyblade Official"
      tvFolder="TV Shows"
      show={null}
      drafts={[OTHER]}
      {...handlers}
      {...props}
    />
  );
  return handlers;
}

function fillNewShow() {
  fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade' } });
  fireEvent.change(screen.getByLabelText('Pattern 1'), { target: { value: 'Ep {episode}' } });
}

function previewOf(titles: string[], shows: PreviewShow[] = []): TitleShowPreview {
  return {
    knownVideos: titles.length, shows, duplicates: [], gaps: [], unsupported: [],
    unmatched: { count: titles.length, videos: titles.map((title, index) => ({ youtubeId: `v${index}`, title, downloaded: false })) },
    changes: [], changeCount: 0, staysOutside: 0, filesToMove: 0, compiled: [],
  };
}

// The preview of the channel's other shows answers the call without the new show; the editor's own preview the other.
function mockPreviews(others: TitleShowPreview | null, own: TitleShowPreview | null = null, ownCurrent = false) {
  mockPreviewHook.mockImplementation((_channelId: string, _token: string, shows: TitleShowDraft[]) => (
    shows.some((entry) => entry.id === undefined)
      ? { preview: own, loading: false, error: null, current: ownCurrent }
      : { preview: others, loading: false, error: null, current: true }
  ));
}

const FINAL_LIFE = ['Final Life: Episode 7 - THE SIEGE!', 'Final Life: Episode 8 - Night'];
const BUILD_BATTLE = ['Build Battle #12', 'Build Battle #13'];
const HERMITCRAFT = ['Hermitcraft 9: Episode 1 - Start', 'Hermitcraft 10: Episode 43 - The Big Build'];

describe('TitleShowEditorDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPreviewHook.mockReturnValue({ preview: null, loading: false, error: null, current: false });
  });

  test('offers regex mode once the preview has compiled the patterns as they are', () => {
    mockPreviewHook.mockReturnValue({
      preview: { compiled: [{ key: 'title:3', patterns: ['(?i)x'] }], shows: [] }, loading: false, error: null, current: true,
    });
    renderEditor({ show: SHOW });
    expect(screen.getByRole('button', { name: 'Edit as regular expression' })).toBeEnabled();
  });

  test('holds regex mode back while the preview is out of date', () => {
    mockPreviewHook.mockReturnValue({
      preview: { compiled: [{ key: 'title:3', patterns: ['(?i)x'] }], shows: [] }, loading: false, error: null, current: false,
    });
    renderEditor({ show: SHOW });
    expect(screen.getByRole('button', { name: 'Edit as regular expression' })).toBeDisabled();
  });

  test('previews a new show after the channel\'s other shows', () => {
    renderEditor();
    fillNewShow();
    const [, , shows] = mockPreviewHook.mock.calls[mockPreviewHook.mock.calls.length - 1];
    expect(shows).toEqual([OTHER, expect.objectContaining({ name: 'Beyblade' })]);
    expect(screen.getByTestId('preview-tabs')).toHaveTextContent('new:1 Beyblade Official');
  });

  test('previews only a show that can be saved', () => {
    renderEditor();
    expect(mockPreviewHook).toHaveBeenLastCalledWith('UC1', 'token', expect.any(Array), { enabled: false, suggestionTitles: true });
    expect(screen.getByText('Name the show and write a pattern to preview it.')).toBeInTheDocument();
  });

  test('edits an existing show in place', () => {
    renderEditor({ show: SHOW, drafts: [{ id: 3, name: 'Beyblade', patterns: [] }, OTHER] });
    expect(screen.getByLabelText('Show name')).toHaveValue('Beyblade');
    expect(screen.getByLabelText('Exclude titles containing')).toHaveValue('Official Clip');
    expect(screen.getByTestId('preview-tabs')).toHaveTextContent('title:3');
    const [, , shows] = mockPreviewHook.mock.calls[mockPreviewHook.mock.calls.length - 1];
    expect(shows.map((draft: TitleShowDraft) => draft.id)).toEqual([3, 4]);
  });

  test('saves the show as a draft with no folder choice', async () => {
    const { onSave, onClose } = renderEditor({ show: SHOW, drafts: [{ id: 3, name: 'Beyblade', patterns: [] }] });
    fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({
      id: 3,
      name: 'Beyblade',
      folderName: 'Beyblade',
      excludeTerms: ['Official Clip'],
      seasonNames: { 2: 'V-Force' },
      patterns: [{ text: 'BEYBLADE EN Episode {episode}: {title}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
      poster: { source: 'first', youtubeId: null },
    }));
    expect(onClose).toHaveBeenCalled();
  });

  test('has no folder choice and no TV folder warning', () => {
    renderEditor({ show: SHOW });
    expect(screen.queryByLabelText('TV folder')).not.toBeInTheDocument();
    expect(screen.queryByText(/Set up a TV folder first/)).not.toBeInTheDocument();
  });

  test('says where the show\'s episodes are saved', () => {
    renderEditor({ show: SHOW });
    expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade/.')).toBeInTheDocument();
  });

  test('follows the folder name as it is typed', () => {
    renderEditor({ show: SHOW });
    fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'Beyblade Metal' } });
    expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade Metal/.')).toBeInTheDocument();
  });

  describe('a new show\'s folder', () => {
    const DEFAULT_PLACEHOLDER = 'The channel\'s name, then the show\'s name';
    const PREFIX_HELPER = 'Starts with the channel\'s name, so shows of two channels never share a folder.';
    const previewWithFolder = (current: boolean) => ({
      preview: {
        compiled: [], unmatched: { count: 0, videos: [] },
        shows: [{ key: 'new:1', folderName: 'Beyblade Official - Beyblade', episodes: [], truncated: false }],
      },
      loading: false, error: null, current,
    });

    test('says nothing about the folder before the preview answers it', () => {
      renderEditor();
      fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade' } });
      expect(screen.queryByText(/Episodes are saved in/)).not.toBeInTheDocument();
      expect(screen.getByLabelText('Folder name')).toHaveAttribute('placeholder', DEFAULT_PLACEHOLDER);
      expect(screen.getByText(PREFIX_HELPER)).toBeInTheDocument();
    });

    test('shows the folder the server gives it', () => {
      mockPreviewHook.mockReturnValue(previewWithFolder(true));
      renderEditor();
      fillNewShow();
      expect(screen.getByLabelText('Folder name')).toHaveAttribute('placeholder', 'Beyblade Official - Beyblade');
      expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade Official - Beyblade/.')).toBeInTheDocument();
      expect(screen.getByText(PREFIX_HELPER)).toBeInTheDocument();
    });

    test('shows no folder from a preview that is out of date', () => {
      mockPreviewHook.mockReturnValue(previewWithFolder(false));
      renderEditor();
      fillNewShow();
      expect(screen.queryByText(/Episodes are saved in/)).not.toBeInTheDocument();
      expect(screen.getByLabelText('Folder name')).toHaveAttribute('placeholder', DEFAULT_PLACEHOLDER);
    });

    test('uses a typed folder name as typed, without the helper', () => {
      renderEditor();
      fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade' } });
      fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'Beyblade Metal' } });
      expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade Metal/.')).toBeInTheDocument();
      expect(screen.queryByText(PREFIX_HELPER)).not.toBeInTheDocument();
    });

    test('keeps an existing show\'s stored folder when its field is emptied', () => {
      renderEditor({ show: { ...SHOW, folderName: 'Beyblade Classic' } });
      fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: '' } });
      expect(screen.getByLabelText('Folder name')).toHaveAttribute('placeholder', 'Beyblade Classic');
      expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade Classic/.')).toBeInTheDocument();
      expect(screen.queryByText(PREFIX_HELPER)).not.toBeInTheDocument();
    });
  });

  test('needs a name before saving, and says so', () => {
    renderEditor();
    expect(screen.getByRole('button', { name: 'Save show' })).toBeDisabled();
    expect(screen.getByText('Name the show.')).toBeInTheDocument();
  });

  test('needs a pattern before saving, and says so', () => {
    renderEditor();
    fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade' } });
    expect(screen.getByRole('button', { name: 'Save show' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save show' })).toHaveAccessibleDescription('Write a pattern.');
    expect(screen.queryByText('Name the show.')).not.toBeInTheDocument();
  });

  test('needs valid season names before saving, and says so', () => {
    renderEditor({ show: { ...SHOW, seasonNames: {} } });
    fireEvent.click(screen.getByRole('button', { name: 'Name a season' }));
    fireEvent.change(screen.getByLabelText('Season number of row 1'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Name of season 250'), { target: { value: 'Too far' } });
    expect(screen.getByRole('button', { name: 'Save show' })).toBeDisabled();
    expect(screen.getByText('Fix the season names.')).toBeInTheDocument();
  });

  test('gives no reason when Save is available', () => {
    renderEditor({ show: SHOW });
    expect(screen.getByRole('button', { name: 'Save show' })).toBeEnabled();
    expect(screen.queryByText(/^(Name the show|Write a pattern|Fix the season names)\.$/)).not.toBeInTheDocument();
  });

  test('adds and removes patterns', () => {
    renderEditor({ show: SHOW });
    fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
    expect(screen.getByLabelText('Pattern 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove pattern 2' }));
    expect(screen.queryByLabelText('Pattern 2')).not.toBeInTheDocument();
  });

  test('reorders patterns', () => {
    renderEditor({ show: SHOW });
    fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
    fireEvent.change(screen.getByLabelText('Pattern 2'), { target: { value: 'Second' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move pattern 2 up' }));
    expect(screen.getByLabelText('Pattern 1')).toHaveValue('Second');
  });

  test('hands a save that moves files to the review, with the form as typed', async () => {
    const { onSave, onReviewMove, onClose } = renderEditor({ show: SHOW });
    fireEvent.change(screen.getByLabelText('Exclude titles containing'), { target: { value: 'Official Clip\n\nDub' } });
    onSave.mockRejectedValueOnce(new ReorganizeRequiredError('Review the move first.', CHANGE));
    fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
    await waitFor(() => expect(onReviewMove).toHaveBeenCalledWith(CHANGE, expect.objectContaining({
      name: 'Beyblade', folderName: 'Beyblade', excludeText: 'Official Clip\n\nDub', seasonRows: [{ season: '2', name: 'V-Force' }],
    })));
    expect(onClose).not.toHaveBeenCalled();
  });

  describe('a kept draft', () => {
    const KEPT: TitleShowForm = {
      name: 'Beyblade Metal',
      folderName: 'Metal',
      patterns: [{ text: 'Metal {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 3, episodeSource: 'title' }],
      excludeText: 'Clip',
      seasonRows: [{ season: '3', name: 'Fury' }],
      poster: { source: 'channel', youtubeId: null },
    };

    test('fills the editor with the draft as typed, not the stored show', () => {
      renderEditor({ show: SHOW, initialForm: KEPT });
      expect(screen.getByRole('dialog', { name: 'Edit Beyblade' })).toBeInTheDocument();
      expect(screen.getByLabelText('Show name')).toHaveValue('Beyblade Metal');
      expect(screen.getByLabelText('Folder name')).toHaveValue('Metal');
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('Metal {episode}');
      expect(screen.getByLabelText('Season number')).toHaveValue(3);
      expect(screen.getByLabelText('Exclude titles containing')).toHaveValue('Clip');
      expect(screen.getByLabelText('Name of season 3')).toHaveValue('Fury');
    });

    test('reopened with the draft, shows no refusal from before', async () => {
      const handlers = { onClose: jest.fn(), onSave: jest.fn(), onReviewMove: jest.fn(), onRestore: jest.fn() };
      const editor = (open: boolean, initialForm: TitleShowForm | null) => (
        <TitleShowEditorDialog
          open={open} token="token" channelId="UC1" channelName="Beyblade Official" tvFolder="TV Shows" show={SHOW} drafts={[OTHER]}
          initialForm={initialForm} {...handlers}
        />
      );
      const view = render(editor(true, null));
      handlers.onSave.mockRejectedValueOnce(new ShowFolderTakenError('The folder is taken.', 'Beyblade (Chan)', null));
      fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
      expect(await screen.findByText('The folder is taken.')).toBeInTheDocument();

      view.rerender(editor(false, null));
      view.rerender(editor(true, KEPT));

      expect(screen.getByLabelText('Show name')).toHaveValue('Beyblade Metal');
      expect(screen.queryByText('The folder is taken.')).not.toBeInTheDocument();
    });

    test('saves the draft as the same request again', async () => {
      const { onSave } = renderEditor({ show: SHOW, initialForm: KEPT });
      fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
      await waitFor(() => expect(onSave).toHaveBeenCalledWith({
        id: 3,
        name: 'Beyblade Metal',
        folderName: 'Metal',
        excludeTerms: ['Clip'],
        seasonNames: { 3: 'Fury' },
        patterns: [{ text: 'Metal {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 3, episodeSource: 'title' }],
        poster: { source: 'channel', youtubeId: null },
      }));
    });
  });

  test('shows a refused save', async () => {
    const { onSave } = renderEditor({ show: SHOW });
    onSave.mockRejectedValueOnce(new Error('Beyblade, pattern 1: Unknown placeholder {ep}'));
    fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
    expect(await screen.findByText('Beyblade, pattern 1: Unknown placeholder {ep}')).toBeInTheDocument();
  });

  test('offers the suggested folder name when the folder is taken', async () => {
    const { onSave } = renderEditor({ show: SHOW });
    const taken = 'The folder "Beyblade" is already used by the show "Beyblade". Try "Beyblade (Chan)".';
    onSave.mockRejectedValueOnce(new ShowFolderTakenError(taken, 'Beyblade (Chan)', null));
    fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
    expect(await screen.findByText(taken)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use "Beyblade (Chan)"' }));
    expect(screen.getByLabelText('Folder name')).toHaveValue('Beyblade (Chan)');
    expect(screen.queryByRole('button', { name: 'Restore the removed show' })).not.toBeInTheDocument();
  });

  test('offers to restore a removed show that used the folder', async () => {
    const { onSave, onRestore, onClose } = renderEditor({ show: null });
    fillNewShow();
    onSave.mockRejectedValueOnce(new ShowFolderTakenError('taken', 'Beyblade (Chan)', 5));
    fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore the removed show' }));
    expect(onRestore).toHaveBeenCalledWith(5);
    expect(onClose).toHaveBeenCalled();
  });

  test('says how Plex shows season names when Plex is connected', () => {
    renderEditor({ show: SHOW, plexConnected: true });
    expect(screen.getByRole('button', { name: 'About Season names' })).toBeInTheDocument();
  });

  test('says nothing about Plex without Plex', () => {
    renderEditor({ show: SHOW });
    expect(screen.queryByText(/Plex NFO Series/)).not.toBeInTheDocument();
  });

  describe('opened again after a refused save', () => {
    const handlers = { onClose: jest.fn(), onSave: jest.fn(), onReviewMove: jest.fn(), onRestore: jest.fn() };
    const editor = (open: boolean, show: TitleShow | null) => (
      <TitleShowEditorDialog
        open={open} token="token" channelId="UC1" channelName="Beyblade Official" tvFolder="TV Shows" show={show} drafts={[OTHER]} {...handlers}
      />
    );

    test('does not show the refusal of the show edited before', async () => {
      const view = render(editor(true, SHOW));
      handlers.onSave.mockRejectedValueOnce(new Error('Beyblade, pattern 1: bad'));
      fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
      expect(await screen.findByText('Beyblade, pattern 1: bad')).toBeInTheDocument();

      view.rerender(editor(false, SHOW));
      view.rerender(editor(true, null));

      expect(screen.getByRole('dialog', { name: 'Add a show' })).toBeInTheDocument();
      expect(screen.queryByText('Beyblade, pattern 1: bad')).not.toBeInTheDocument();
    });

    test('does not show the taken-folder warning of the show edited before, nor its suggestion', async () => {
      const view = render(editor(true, SHOW));
      handlers.onSave.mockRejectedValueOnce(new ShowFolderTakenError('The folder is taken.', 'Beyblade (Chan)', 5));
      fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
      expect(await screen.findByText('The folder is taken.')).toBeInTheDocument();

      view.rerender(editor(false, SHOW));
      view.rerender(editor(true, null));

      expect(screen.getByRole('dialog', { name: 'Add a show' })).toBeInTheDocument();
      expect(screen.queryByText('The folder is taken.')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Use "Beyblade (Chan)"' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Restore the removed show' })).not.toBeInTheDocument();
    });
  });

  test('says where episodes are saved with the folder name the server makes of the typed one', () => {
    mockPreviewHook.mockReturnValue({
      preview: { compiled: [], shows: [{ key: 'title:3', folderName: 'Beyblade - Metal', episodes: [], truncated: false }] }, loading: false, error: null, current: true,
    });
    renderEditor({ show: { ...SHOW, folderName: 'Beyblade: Metal' } });
    expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade - Metal/.')).toBeInTheDocument();
  });

  test('says where episodes are saved with the typed folder name while the preview is out of date', () => {
    mockPreviewHook.mockReturnValue({
      preview: { compiled: [], shows: [{ key: 'title:3', folderName: 'Beyblade - Metal', episodes: [], truncated: false }] }, loading: false, error: null, current: false,
    });
    renderEditor({ show: { ...SHOW, folderName: 'Beyblade: Metal' } });
    expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade: Metal/.')).toBeInTheDocument();
  });

  test('does not ask for a name and a pattern when only a season name is wrong', () => {
    renderEditor({ show: { ...SHOW, seasonNames: { 250: 'Too far' } } });
    expect(screen.getByText('Fix the season names.')).toBeInTheDocument();
    expect(screen.queryByText('Name the show and write a pattern to preview it.')).not.toBeInTheDocument();
  });

  test('ties the reason Save is disabled to the Save button', () => {
    renderEditor();
    expect(screen.getByRole('button', { name: 'Save show' })).toHaveAccessibleDescription('Name the show.');
  });

  test('gives the Save button no description when it is available', () => {
    renderEditor({ show: SHOW });
    expect(screen.getByRole('button', { name: 'Save show' })).not.toHaveAccessibleDescription();
  });

  test('takes the season from the title once {season} is typed into a new pattern, and saves it so', async () => {
    const { onSave } = renderEditor();
    fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade' } });
    expect(screen.getByLabelText('Season number')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Pattern 1'), { target: { value: 'S{season}E{episode}' } });

    expect(screen.queryByLabelText('Season number')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      patterns: [{ text: 'S{season}E{episode}', kind: 'simple', seasonSource: 'title', seasonFixed: null, episodeSource: 'title' }],
    })));
  });

  describe('why regex mode is not offered yet', () => {
    const REASON = 'Name the show and write a pattern first.';
    const regexButton = () => screen.getByRole('button', { name: 'Edit as regular expression' });

    test('says so beside the button before the show has a name', () => {
      renderEditor();
      expect(regexButton()).toBeDisabled();
      expect(regexButton()).toHaveAccessibleDescription(REASON);
    });

    test('says nothing while the preview of a show with a name and a pattern is pending', () => {
      renderEditor({ show: SHOW });
      expect(regexButton()).toBeDisabled();
      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    });

    test('says nothing once the preview has compiled the pattern', () => {
      mockPreviewHook.mockReturnValue({
        preview: { compiled: [{ key: 'title:3', patterns: ['(?i)x'] }], shows: [] }, loading: false, error: null, current: true,
      });
      renderEditor({ show: SHOW });
      expect(regexButton()).toBeEnabled();
      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    });

    test('says so only on the rows whose button waits for a name or a pattern', () => {
      renderEditor({ show: { ...SHOW, patterns: [{ ...SHOW.patterns[0], kind: 'regex', text: '(?i)Beyblade (?P<episode>[0-9]+)' }] } });
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      expect(screen.getByRole('button', { name: 'Use the simple syntax' })).toBeEnabled();
      expect(screen.getAllByText(REASON)).toHaveLength(1);
      expect(regexButton()).toHaveAccessibleDescription(REASON);
    });
  });

  describe('series found in the titles', () => {
    test('are offered for a new show from the titles no other show takes', () => {
      mockPreviews(previewOf([...FINAL_LIFE, 'Q&A']));
      renderEditor();
      expect(screen.getByText('Found in this channel\'s titles')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Use Final Life, 2 videos' })).toHaveTextContent('Final Life (2)');
    });

    test('are read from a preview of the other shows alone', () => {
      renderEditor();
      expect(mockPreviewHook).toHaveBeenCalledWith('UC1', 'token', [OTHER], { enabled: true, suggestionTitles: true });
    });

    test('are read from every title the server lists for them, past the first 500', () => {
      const filler = Array.from({ length: 598 }, (_, index) => `Random upload ${index}`);
      const others = previewOf(filler.slice(0, 500));
      mockPreviews({ ...others, unmatched: { ...others.unmatched, count: 600, titles: [...filler, ...BUILD_BATTLE] } });
      renderEditor();
      expect(screen.getByRole('button', { name: 'Use Build Battle, 2 videos' })).toHaveTextContent('Build Battle (2)');
    });

    test('mark their counts as lower bounds when the server sent fewer titles than it counts', () => {
      const others = previewOf(FINAL_LIFE);
      mockPreviews({ ...others, unmatched: { ...others.unmatched, count: 30000, titles: FINAL_LIFE } });
      renderEditor();
      expect(screen.getByRole('button', { name: 'Use Final Life, at least 2 videos' })).toBeInTheDocument();
    });

    test('ask the other shows\' preview for the titles with the same request while the new show is typed', () => {
      renderEditor();
      fillNewShow();
      fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade X' } });
      const othersCalls = mockPreviewHook.mock.calls.filter(([, , shows]) => JSON.stringify(shows) === JSON.stringify([OTHER]));
      expect(new Set(othersCalls.map(([, , shows, options]) => JSON.stringify([shows, options])))).toEqual(new Set([
        JSON.stringify([[OTHER], { enabled: true, suggestionTitles: true }]),
      ]));
    });

    test('ask the show\'s own preview for the titles only while they can be offered', () => {
      mockPreviews(previewOf(FINAL_LIFE));
      renderEditor();
      const ownOptions = () => mockPreviewHook.mock.calls.filter(([, , shows]) => shows.length === 2).pop()?.[3];
      fireEvent.click(screen.getByRole('button', { name: 'Use Final Life, 2 videos' }));
      expect(ownOptions()).toEqual({ enabled: true, suggestionTitles: true });
      fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Final Life Season' } });
      expect(ownOptions()).toEqual({ enabled: true, suggestionTitles: false });
    });

    test('are not offered, nor read, for an existing show', () => {
      mockPreviews(previewOf(FINAL_LIFE));
      renderEditor({ show: SHOW, drafts: [{ id: 3, name: 'Beyblade', patterns: [] }] });
      expect(screen.queryByRole('button', { name: /^Use / })).not.toBeInTheDocument();
      expect(mockPreviewHook).toHaveBeenCalledWith('UC1', 'token', [{ id: 3, name: 'Beyblade', patterns: [] }], { enabled: false, suggestionTitles: false });
    });

    test('are never offered while editing an existing show, even with its name and pattern cleared', () => {
      mockPreviews(previewOf(FINAL_LIFE));
      renderEditor({ show: SHOW });
      fireEvent.change(screen.getByLabelText('Show name'), { target: { value: '' } });
      fireEvent.change(screen.getByLabelText('Pattern 1'), { target: { value: '' } });
      expect(screen.queryByText('Found in this channel\'s titles')).not.toBeInTheDocument();
    });

    test('mark their counts as lower bounds when the server listed only part of the titles', () => {
      const others = previewOf(FINAL_LIFE);
      mockPreviews({ ...others, unmatched: { ...others.unmatched, count: 900 } });
      renderEditor();
      expect(screen.getByRole('button', { name: 'Use Final Life, at least 2 videos' })).toHaveTextContent('Final Life (2+)');
    });

    test('leave out a series named like one of the channel\'s shows', () => {
      mockPreviews(previewOf([...FINAL_LIFE, ...BUILD_BATTLE]));
      renderEditor({ drafts: [{ ...OTHER, name: 'final life' }] });
      expect(screen.queryByRole('button', { name: /^Use Final Life/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Use Build Battle, 2 videos' })).toBeInTheDocument();
    });

    test('show nothing while the titles are read', () => {
      renderEditor();
      expect(screen.queryByText('Found in this channel\'s titles')).not.toBeInTheDocument();
    });

    test('show nothing from titles read before the other shows changed (a show just saved)', () => {
      mockPreviewHook.mockReturnValue({ preview: previewOf(FINAL_LIFE), loading: true, error: null, current: false });
      renderEditor();
      expect(screen.queryByText('Found in this channel\'s titles')).not.toBeInTheDocument();
    });

    test('fill in the show\'s name and pattern, at Fixed season 1, when picked', () => {
      mockPreviews(previewOf(FINAL_LIFE));
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Use Final Life, 2 videos' }));
      expect(screen.getByLabelText('Show name')).toHaveValue('Final Life');
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('^Final Life: Episode {episode} - {title}');
      expect(screen.getByLabelText('Season number')).toHaveValue(1);
    });

    test('take the season from the title for a series with seasons', () => {
      mockPreviews(previewOf(HERMITCRAFT));
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Use Hermitcraft, 2 videos' }));
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('^Hermitcraft {season}: Episode {episode} - {title}');
      expect(screen.queryByLabelText('Season number')).not.toBeInTheDocument();
    });

    test('take the season from the title for a series named after each episode\'s title', () => {
      mockPreviews(previewOf(['Son Swap - Blark and Son (Season 2, Ep. 4)', 'Date Night - Blark and Son (Season 2, Ep. 3)']));
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Use Blark and Son, 2 videos' }));
      expect(screen.getByLabelText('Show name')).toHaveValue('Blark and Son');
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('^{title} - Blark and Son (Season {season}, Ep. {episode})');
      expect(screen.queryByLabelText('Season number')).not.toBeInTheDocument();
    });

    test('come from the show\'s own preview once it can be saved, without the titles it takes', () => {
      mockPreviews(previewOf([...FINAL_LIFE, ...BUILD_BATTLE]), previewOf(BUILD_BATTLE));
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Use Final Life, 2 videos' }));
      expect(screen.queryByRole('button', { name: 'Use Final Life, 2 videos' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Use Build Battle, 2 videos' })).toBeInTheDocument();
    });

    test('still come from the show\'s own preview while the poster waits for an episode', async () => {
      mockPreviews(previewOf([...FINAL_LIFE, ...BUILD_BATTLE]), previewOf(BUILD_BATTLE));
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Use Final Life, 2 videos' }));
      fireEvent.click(screen.getByRole('button', { name: 'More options' }));
      fireEvent.mouseDown(screen.getByRole('button', { name: 'Poster from' }));
      await userEvent.click(await screen.findByRole('option', { name: 'An episode\'s thumbnail' }));
      expect(screen.getByRole('button', { name: 'Save show' })).toHaveAccessibleDescription('Choose an episode for the poster.');
      expect(screen.queryByRole('button', { name: 'Use Final Life, 2 videos' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Use Build Battle, 2 videos' })).toBeInTheDocument();
    });

    test('go away once the name is edited by hand', () => {
      mockPreviews(previewOf(FINAL_LIFE));
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: 'Use Final Life, 2 videos' }));
      fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Final Life S1' } });
      expect(screen.queryByText('Found in this channel\'s titles')).not.toBeInTheDocument();
    });
  });

  describe('Save and add another', () => {
    test('is offered for a new show only', () => {
      renderEditor();
      expect(screen.getByRole('button', { name: 'Save and add another' })).toBeDisabled();
    });

    test('is not offered for an existing show', () => {
      renderEditor({ show: SHOW });
      expect(screen.queryByRole('button', { name: 'Save and add another' })).not.toBeInTheDocument();
    });

    test('saves and starts the next show in the open dialog, every field empty, at its name', async () => {
      const { onSave, onClose } = renderEditor();
      fillNewShow();
      fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'Beyblade Folder' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      fireEvent.change(screen.getByLabelText('Pattern 2'), { target: { value: 'Recap {episode}' } });
      fireEvent.click(screen.getByRole('button', { name: 'More options' }));
      fireEvent.change(screen.getByLabelText('Exclude titles containing'), { target: { value: 'Trailer' } });
      fireEvent.click(screen.getByRole('button', { name: 'Name a season' }));
      fireEvent.change(screen.getByLabelText('Name of season 1'), { target: { value: 'First' } });
      onSave.mockRejectedValueOnce(new Error('Refused once'));
      fireEvent.click(screen.getByRole('button', { name: 'Save and add another' }));
      expect(await screen.findByText('Refused once')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Save and add another' }));

      await waitFor(() => expect(screen.getByLabelText('Show name')).toHaveValue(''));
      expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Beyblade', excludeTerms: ['Trailer'] }));
      expect(screen.getByLabelText('Folder name')).toHaveValue('');
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('');
      expect(screen.queryByLabelText('Pattern 2')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Exclude titles containing')).toHaveValue('');
      expect(screen.queryByLabelText('Name of season 1')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Show name')).toHaveFocus();
      expect(onClose).not.toHaveBeenCalled();
    });

    test('takes the next placeholder into the first pattern again', async () => {
      const user = userEvent.setup();
      renderEditor();
      fillNewShow();
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      await user.click(screen.getByLabelText('Pattern 2'));
      await user.keyboard('Recap ');
      await user.click(screen.getByRole('button', { name: '{episode}' }));
      await user.click(screen.getByRole('button', { name: 'Save and add another' }));
      await waitFor(() => expect(screen.getByLabelText('Show name')).toHaveValue(''));
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      await user.click(screen.getByRole('button', { name: '{season}' }));
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('{season}');
      expect(screen.getByLabelText('Pattern 2')).toHaveValue('');
    });

    test('shows its spinner on the button pressed, both buttons disabled', async () => {
      const { onSave } = renderEditor();
      fillNewShow();
      onSave.mockImplementationOnce(() => new Promise(() => undefined));
      fireEvent.click(screen.getByRole('button', { name: 'Save and add another' }));
      const another = await screen.findByRole('button', { name: 'Save and add another' });
      await waitFor(() => expect(within(another).getByRole('progressbar')).toBeInTheDocument());
      expect(within(screen.getByRole('button', { name: 'Save show' })).queryByRole('progressbar')).not.toBeInTheDocument();
      expect(another).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Save show' })).toBeDisabled();
    });

    test('hands a save that moves files to the review, like Save show', async () => {
      const { onSave, onReviewMove } = renderEditor();
      fillNewShow();
      onSave.mockRejectedValueOnce(new ReorganizeRequiredError('Review the move first.', CHANGE));
      fireEvent.click(screen.getByRole('button', { name: 'Save and add another' }));
      await waitFor(() => expect(onReviewMove).toHaveBeenCalledWith(CHANGE, expect.objectContaining({ name: 'Beyblade' })));
    });

    test('keeps the form and says so when the folder is taken', async () => {
      const { onSave } = renderEditor();
      fillNewShow();
      onSave.mockRejectedValueOnce(new ShowFolderTakenError('The folder is taken.', 'Beyblade (Chan)', null));
      fireEvent.click(screen.getByRole('button', { name: 'Save and add another' }));
      expect(await screen.findByText('The folder is taken.')).toBeInTheDocument();
      expect(screen.getByLabelText('Show name')).toHaveValue('Beyblade');
    });
  });

  describe('title patterns', () => {
    test('explain the matching rules behind an info icon instead of a paragraph', () => {
      renderEditor();
      expect(screen.getByRole('button', { name: 'About Title patterns' })).toBeInTheDocument();
      expect(screen.queryByText(/^Placeholders:/)).not.toBeInTheDocument();
    });

    test('take a placeholder into the first pattern when none had focus', async () => {
      const user = userEvent.setup();
      renderEditor();
      await user.click(screen.getByRole('button', { name: '{episode}' }));
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('{episode}');
      expect(screen.getByLabelText('Pattern 1')).toHaveFocus();
    });

    test('take a placeholder into the pattern edited last', async () => {
      const user = userEvent.setup();
      renderEditor({ show: SHOW });
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      await user.click(screen.getByLabelText('Pattern 2'));
      await user.keyboard('Recap ');
      await user.click(screen.getByRole('button', { name: '{title}' }));
      expect(screen.getByLabelText('Pattern 2')).toHaveValue('Recap {title}');
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('BEYBLADE EN Episode {episode}: {title}');
    });

    test('take a placeholder into the same pattern after a pattern above it is removed', async () => {
      const user = userEvent.setup();
      renderEditor({ show: SHOW });
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      await user.click(screen.getByLabelText('Pattern 3'));
      await user.keyboard('Third ');
      fireEvent.click(screen.getByRole('button', { name: 'Remove pattern 2' }));
      await user.click(screen.getByRole('button', { name: '{episode}' }));
      expect(screen.getByLabelText('Pattern 2')).toHaveValue('Third {episode}');
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('BEYBLADE EN Episode {episode}: {title}');
    });

    test('take a placeholder into the same pattern after it moved', async () => {
      const user = userEvent.setup();
      renderEditor({ show: SHOW });
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      await user.click(screen.getByLabelText('Pattern 2'));
      await user.keyboard('Second ');
      fireEvent.click(screen.getByRole('button', { name: 'Move pattern 2 up' }));
      await user.click(screen.getByRole('button', { name: '{episode}' }));
      expect(screen.getByLabelText('Pattern 1')).toHaveValue('Second {episode}');
      expect(screen.getByLabelText('Pattern 2')).toHaveValue('BEYBLADE EN Episode {episode}: {title}');
    });

    test('offer no Remove and no arrows once only one pattern is left', () => {
      renderEditor({ show: SHOW });
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      expect(screen.getByRole('button', { name: 'Remove pattern 1' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Remove pattern 2' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Remove pattern 2' }));
      expect(screen.queryByRole('button', { name: /^Remove pattern/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Move pattern/ })).not.toBeInTheDocument();
    });

    test('say what another pattern is for', async () => {
      const user = userEvent.setup();
      renderEditor();
      expect(screen.getByRole('button', { name: 'Add another pattern' })).toBeInTheDocument();
      await user.hover(screen.getByRole('button', { name: 'About Add another pattern' }));
      expect(await screen.findByRole('tooltip')).toHaveTextContent('For a series whose titles are written in more than one way. '
        + 'Each pattern has its own Season and Episode settings, and they are tried in order. To add another show, save this one first.');
    });

    test('ask for the text of an empty pattern under it', () => {
      renderEditor({ show: SHOW });
      fireEvent.click(screen.getByRole('button', { name: 'Add another pattern' }));
      expect(screen.getAllByText('Write a pattern.')).toHaveLength(2);
      expect(screen.getByLabelText('Pattern 2')).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByLabelText('Pattern 1')).toHaveAttribute('aria-invalid', 'false');
    });

    describe('what a pattern matches', () => {
      const EPISODE: PreviewEpisode = {
        youtubeId: 'e1', title: 'BEYBLADE EN Episode 1: The Blade Raider', season: 1, episode: 1, code: 'S01E01', status: 'assigned',
        episodeTitle: 'The Blade Raider', patternIndex: 0, downloadState: 'downloaded',
      };
      const SHOW_PREVIEW: PreviewShow = {
        key: 'title:3', id: 3, name: 'Beyblade', folderName: 'Beyblade',
        counts: { episodes: 1, downloaded: 1, pending: 0, duplicates: 0, unsupported: 0 }, episodes: [EPISODE], truncated: false,
      };
      const LINE = '1 title becomes an episode. "BEYBLADE EN Episode 1: The Blade Raider" is S01E01, named "The Blade Raider".';

      test('is read out under it from a preview of the text on screen', () => {
        mockPreviewHook.mockReturnValue({ preview: previewOf([], [SHOW_PREVIEW]), loading: false, error: null, current: true });
        renderEditor({ show: SHOW });
        expect(screen.getByText(LINE)).not.toHaveAttribute('aria-busy');
      });

      test('stays on screen, marked busy, while the preview of the text on screen is on its way', () => {
        mockPreviewHook.mockReturnValue({ preview: previewOf([], [SHOW_PREVIEW]), loading: true, error: null, current: false });
        renderEditor({ show: SHOW });
        expect(screen.getByText(LINE)).toHaveAttribute('aria-busy', 'true');
      });

      test('is not shown for an empty pattern', () => {
        mockPreviewHook.mockReturnValue({ preview: previewOf([], [SHOW_PREVIEW]), loading: false, error: null, current: false });
        renderEditor({ show: SHOW });
        fireEvent.change(screen.getByLabelText('Pattern 1'), { target: { value: '' } });
        expect(screen.queryByText(LINE)).not.toBeInTheDocument();
      });

      test('is not shown after the preview refused the patterns, and comes back with the next good preview', () => {
        const handlers = { onClose: jest.fn(), onSave: jest.fn(), onReviewMove: jest.fn(), onRestore: jest.fn() };
        const editor = () => (
          <TitleShowEditorDialog
            open token="token" channelId="UC1" channelName="Beyblade Official" tvFolder="TV Shows" show={SHOW} drafts={[OTHER]} {...handlers}
          />
        );
        const preview = previewOf([], [SHOW_PREVIEW]);
        mockPreviewHook.mockReturnValue({ preview, loading: false, error: 'Beyblade, pattern 1: {episode} appears more than once.', current: false });
        const view = render(editor());
        expect(screen.queryByText(LINE)).not.toBeInTheDocument();

        mockPreviewHook.mockReturnValue({ preview, loading: false, error: null, current: true });
        view.rerender(editor());
        expect(screen.getByText(LINE)).toBeInTheDocument();
      });

      test('is not kept under the wrong pattern after a pattern is removed, until the next preview', () => {
        const twoPatterns: TitleShow = { ...SHOW, patterns: [SHOW.patterns[0], { ...SHOW.patterns[0], text: 'Beyblade Recap {episode}' }] };
        const recap = { ...EPISODE, youtubeId: 'e3', title: 'Beyblade Recap 3', episode: 3, code: 'S01E03', episodeTitle: null, patternIndex: 1 };
        const RECAP_LINE = '1 title becomes an episode. "Beyblade Recap 3" is S01E03.';
        const before = previewOf([], [{ ...SHOW_PREVIEW, episodes: [EPISODE, recap] }]);
        mockPreviewHook.mockReturnValue({ preview: before, loading: false, error: null, current: true });
        renderEditor({ show: twoPatterns });
        expect(screen.getByText(RECAP_LINE)).toBeInTheDocument();

        mockPreviewHook.mockReturnValue({ preview: before, loading: true, error: null, current: false });
        fireEvent.click(screen.getByRole('button', { name: 'Remove pattern 1' }));
        expect(screen.queryByText(RECAP_LINE)).not.toBeInTheDocument();
        expect(screen.queryByText(LINE)).not.toBeInTheDocument();

        const after = previewOf([], [{ ...SHOW_PREVIEW, episodes: [{ ...recap, patternIndex: 0 }] }]);
        mockPreviewHook.mockReturnValue({ preview: after, loading: false, error: null, current: true });
        fireEvent.change(screen.getByLabelText('Folder name'), { target: { value: 'Beyblade Recaps' } });
        expect(screen.getByText(RECAP_LINE)).not.toHaveAttribute('aria-busy');
      });

      test('reads each pattern\'s own episodes', () => {
        const twoPatterns: TitleShow = { ...SHOW, patterns: [SHOW.patterns[0], { ...SHOW.patterns[0], text: 'Beyblade Recap {episode}' }] };
        const episodes = [
          EPISODE,
          { ...EPISODE, youtubeId: 'e2', title: 'BEYBLADE EN Episode 2: Dragoon', episode: 2, code: 'S01E02', episodeTitle: 'Dragoon' },
          { ...EPISODE, youtubeId: 'e3', title: 'Beyblade Recap 3', episode: 3, code: 'S01E03', episodeTitle: null, patternIndex: 1 },
        ];
        const preview = previewOf([], [{ ...SHOW_PREVIEW, episodes, counts: { ...SHOW_PREVIEW.counts, episodes: 3 } }]);
        mockPreviewHook.mockReturnValue({ preview, loading: false, error: null, current: true });
        renderEditor({ show: twoPatterns });
        expect(screen.getByText('2 titles become episodes. "BEYBLADE EN Episode 1: The Blade Raider" is S01E01, named "The Blade Raider".'))
          .toBeInTheDocument();
        expect(screen.getByText('1 title becomes an episode. "Beyblade Recap 3" is S01E03.')).toBeInTheDocument();
      });
    });
  });

  describe('More options', () => {
    const moreOptions = () => screen.getByRole('button', { name: 'More options' });

    test('is folded for a new show', () => {
      renderEditor();
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'false');
    });

    test('is open for a show with exclude terms or season names', () => {
      renderEditor({ show: SHOW });
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'true');
    });

    test('is open for a form kept from a cancelled review with exclude terms', () => {
      renderEditor({
        initialForm: {
          name: 'Beyblade', folderName: '', patterns: [{ ...SHOW.patterns[0] }], excludeText: 'Clip', seasonRows: [],
          poster: { source: 'first', youtubeId: null },
        },
      });
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'true');
    });

    test('is open for a show whose poster is not the first episode\'s thumbnail', () => {
      renderEditor({ show: { ...SHOW, excludeTerms: [], seasonNames: {}, poster: { source: 'channel', youtubeId: null } } });
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'true');
    });

    test('is open for a form kept from a cancelled review with a poster choice', () => {
      renderEditor({
        initialForm: {
          name: 'Beyblade', folderName: '', patterns: [{ ...SHOW.patterns[0] }], excludeText: '', seasonRows: [],
          poster: { source: 'channel', youtubeId: null },
        },
      });
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'true');
    });

    test('is folded for a show at the first episode\'s thumbnail', () => {
      renderEditor({ show: { ...SHOW, excludeTerms: [], seasonNames: {}, poster: { source: 'first', youtubeId: null } } });
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'false');
    });

    test('is open while the poster waits for an episode', async () => {
      renderEditor({ show: { ...SHOW, excludeTerms: [], seasonNames: {} } });
      fireEvent.click(moreOptions());
      fireEvent.mouseDown(screen.getByRole('button', { name: 'Poster from' }));
      await userEvent.click(await screen.findByRole('option', { name: 'An episode\'s thumbnail' }));
      fireEvent.click(moreOptions());
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'true');
    });
  });

  describe('the poster', () => {
    const chooseSource = async (name: string) => {
      fireEvent.mouseDown(screen.getByRole('button', { name: 'Poster from' }));
      await userEvent.click(await screen.findByRole('option', { name }));
    };

    test('saves the choice made', async () => {
      const { onSave } = renderEditor({ show: SHOW });
      await chooseSource('The channel\'s picture');
      fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ poster: { source: 'channel', youtubeId: null } })));
    });

    test('sends a stored choice back when Poster was not touched', async () => {
      const { onSave } = renderEditor({ show: { ...SHOW, poster: { source: 'episode', youtubeId: 'abc123DEF45' } } });
      fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade Burst' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save show' }));
      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Beyblade Burst', poster: { source: 'episode', youtubeId: 'abc123DEF45' },
      })));
    });

    test('cannot be saved as An episode\'s thumbnail without an episode, and says so', async () => {
      renderEditor({ show: SHOW });
      await chooseSource('An episode\'s thumbnail');
      expect(screen.getByRole('button', { name: 'Save show' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Save show' })).toHaveAccessibleDescription('Choose an episode for the poster.');
    });

    test('keeps the preview going while it waits for an episode', async () => {
      renderEditor({ show: SHOW });
      await chooseSource('An episode\'s thumbnail');
      expect(mockPreviewHook).toHaveBeenLastCalledWith('UC1', 'token', expect.any(Array), { enabled: true, suggestionTitles: false });
      expect(screen.getByTestId('preview-tabs')).toBeInTheDocument();
    });

    test('is left out of the edited show the preview classifies, so a new choice asks no new preview', async () => {
      renderEditor({ show: SHOW, drafts: [{ id: 3, name: 'Beyblade', patterns: [] }, OTHER] });
      const lastShows = () => mockPreviewHook.mock.calls[mockPreviewHook.mock.calls.length - 1][2];
      const before = lastShows();
      await chooseSource('The channel\'s picture');
      expect(lastShows()[0]).not.toHaveProperty('poster');
      // The hook sends a request only when the drafts it is given change in value.
      expect(JSON.stringify(lastShows())).toBe(JSON.stringify(before));
    });

    test('waiting for an episode, still previews, lists the show\'s episodes, keeps Save off and More options open', async () => {
      const episodes: PreviewEpisode[] = [{
        youtubeId: 'e1', title: 'BEYBLADE EN Episode 1: The Blade Raider', season: 1, episode: 1, code: 'S01E01', status: 'assigned',
        episodeTitle: 'The Blade Raider', patternIndex: 0, downloadState: 'downloaded',
      }];
      const preview = previewOf([], [{
        key: 'title:3', id: 3, name: 'Beyblade', folderName: 'Beyblade',
        counts: { episodes: 1, downloaded: 1, pending: 0, duplicates: 0, unsupported: 0 }, episodes, truncated: false,
      }]);
      mockPreviewHook.mockReturnValue({ preview, loading: false, error: null, current: true });
      renderEditor({ show: SHOW });
      await chooseSource('An episode\'s thumbnail');
      expect(mockPreviewHook).toHaveBeenLastCalledWith('UC1', 'token', expect.any(Array), { enabled: true, suggestionTitles: false });
      expect(screen.getByRole('button', { name: 'Save show' })).toHaveAccessibleDescription('Choose an episode for the poster.');
      expect(screen.getByRole('button', { name: 'More options' })).toHaveAttribute('aria-expanded', 'true');
      // The pattern row has its own Episode select; the poster's comes after it.
      const episodeSelects = screen.getAllByRole('button', { name: 'Episode' });
      fireEvent.mouseDown(episodeSelects[episodeSelects.length - 1]);
      expect(await screen.findByRole('option', { name: 'S01E01 - BEYBLADE EN Episode 1: The Blade Raider' })).toBeInTheDocument();
    });

    test('of the channel\'s other shows reaches the preview as stored', () => {
      const other: TitleShowDraft = { ...OTHER, poster: { source: 'episode', youtubeId: 'xyz987UVW65' } };
      renderEditor({ show: SHOW, drafts: [{ id: 3, name: 'Beyblade', patterns: [] }, other] });
      const [, , shows] = mockPreviewHook.mock.calls[mockPreviewHook.mock.calls.length - 1];
      expect(shows[1]).toEqual(other);
    });

    test('starts at the first episode\'s thumbnail again after Save and add another', async () => {
      const { onSave } = renderEditor();
      fillNewShow();
      fireEvent.click(screen.getByRole('button', { name: 'More options' }));
      await chooseSource('The channel\'s picture');
      fireEvent.click(screen.getByRole('button', { name: 'Save and add another' }));
      await waitFor(() => expect(screen.getByLabelText('Show name')).toHaveValue(''));
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ poster: { source: 'channel', youtubeId: null } }));
      expect(screen.getByRole('button', { name: 'Poster from' })).toHaveTextContent('The first episode\'s thumbnail');
    });
  });

  describe('More options, kept', () => {
    const moreOptions = () => screen.getByRole('button', { name: 'More options' });

    test('stays as it was after Save and add another', async () => {
      renderEditor();
      fillNewShow();
      fireEvent.click(moreOptions());
      fireEvent.click(screen.getByRole('button', { name: 'Save and add another' }));
      await waitFor(() => expect(screen.getByLabelText('Show name')).toHaveValue(''));
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'true');
    });

    test('is folded for a show without either', () => {
      renderEditor({ show: { ...SHOW, excludeTerms: [], seasonNames: {} } });
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'false');
    });

    test('is open while a season name keeps the show from saving', () => {
      renderEditor({ show: { ...SHOW, excludeTerms: [], seasonNames: { 250: 'Too far' } } });
      fireEvent.click(moreOptions());
      expect(moreOptions()).toHaveAttribute('aria-expanded', 'true');
    });
  });

  test('keeps the labels of the name fields on the border and shows the folder placeholder', () => {
    renderEditor();
    expect(screen.getByLabelText('Show name')).not.toHaveClass('placeholder-transparent');
    expect(screen.getByLabelText('Folder name')).not.toHaveClass('placeholder-transparent');
    expect(screen.getByLabelText('Folder name')).toHaveAttribute('placeholder', 'The channel\'s name, then the show\'s name');
  });

  test('cancels', () => {
    const { onClose } = renderEditor({ show: SHOW });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });
});
