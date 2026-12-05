import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Box, Button, TextField, Typography } from '../../ui';
import { LibraryLayout } from '../../../types/tvShows';
import { SubfolderCreateError } from '../../../hooks/useSubfolders';
import { LIBRARY_FOLDERS_PATH } from '../../../utils/libraryLayouts';

export const DEFAULT_TV_FOLDER_NAME = 'TV Shows';
export const EMPTY_FOLDER_NAME_MESSAGE = 'Enter a folder name.';
const SETUP_FAILED_MESSAGE = "Couldn't set up the TV shows folder.";
// "Add folder" is the label of the Library folders page button that opens Add folder (PageHeader).
const MAIN_FOLDER_MOVE_LINE = 'That move starts on the Library folders page: Settings > Library folders > Add folder.';

export interface TvFolderSetupProps {
  /** Creates the TV folder; rejects with the server's message */
  createSubfolder: (name: string, layout: LibraryLayout) => Promise<void>;
  /** Switches the channel into the new folder; rejects with the server's message */
  onSwitch: (layout: LibraryLayout, folder: string) => Promise<void>;
  disabled?: boolean;
}

/** Inline step that creates a TV folder and moves the channel into it. */
function TvFolderSetup({ createSubfolder, onSwitch, disabled = false }: TvFolderSetupProps) {
  const [name, setName] = useState(DEFAULT_TV_FOLDER_NAME);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The refusal says videos still sit in the main folder: the move that clears it starts on another page.
  const [mainFolderInUse, setMainFolderInUse] = useState(false);
  const trimmedName = name.trim();

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmedName) {
      setError(EMPTY_FOLDER_NAME_MESSAGE);
      return;
    }
    setBusy(true);
    setError(null);
    setMainFolderInUse(false);
    try {
      await createSubfolder(trimmedName, 'tv');
      await onSwitch('tv', trimmedName);
    } catch (err: unknown) {
      setError(err instanceof Error && err.message ? err.message : SETUP_FAILED_MESSAGE);
      setMainFolderInUse(err instanceof SubfolderCreateError && err.code === 'MAIN_FOLDER_IN_USE');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      component="form"
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-[var(--radius-ui)] border border-border p-3"
    >
      <Box className="flex flex-col gap-1">
        <Typography variant="body2" className="font-semibold">
          Set up a TV shows folder
        </Typography>
        <Typography variant="caption" color="text.secondary">
          TV shows are saved in a folder of their own. Create one to switch this channel to it.
        </Typography>
      </Box>
      <TextField
        label="Folder name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        size="small"
        fullWidth
        disabled={busy || disabled}
        error={error === EMPTY_FOLDER_NAME_MESSAGE}
        helperText={trimmedName ? `Saved as __${trimmedName} in your downloads folder.` : undefined}
      />
      {error && (
        <Alert severity="error" onClose={() => { setError(null); setMainFolderInUse(false); }}>
          {error}
          {mainFolderInUse && (
            <>
              <Typography variant="body2" className="mt-1">{MAIN_FOLDER_MOVE_LINE}</Typography>
              <Link to={LIBRARY_FOLDERS_PATH} className="text-primary underline">Open Library folders</Link>
            </>
          )}
        </Alert>
      )}
      <Box>
        <Button type="submit" variant="contained" size="small" loading={busy} disabled={disabled}>
          Create TV shows folder
        </Button>
      </Box>
    </Box>
  );
}

export default TvFolderSetup;
