import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from '../../../../lib/icons';
import { CircularProgress } from '../../../ui';
import { cn } from '../../../../lib/cn';
import ConfirmDialog from '../../../shared/ConfirmDialog';
import type { FolderDeletionBlocker, LibraryFolder } from '../../../../types/tvShows';
import { DeleteBlockedError, useSubfolders } from '../../../../hooks/useSubfolders';
import { LIBRARY_FOLDERS_UPDATED_EVENT, LibraryFoldersUpdatedDetail } from '../../../../hooks/useLibraryFolders';
import { SERVER_NAMES, reportFor } from '../../../../utils/libraryAttention';
import { useLibraryPage } from '../../LibraryFoldersContext';
import { useLibraryFolderDetail } from '../../hooks/useLibraryFolderDetail';
import { countOf, folderLabel, joinList, units } from '../../folderText';
import { ChannelLinks } from '../ChannelLinks';

const DELETE_FAILED_MESSAGE = 'Failed to delete the folder';
const LINK_CLASS = 'text-primary underline';
const PHONE_LINK_CLASS = 'inline-flex min-h-[44px] items-center';
const FILES_ADVICE = 'Delete or move them first. Videos of a channel you unsubscribed from can be deleted on its channel page.';

export interface DeleteFolderDialogProps {
  folder: LibraryFolder;
  onClose: () => void;
  /** stepServers: the servers whose "Your step" line the dialog showed */
  onDeleted: (folder: LibraryFolder, stepServers?: string[]) => void;
}

const namesOf = (items: Array<{ name: string }>): string => joinList(items.map((item) => item.name));

function MoreLine({ more }: { more: number }) {
  return more > 0 ? <p className="text-muted-foreground">and {more} more</p> : null;
}

function BlockerBlock({ blocker, folder }: { blocker: FolderDeletionBlocker; folder: LibraryFolder }) {
  const { phone } = useLibraryPage();
  const linkClass = cn(LINK_CLASS, phone && PHONE_LINK_CLASS);
  if (blocker.code === 'channels') {
    return (
      <div className="flex flex-col gap-1">
        <p>{blocker.count === 1 ? '1 channel is saved here:' : `${countOf(blocker.count, 'channel', 'channels')} are saved here:`}</p>
        <ChannelLinks channels={blocker.items} limit={blocker.items.length} />
        <MoreLine more={blocker.more} />
        <p>Change {blocker.count === 1 ? 'its' : 'their'} folder in Channel Settings first.</p>
      </div>
    );
  }
  if (blocker.code === 'playlists') {
    return (
      <div className="flex flex-col gap-1">
        <p>{blocker.count === 1 ? '1 playlist saves here:' : `${countOf(blocker.count, 'playlist', 'playlists')} save here:`}</p>
        <ul className="list-disc pl-5">
          {blocker.items.map((playlist) => (
            <li key={playlist.playlistId}><Link to={`/playlist/${playlist.playlistId}`} className={linkClass}>{playlist.name}</Link></li>
          ))}
        </ul>
        <MoreLine more={blocker.more} />
        <p>Change the folder in each playlist&apos;s settings first.</p>
      </div>
    );
  }
  if (blocker.code === 'default') {
    return (
      <div className="flex flex-col gap-1">
        <p>It is the default folder. Choose another one in Core settings first.</p>
        <Link to="/settings/core#folders" className={linkClass}>Open Core settings</Link>
      </div>
    );
  }
  if (blocker.code === 'newChannels') {
    return (
      <div className="flex flex-col gap-1">
        <p>New channels start as TV shows in this folder. Choose another one in Core settings first.</p>
        <Link to="/settings/core#folders" className={linkClass}>Open Core settings</Link>
      </div>
    );
  }
  // Only files with no video on record: there is no count or list to give.
  if (blocker.count === 0) {
    return (
      <div className="flex flex-col gap-1">
        <p>{blocker.untracked.length > 0 ? `It still holds files Youtarr does not track: ${blocker.untracked.join(', ')}.` : 'It still holds files on disk.'}</p>
        <p>{FILES_ADVICE}</p>
      </div>
    );
  }
  const unit = units(folder.layout);
  return (
    <div className="flex flex-col gap-1">
      <p>It still holds {countOf(blocker.count, `downloaded ${unit.one}`, `downloaded ${unit.many}`)}:</p>
      <ul className="list-disc pl-5">
        {blocker.items.map((item) => (
          <li key={item.name}>{`${item.name} (${item.videoCount})${item.subscribed === false ? ` - ${item.channelName ?? 'Unknown channel'}, not subscribed` : ''}`}</li>
        ))}
      </ul>
      <MoreLine more={blocker.more} />
      {blocker.untracked.length > 0 && <p>It also holds files Youtarr does not track: {blocker.untracked.join(', ')}.</p>}
      <p>{FILES_ADVICE}</p>
    </div>
  );
}

