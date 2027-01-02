import React, { useCallback, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Info, Warning } from '../../../../lib/icons';
import { CircularProgress } from '../../../ui';
import { cn } from '../../../../lib/cn';
import type { LibraryFolder, LibraryLayout } from '../../../../types/tvShows';
import { useLibraryCheck } from '../../../../hooks/useLibraryCheck';
import type { UseScanAfterCheckResult } from '../../../../hooks/useScanAfterCheck';
import type { LibraryCheckIssue, LibraryCheckServerReport } from '../../../../types/libraryCheck';
import {
  SERVER_NAMES, SERVER_ORDER, ServerRef, ServerStatus, isOverlapIssue, joinNames, reportFor, serverStatuses,
} from '../../../../utils/libraryAttention';
import { folderKey } from '../../../../utils/libraryLayouts';
import { COPY_FAILED_MESSAGE } from '../../../../utils/copyText';
import { LibraryPageProvider, useLibraryPage } from '../../LibraryFoldersContext';
import { folderLabel } from '../../folderText';
import { ownFolderPath } from '../../../shared/LibraryCheck/libraryTypes';
import { ServerTabs } from '../../../shared/LibraryCheck/ServerTabs';
import { StepStateChip } from '../../../shared/LibraryCheck/StepStateChip';
import { serverTabLabel, tvLibraryState } from '../../../shared/LibraryCheck/stepState';
import { TvLibraryPanel } from '../../../shared/LibraryCheck/TvLibraryPanel';
import { usePlexMappingSuggestion } from '../../../shared/LibraryCheck/usePlexMappingSuggestion';
import { OverlapFixBlock } from '../OverlapFixBlock';
import { ServerCard } from '../ServerCard';
import { SetupBox, YOUR_STEP, NOT_ON_DISK, OWN_PATH_CAVEAT } from '../SetupBox';
import { notOnDiskYet } from '../serverCardRules';

const TABS_LABEL = 'Media servers';

export interface AddFolderServersStepProps {
  name: string;
  layout: LibraryLayout;
  /** The step's own check, so the footer can show its state */
  check: ReturnType<typeof useLibraryCheck>;
  /** The step's own check again from a library step, and its scan requests */
  stepCheck: UseScanAfterCheckResult;
  /** Close the dialog (Open Subscriptions navigates away) */
  onClose: () => void;
}

