import React, { useId, useMemo, useState } from 'react';
import { Info } from '../../../../lib/icons';
import { Button, Dialog, DialogActions, DialogTitle, TextField } from '../../../ui';
import { cn } from '../../../../lib/cn';
import { COPY_FAILED_MESSAGE } from '../../../../utils/copyText';
import { SERVER_NAMES } from '../../../../utils/libraryAttention';
import { SETUP_SERVER_NAMES, SetupServer } from '../../../shared/LibraryCheck/libraryTypes';
import { SetupRows } from '../../../shared/LibraryCheck/SetupRows';
import { useLibraryPage } from '../../LibraryFoldersContext';
import { detectSetup, isMainFolderInUse, setupLines, tvFolderSteps } from '../../tvSetupPaths';
import { DEFAULT_TV_FOLDER_NAME } from '../../../ChannelPage/components/TvFolderSetup';
import { CopyButton } from '../CopyButton';
import { folderNameError } from './AddFolderNameStep';

const INTRO = 'TV shows folders save each channel as a show: Season folders by upload year, episodes numbered by upload time, '
  + 'an .nfo for every episode. Your Videos folders keep working as they are.';
const REBUILD_NOTE = 'A library you remove and create again starts over: played state and resume positions in it are not restored.';
const GUIDE_BASE_URL = 'https://dialmasterorg.github.io/Youtarr/docs/media-servers';
const GUIDE_SERVERS: SetupServer[] = ['plex', 'jellyfin', 'emby', 'kodi'];

/** Start using TV shows: the detected setup and the steps to add a TV shows folder. */
export function StartTvShowsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const page = useLibraryPage();
  const titleId = useId();
  const setup = useMemo(() => detectSetup(page.folders, page.check.data, page.servers), [page.folders, page.check.data, page.servers]);
  const steps = tvFolderSteps(setup);
  // Over a used main folder the TV shows folder comes after the main folder move: the button opens its review.
  const moveFirst = isMainFolderInUse(page.folders);
  const [tvFolder, setTvFolder] = useState(DEFAULT_TV_FOLDER_NAME);
  const trimmed = tvFolder.trim();
  const nameError = folderNameError(tvFolder, page.folders.map((folder) => folder.name));
  const full = page.phone ? 'min-h-[44px] w-full' : undefined;
  const onCopied = (ok: boolean) => {
    if (ok) page.notify('Copied');
    else page.notify(COPY_FAILED_MESSAGE, 'error');
  };
  const addTvFolder = () => {
    onClose();
    page.openAddFolder('tv');
  };
  const guideServers: SetupServer[] = page.servers.length > 0
    ? [...page.servers.map((server) => server.serverType), 'kodi']
    : GUIDE_SERVERS;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth fullScreen={page.phone} aria-labelledby={titleId}>
      <DialogTitle id={titleId} onClose={onClose}>Start using TV shows</DialogTitle>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-[13px]">
        <p>{INTRO}</p>
        <div className="rounded-ui border border-border bg-background p-3">
          <h3 className="font-semibold">Your setup now</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{setupLines(setup).map((line) => <li key={line}>{line}</li>)}</ul>
        </div>
        {moveFirst ? (
          <div>
            <h3 className="font-semibold">What happens</h3>
            <ol className="mt-1 list-decimal space-y-1.5 pl-5">
              <li>Youtarr moves your videos out of the downloads folder into a Videos folder. You review the move first.</li>
              <li>
                Youtarr creates your TV shows folder.
                <div className="mt-2.5 max-w-sm">
                  <TextField label="TV shows folder name" value={tvFolder} onChange={(event) => setTvFolder(event.target.value)}
                    size="small" fullWidth error={Boolean(nameError)}
                    helperText={nameError ?? (trimmed ? `Saved as __${trimmed} in your downloads folder.` : undefined)} />
                </div>
              </li>
              <li>You update your media server libraries. The steps for each server are in the review and again when the move has finished.</li>
              <li>You switch a channel to TV show in Channel Settings &gt; TV Show.</li>
            </ol>
          </div>
        ) : (
          <div>
            <h3 className="font-semibold">In Youtarr</h3>
            <ol className="mt-1 list-decimal space-y-1.5 pl-5">
              {steps.youtarr.map((step) => (
                <li key={step.text}>
                  {step.text}
                  {step.note && <p className="text-muted-foreground">{step.note}</p>}
                  {step.action && (
                    <div className="mt-1">
                      <Button variant="outlined" size="sm" onClick={addTvFolder} className={full}>{step.actionLabel}</Button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
        {steps.servers.map((group) => (
          <div key={group.serverType}>
            <h3 className="font-semibold">On {group.name}</h3>
            <ol className="mt-1 list-decimal space-y-1.5 pl-5">
              {group.steps.map((step) => (
                <li key={step.text}>
                  <span>{step.text}</span>
                  {step.paths && step.paths.length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {step.paths.map((path) => (
                        <li key={path.text} className={cn('flex items-center gap-1', path.copyable && 'font-mono text-xs')}>
                          <span className="[overflow-wrap:anywhere]">{path.text}</span>{path.copyable && <CopyButton text={path.text} />}
                        </li>
                      ))}
                    </ul>
                  )}
                  {step.after && <span> {step.after}</span>}
                  {step.setup && (
                    <div className="mt-1.5 rounded-ui border border-border bg-card px-2.5 py-2">
                      <SetupRows server={group.serverType} layout="tv" path={step.setup.path} onCopied={onCopied} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        ))}
        <p className="flex items-start gap-1.5 text-[12.5px] text-muted-foreground">
          <Info size={13} aria-hidden="true" className="mt-0.5 shrink-0" />{REBUILD_NOTE}
        </p>
      </div>
      {/* On phones the column is reversed, so the primary button comes first, as in Add folder; the links keep their order. */}
      <DialogActions className={cn('border-t border-border px-5 py-3', page.phone && 'flex-col-reverse gap-2')}>
        <div className={page.phone ? 'flex w-full flex-col' : 'contents'}>
          {guideServers.map((server) => (
            <a key={server} href={`${GUIDE_BASE_URL}/${server}/#tv-shows`} target="_blank" rel="noopener noreferrer"
              className={cn('text-[13px] text-primary underline', page.phone && 'flex min-h-[44px] items-center')}>
              Full {server === 'kodi' ? SETUP_SERVER_NAMES.kodi : SERVER_NAMES[server]} guide
            </a>
          ))}
        </div>
        {!page.phone && <span className="flex-1" />}
        <Button variant="text" onClick={onClose} className={full}>Close</Button>
        {moveFirst && (
          <Button variant="contained" disabled={!trimmed || nameError !== null} className={full}
            onClick={() => page.reviewMainFolderMove(trimmed, { onClosedWhileRunning: onClose })}>
            Review the move
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