/** Delete a folder: says what the delete changes, or names everything that blocks it. Mounted only while open. */
export function DeleteFolderDialog({ folder, onClose, onDeleted }: DeleteFolderDialogProps) {
  const { token, check, configuredServers } = useLibraryPage();
  const { deleteSubfolder } = useSubfolders(token);
  const { detail, loading: detailLoading, error: detailError } = useLibraryFolderDetail(token, folder.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<FolderDeletionBlocker[] | null>(null);
  const [refusedWithoutReasons, setRefusedWithoutReasons] = useState(false);
  const label = folderLabel(folder.name);
  const deletion = detail?.deletion ?? null;
  const blockers = refused ?? deletion?.blockers ?? [];
  const blocked = blockers.length > 0;
  const loading = !refused && !refusedWithoutReasons && detailLoading;
  const canDelete = !blocked && !refusedWithoutReasons && Boolean(deletion);

  // One line per connected server: its first library on the folder, and how many more there are.
  const libraryLines = (check.data ? reportFor(check.data, folder.name)?.servers ?? [] : [])
    .filter((entry) => configuredServers.includes(entry.serverType))
    .flatMap((entry) => {
      const libraries = entry.libraries.filter((library) => library.relation === 'exact');
      if (libraries.length === 0) return [];
      const [first] = libraries;
      const extra = libraries.length - 1;
      const named = extra > 0 ? `${first.name} and ${extra} more` : first.name;
      const serverName = SERVER_NAMES[entry.serverType];
      return [{ serverName, text: `Your step: remove or edit the ${serverName} library ${named} that ${extra > 0 ? 'point' : 'points'} at ${first.location}.` }];
    });

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteSubfolder(folder.name);
      const detail: LibraryFoldersUpdatedDetail = { deleted: folder.name };
      window.dispatchEvent(new CustomEvent(LIBRARY_FOLDERS_UPDATED_EVENT, { detail }));
      onDeleted(folder, libraryLines.map((line) => line.serverName));
    } catch (err: unknown) {
      if (err instanceof DeleteBlockedError && err.blockers.length > 0) {
        setRefused(err.blockers);
      } else {
        if (err instanceof DeleteBlockedError) setRefusedWithoutReasons(true);
        setError(err instanceof Error && err.message ? err.message : DELETE_FAILED_MESSAGE);
      }
    } finally {
      setBusy(false);
    }
  };

  const resets = deletion?.resets;
  const channels = resets?.channels ?? [];
  const playlists = resets?.playlists ?? [];

  return (
    <ConfirmDialog open title={`Delete ${label}?`} tone="danger" confirmLabel="Delete folder" cancelLabel={blocked ? 'Close' : 'Cancel'}
      confirmIcon={<Trash2 size={14} aria-hidden="true" />} busy={busy} confirmDisabled={loading || !canDelete}
      onCancel={onClose} onConfirm={() => { void confirm(); }}>
      <div className="flex flex-col gap-3 text-[13px]">
        {loading && <p className="flex items-center gap-2"><CircularProgress size={14} />Checking what {label} holds...</p>}
        {!loading && detailError && !refused && <p role="alert" className="text-destructive">{detailError}</p>}
        {blocked && (
          <>
            <p className="font-semibold">{`${label} can't be deleted yet.`}</p>
            {blockers.map((blocker) => <BlockerBlock key={blocker.code} blocker={blocker} folder={folder} />)}
          </>
        )}
        {canDelete && (
          <>
            <p>It&apos;s empty and nothing saves to it. Youtarr removes it from this list and deletes the empty folder from disk.</p>
            {channels.length > 0 && (
              <p>
                {channels.length === 1
                  ? `1 unsubscribed channel that was saved here goes back to the default folder: ${namesOf(channels)}.`
                  : `${countOf(channels.length, 'unsubscribed channel', 'unsubscribed channels')} that were saved here go back to the default folder: ${namesOf(channels)}.`}
              </p>
            )}
            {playlists.length > 0 && (
              <p>
                {playlists.length === 1
                  ? `1 unfollowed playlist goes back to the default folder: ${namesOf(playlists)}.`
                  : `${countOf(playlists.length, 'unfollowed playlist', 'unfollowed playlists')} go back to the default folder: ${namesOf(playlists)}.`}
              </p>
            )}
            {deletion?.removesPlexMapping && <p>Its Plex refresh setting is removed too.</p>}
            {libraryLines.map((line) => <p key={line.text}>{line.text}</p>)}
          </>
        )}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
    </ConfirmDialog>
  );
}