/** Step 2: what each server needs for the new folder. */
export function AddFolderServersStep({ name, layout, check, stepCheck, onClose }: AddFolderServersStepProps) {
  const page = useLibraryPage();
  const label = folderLabel(name, true);
  const folder: LibraryFolder = page.folders.find((entry) => folderKey(entry.name) === folderKey(name))
    ?? { name, layout, isDefault: false, hasFiles: false, channels: 0 };
  const statuses = serverStatuses(folder, check, page.configuredServers);
  const report = reportFor(check.data, name);
  const mapping = usePlexMappingSuggestion(check.data, check.applyPlexMapping, name, layout === 'tv');
  const overlap = layout === 'tv'
    ? report?.servers.find((entry) => entry.issues.some((issue) => isOverlapIssue(issue.code))) : undefined;
  const sections: Array<{ server: ServerRef; status: ServerStatus | null }> = check.data
    ? statuses.map((status) => ({ server: status, status }))
    : page.servers.map((server) => ({ server, status: null }));
  // useLibraryCheck asks in an effect: before that, the check reads as running, not as failed.
  const checking = check.loading || (!check.data && !check.error);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstServerRef = useRef<HTMLDivElement>(null);
  const focused = useRef(false);

  // Entering step 2: focus the first server section, or the heading when no server is connected.
  const focusEntry = useCallback(() => {
    (page.servers.length > 0 ? firstServerRef.current : headingRef.current)?.focus();
  }, [page.servers.length]);
  useEffect(() => {
    if (focused.current) return;
    focused.current = true;
    focusEntry();
  }, [focusEntry]);

  const missing = SERVER_ORDER.filter((type) => !page.servers.some((server) => server.serverType === type)).map((type) => SERVER_NAMES[type]);
  const notChecked = missing.length === 0 ? ''
    : `${joinNames(missing)} ${missing.length > 1 ? "aren't" : "isn't"} connected to Youtarr, so ${missing.length > 1 ? "they weren't" : "it wasn't"} checked. `;
  const unconnected = `${notChecked}Kodi isn't checked.`;
  // With no server to ask, Youtarr's own downloads path is the best path to offer.
  const ownBase = page.config.youtubeOutputDirectory || '';
  // A box under a server states the on-disk note itself; otherwise the step leads with it once.
  const boxStatesOnDisk = notOnDiskYet(folder) && sections.some(({ status }) => status?.display === 'noLibrary');
  const subfolderField = layout === 'tv' ? 'Channel Settings > TV Show' : 'Channel Settings > Subfolder';
  const switchVerb = layout === 'tv' ? 'switch it in' : 'pick it in';

  const onCopied = (ok: boolean) => {
    if (ok) page.notify('Copied');
    else page.notify(COPY_FAILED_MESSAGE, 'error');
  };
  // An overlap note on a TV shows folder carries the library edit that frees it, as on the Library folders page.
  function overlapFix(server: ServerRef, serverReport: LibraryCheckServerReport | null, issue: LibraryCheckIssue) {
    if (!isOverlapIssue(issue.code) || !serverReport) return null;
    return (
      <OverlapFixBlock issue={issue} server={server} report={serverReport}
        downloadsPath={check.data?.servers.find((entry) => entry.serverType === server.serverType)?.downloadsPath ?? null} />
    );
  }

  // The cards' own check buttons and lines read this step's check, not the page's.
  return (
    <LibraryPageProvider value={{ ...page, check, checkFromStep: stepCheck.checkFromStep, scanFor: stepCheck.scanFor }}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-[18px]">
        <h3 ref={headingRef} tabIndex={-1} className="font-display text-base font-semibold focus:outline-none">Set up your media servers</h3>
        {layout === 'videos' && !boxStatesOnDisk && <p className="text-[13px]">{NOT_ON_DISK}</p>}
        {page.servers.length === 0 ? (
          <>
            <p className="text-[13px] text-muted-foreground">No media server is connected, so Youtarr can&apos;t check. Create one library for {label} on the server you use:</p>
            <p className="text-[13px] font-semibold">{YOUR_STEP}</p>
            {(['plex', 'jellyfin', 'emby', 'kodi'] as const).map((server) => (
              <SetupBox key={server} server={server} folder={{ ...folder, layout }} showCheckAgain={false} grouped
                path={ownFolderPath(name, ownBase, server)} />
            ))}
            {ownBase && <p className="text-xs text-muted-foreground">{OWN_PATH_CAVEAT}</p>}
          </>
        ) : (
          <>
            <p className="text-[13px] text-muted-foreground">Youtarr doesn&apos;t create libraries. Here is what each server needs for {label}:</p>
            {overlap && (
              <p className="flex items-start gap-1.5 rounded-ui border border-warning p-2 text-[13px]">
                <Warning size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
                <span>
                  {SERVER_NAMES[overlap.serverType]} library {overlap.libraries.find((library) => library.relation === 'covers')?.name ?? ''} shows your whole
                  downloads folder, so a TV library for {label} {overlap.serverType === 'plex' ? 'would show its episodes a second time.' : 'would stay empty.'}{' '}
                  <button type="button" onClick={page.openStartTv}
                    className={cn('text-primary underline', page.phone && 'inline-flex min-h-[44px] items-center')}>See your options</button>
                </span>
              </p>
            )}
            {layout === 'tv' ? (
              <ServerTabs label={TABS_LABEL} tabs={sections.map(({ server }, index) => {
                const serverReport = report?.servers.find((entry) => entry.serverType === server.serverType) ?? null;
                const state = tvLibraryState(serverReport, checking);
                return {
                  key: server.serverType,
                  label: serverTabLabel(server.name, state),
                  content: (
                    <div role="region" aria-label={server.name} data-testid={`add-folder-server-${server.serverType}`}
                      ref={index === 0 ? firstServerRef : undefined} tabIndex={index === 0 ? -1 : undefined} className="focus:outline-none">
                      {sections.length === 1 && (
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">{server.name}</span>
                          {state && <StepStateChip status={state} />}
                        </div>
                      )}
                      <TvLibraryPanel folder={name} server={server} report={serverReport} checking={checking}
                        downloadsPath={check.data?.servers.find((entry) => entry.serverType === server.serverType)?.downloadsPath ?? null}
                        serverError={check.data?.servers.find((entry) => entry.serverType === server.serverType)?.error ?? null}
                        checkError={check.data ? null : check.error} scan={stepCheck.scanFor(name, server.serverType)}
                        mapping={server.serverType === 'plex' ? mapping : undefined} onApplyPlexMapping={check.applyPlexMapping}
                        yourStep scanHint onCheckAgain={() => { void stepCheck.checkFromStep(); }} issueFix={(issue) => overlapFix(server, serverReport, issue)}
                        onCopied={onCopied} phone={page.phone} />
                    </div>
                  ),
                };
              })} />
            ) : sections.map(({ server, status }, index) => (
              // One section per server, kept across the check so focus stays on the first one.
              <div key={server.serverType} data-testid={`add-folder-server-${server.serverType}`}
                ref={index === 0 ? firstServerRef : undefined} tabIndex={index === 0 ? -1 : undefined} className="focus:outline-none">
                {status ? (
                  <ServerCard folder={{ ...folder, layout }} status={status} compact
                    downloadsPath={check.data?.servers.find((entry) => entry.serverType === server.serverType)?.downloadsPath ?? null} />
                ) : !check.error && (
                  <p className="flex items-center gap-1.5 text-[13px]"><CircularProgress size={14} />Checking {server.name}...</p>
                )}
              </div>
            ))}
          </>
        )}
        {page.servers.length > 0 && (
          <p className="flex items-start gap-1.5 text-[12.5px] text-muted-foreground"><Info size={13} aria-hidden="true" className="mt-0.5 shrink-0" />{unconnected}</p>
        )}
        <div className="flex flex-wrap items-center gap-2 rounded-ui border border-info p-2.5 text-[13px]">
          <span className="min-w-0 flex-1">
            Next: choose channels for {label}. A channel saves here once you {switchVerb} {subfolderField}.
          </span>
          <Link to="/subscriptions" onClick={onClose}
            className={cn('rounded-ui border border-primary px-2 text-primary', page.phone ? 'inline-flex min-h-[44px] w-full items-center justify-center' : 'py-0.5')}>
            Open Subscriptions
          </Link>
        </div>
      </div>
    </LibraryPageProvider>
  );
}
