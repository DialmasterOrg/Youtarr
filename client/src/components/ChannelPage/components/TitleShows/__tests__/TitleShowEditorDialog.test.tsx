import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TitleShow, TitleShowDraft } from '../../../../../types/titleShows';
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
    expect(mockPreviewHook).toHaveBeenLastCalledWith('UC1', 'token', expect.any(Array), { enabled: false });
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

  test('uses the show name while the folder name is empty', () => {
    renderEditor();
    fireEvent.change(screen.getByLabelText('Show name'), { target: { value: 'Beyblade' } });
    expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade/.')).toBeInTheDocument();
  });

  test('says nothing about the folder before the show has a name', () => {
    renderEditor();
    expect(screen.queryByText(/Episodes are saved in/)).not.toBeInTheDocument();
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
    expect(screen.getByText('Write a pattern.')).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: 'Add a pattern' }));
    expect(screen.getByLabelText('Pattern 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove pattern 2' }));
    expect(screen.queryByLabelText('Pattern 2')).not.toBeInTheDocument();
  });

  test('reorders patterns', () => {
    renderEditor({ show: SHOW });
    fireEvent.click(screen.getByRole('button', { name: 'Add a pattern' }));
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
    expect(screen.getByText(/uses the Plex NFO Series agent with "Use season titles" on/)).toBeInTheDocument();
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
      preview: { compiled: [], shows: [{ key: 'title:3', folderName: 'Beyblade - Metal' }] }, loading: false, error: null, current: true,
    });
    renderEditor({ show: { ...SHOW, folderName: 'Beyblade: Metal' } });
    expect(screen.getByText('Episodes are saved in __TV Shows/Beyblade - Metal/.')).toBeInTheDocument();
  });

  test('says where episodes are saved with the typed folder name while the preview is out of date', () => {
    mockPreviewHook.mockReturnValue({
      preview: { compiled: [], shows: [{ key: 'title:3', folderName: 'Beyblade - Metal' }] }, loading: false, error: null, current: false,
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
      fireEvent.click(screen.getByRole('button', { name: 'Add a pattern' }));
      expect(screen.getByRole('button', { name: 'Use the simple syntax' })).toBeEnabled();
      expect(screen.getAllByText(REASON)).toHaveLength(1);
      expect(regexButton()).toHaveAccessibleDescription(REASON);
    });
  });

  test('cancels', () => {
    const { onClose } = renderEditor({ show: SHOW });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });
});
