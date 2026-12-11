import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Box, Button, TextField, Typography } from '../../ui';
import { LibraryLayout } from '../../../types/tvShows';
import { SubfolderCreateError } from '../../../hooks/useSubfolders';
import { LIBRARY_FOLDERS_PATH } from '../../../utils/libraryLayouts';
import { MAIN_FOLDER_IN_USE_STEP } from '../../shared/LibraryCheck/tvSetupPaths';

export const DEFAULT_TV_FOLDER_NAME = 'TV Shows';
export const EMPTY_FOLDER_NAME_MESSAGE = 'Enter a folder name.';
const SETUP_FAILED_MESSAGE = "Couldn't set up the TV shows folder.";
// The Library folders page opens Start using TV shows for this address.
const START_TV_PATH = `${LIBRARY_FOLDERS_PATH}?start=tv`;

export interface TvFolderSetupProps {
  /** Creates the TV folder; rejects with the server's message */
  createSubfolder: (name: string, layout: LibraryLayout) => Promise<void>;
  /** Switches the channel into the new folder; rejects with the server's message */
  onSwitch: (layout: LibraryLayout, folder: string) => Promise<void>;
  /** Videos are still saved in the main folder: the TV shows folder comes after the main folder move */
  mainFolderInUse?: boolean;
  /** A create was refused because the main folder is in use: the step now links Start using TV shows */
  onMainFolderInUse?: () => void;
  disabled?: boolean;
}

/** Inline step that creates a TV folder and moves the channel into it. */
function TvFolderSetup({ createSubfolder, onSwitch, mainFolderInUse = false, onMainFolderInUse, disabled = false }: TvFolderSetupProps) {
  const [name, setName] = useState(DEFAULT_TV_FOLDER_NAME);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A create refused because videos still sit in the main folder: the server knew before this channel's answer did.
  const [refusedForMainFolder, setRefusedForMainFolder] = useState(false);
  const trimmedName = name.trim();

  if (mainFolderInUse || refusedForMainFolder) {
    return (
      <Box className="flex flex-col gap-3 rounded-[var(--radius-ui)] border border-border p-3">
        <Typography variant="body2" className="font-semibold">
          Set up a TV shows folder
        </Typography>
        <Alert severity="info" role="status">{MAIN_FOLDER_IN_USE_STEP}</Alert>
        <Box>
          <Button asChild variant="contained" size="small">
            <Link to={START_TV_PATH}>Start using TV shows</Link>
          </Button>
        </Box>
      </Box>
    );
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmedName) {
      setError(EMPTY_FOLDER_NAME_MESSAGE);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createSubfolder(trimmedName, 'tv');
      await onSwitch('tv', trimmedName);
    } catch (err: unknown) {
      if (err instanceof SubfolderCreateError && err.code === 'MAIN_FOLDER_IN_USE') {
        setRefusedForMainFolder(true);
        onMainFolderInUse?.();
        return;
      }
      setError(err instanceof Error && err.message ? err.message : SETUP_FAILED_MESSAGE);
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
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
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
