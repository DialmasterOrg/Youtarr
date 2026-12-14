import React, { useEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { LIBRARY_FOLDERS_PATH } from '../../../../utils/libraryLayouts';
import { Button, MenuItem, Select, SelectChangeEvent, TextField } from '../../../ui';
import { stripSubfolderPrefix } from '../../../../utils/subfolderDisplay';
import { tvSubfolderMatch } from '../../../../utils/tvFolders';
import { Plus as AddIcon, Settings as SettingsIcon } from '../../../../lib/icons';
import { cn } from '../../../../lib/cn';
import { useMediaQuery } from '../../../../hooks/useMediaQuery';
import { useSubfolders } from '../../../../hooks/useSubfolders';
import { SubfolderAutocomplete } from '../../../shared/SubfolderAutocomplete';
import { AddSubfolderDialog } from '../../../shared/AddSubfolderDialog';
import { ManageSubfoldersDialog } from '../../../shared/ManageSubfoldersDialog';
import { SettingsSection } from '../../common/SettingsSection';
import { SettingRow, settingDescriptionId } from '../../common/SettingRow';
import { DefaultSubfolderDialog } from './AffectedChannelsDialog';
import type { ConfigState, DeploymentEnvironment } from '../../types';

const PHONE_QUERY = '(max-width: 767px)';
const DOWNLOADS_FOLDER_ID = 'youtubeOutputDirectory';
// Inside the container YOUTUBE_OUTPUT_DIR is only this label: the volume line
// decides which host folder Youtarr really uses, and a hand-written compose
// file can map one folder while the label names another.
const DOWNLOADS_FOLDER_NOTE = {
  elfhosted: 'This path is configured by your platform deployment and cannot be changed here.',
  docker: 'Shown from YOUTUBE_OUTPUT_DIR. The volume mapping for the downloads folder decides which folder Youtarr '
    + 'really uses: to move the library, change both and restart.',
};

const NEW_CHANNELS_ID = 'newChannelTvFolder';
const NEW_CHANNELS_DESCRIPTION = 'Preselected when you add a channel; you can still change it there. Channels you already have, '
  + 'playlists and imported subscriptions are not affected.';

/** True once a folder list request has finished without an error, false while one runs or after a failure. */
function useListLoaded(loading: boolean, error: Error | null): boolean {
  const requested = useRef(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loading) {
      requested.current = true;
      setLoaded(false);
      return;
    }
    if (requested.current) setLoaded(error === null);
  }, [loading, error]);
  return loaded;
}

interface PendingDefault {
  subfolder: string | null;
  /** Just created with Add Subfolder (already saved), so declining only skips the default */
  isNew: boolean;
}

export interface CoreFoldersSectionProps {
  config: ConfigState;
  deploymentEnvironment: DeploymentEnvironment;
  onConfigChange: (updates: Partial<ConfigState>) => void;
  token: string | null;
  /** The saved newChannelTvFolder; a draft equal to it is never changed here */
  savedNewChannelTvFolder?: string;
}

/** Settings > Core: the downloads folder and the default subfolder. */
export function CoreFoldersSection({
  config, deploymentEnvironment, onConfigChange, token, savedNewChannelTvFolder = '',
}: CoreFoldersSectionProps) {
  const phone = useMediaQuery(PHONE_QUERY);
  const { subfolders, tvSubfolders, loading, error, createSubfolder } = useSubfolders(token);
  const [addOpen, setAddOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [pendingDefault, setPendingDefault] = useState<PendingDefault | null>(null);
  const elfhosted = deploymentEnvironment.platform?.toLowerCase() === 'elfhosted';
  const listLoaded = useListLoaded(loading, error);
  const startFolder = tvSubfolderMatch(config.newChannelTvFolder, tvSubfolders);

  // An unsaved pick of a folder deleted since (Manage Subfolders) would make every
  // save fail with no control left to change it: it goes back to the saved value,
  // which the server does not judge (unchanged). Not to "": an empty list from a
  // failed layouts request would then turn a working saved folder off unseen.
  useEffect(() => {
    const draft = config.newChannelTvFolder || '';
    if (!listLoaded || !draft.trim() || startFolder !== null || draft === savedNewChannelTvFolder) return;
    onConfigChange({ newChannelTvFolder: savedNewChannelTvFolder });
  }, [listLoaded, startFolder, config.newChannelTvFolder, savedNewChannelTvFolder, onConfigChange]);

  const requestDefault = (subfolder: string | null, meta?: { isNewlyCreated?: boolean }) => {
    if ((config.defaultSubfolder || '') === (subfolder || '')) return;
    setPendingDefault({ subfolder, isNew: meta?.isNewlyCreated === true });
  };

  const handleAdd = (name: string) => {
    setAddOpen(false);
    createSubfolder(name).catch((err: unknown) => {
      console.error('Failed to persist subfolder:', err);
    });
    requestDefault(name, { isNewlyCreated: true });
  };

  return (
    <>
      <SettingsSection id="folders" title="Folders" description="Where downloads are saved.">
        <SettingRow controlId={DOWNLOADS_FOLDER_ID} label="Downloads folder"
          description={elfhosted ? DOWNLOADS_FOLDER_NOTE.elfhosted : DOWNLOADS_FOLDER_NOTE.docker}>
          <TextField id={DOWNLOADS_FOLDER_ID} name={DOWNLOADS_FOLDER_ID} fullWidth disabled className="[&_input]:font-mono"
            value={config.youtubeOutputDirectory} aria-describedby={settingDescriptionId(DOWNLOADS_FOLDER_ID)} />
        </SettingRow>
        <div className={cn(phone ? 'px-4 py-3.5' : 'px-5 py-4')}>
          <div className="md:max-w-md">
            <SubfolderAutocomplete mode="global" value={config.defaultSubfolder || null} onChange={requestDefault}
              subfolders={subfolders} tvSubfolders={tvSubfolders} loading={loading} label="Default Subfolder" showAddAction={false}
              helperText="Where untracked channels and channels set to 'Default Subfolder' download. No subfolder: the root of the downloads folder." />
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Folder types and media server libraries are on the{' '}
            <RouterLink to={LIBRARY_FOLDERS_PATH} className="underline">Library folders</RouterLink> page.
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Button variant="text" size="sm" startIcon={<AddIcon size={14} />} onClick={() => setAddOpen(true)}>Add Subfolder</Button>
            <Button variant="text" size="sm" startIcon={<SettingsIcon size={14} />} onClick={() => setManageOpen(true)}>Manage Subfolders</Button>
          </div>
        </div>
        {tvSubfolders.length > 0 && (
          <SettingRow controlId={NEW_CHANNELS_ID} label="New channels start as" controlSize="select" stackControlOnPhone
            description={NEW_CHANNELS_DESCRIPTION}
            control={(
              <Select id={NEW_CHANNELS_ID} size="small"
                inputProps={{ 'aria-describedby': settingDescriptionId(NEW_CHANNELS_ID) }}
                value={startFolder ?? ''}
                onChange={(event: SelectChangeEvent<string>) => onConfigChange({ newChannelTvFolder: event.target.value })}>
                <MenuItem value="">Videos</MenuItem>
                {tvSubfolders.map((folder) => (
                  <MenuItem key={folder} value={stripSubfolderPrefix(folder)}>TV show in {folder}</MenuItem>
                ))}
              </Select>
            )} />
        )}
      </SettingsSection>

      <AddSubfolderDialog open={addOpen} onClose={() => setAddOpen(false)} onAdd={handleAdd} existingSubfolders={subfolders} />
      <ManageSubfoldersDialog open={manageOpen} onClose={() => setManageOpen(false)} token={token} />
      <DefaultSubfolderDialog open={pendingDefault !== null} subfolder={pendingDefault?.subfolder ?? null}
        isNew={pendingDefault?.isNew === true} token={token}
        onCancel={() => setPendingDefault(null)}
        onConfirm={() => { onConfigChange({ defaultSubfolder: pendingDefault?.subfolder || '' }); setPendingDefault(null); }} />
    </>
  );
}
