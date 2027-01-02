import React from 'react';
import { Typography } from '../../ui';
import type { MainFolderPlan } from '../../../types/reorganize';
import type { LibraryCheckResponse } from '../../../types/libraryCheck';
import type { LibraryFolder } from '../../../types/tvShows';
import { useConfig } from '../../../hooks/useConfig';
import { folderKey } from '../../../utils/libraryLayouts';
import { SetupRows } from '../LibraryCheck/SetupRows';
import { folderServerPath } from '../LibraryCheck/libraryTypes';
import { ServerTabs } from '../LibraryCheck/ServerTabs';
import { ServerSetup, detectSetup, tvFolderSteps } from '../LibraryCheck/tvSetupPaths';
import { FolderPathsStep, OwnPathsEditStep } from './CopyPathButton';
import { ServerSteps } from './ServerSteps';
import { OWN_PATH_CAVEAT, libraryEditLine } from './reorganizeText';
import { nothingToChangeLine } from './mainFolderText';

const TABS_LABEL = 'Your steps on each media server';

function distinctFolders(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    if (seen.has(folderKey(name))) return false;
    seen.add(folderKey(name));
    return true;
  });
}

// The folders as they will be once the move finishes: an empty main folder and the Videos folders.
function foldersAfterMove(videosFolders: string[]): LibraryFolder[] {
  const folder = (name: string, hasFiles: boolean): LibraryFolder => ({ name, layout: 'videos', isDefault: false, hasFiles, channels: 0 });
  return [folder('', false), ...distinctFolders(videosFolders).map((name) => folder(name, true))];
}

/** With no media server to ask: the result's generic library edit, on Youtarr's own paths. */
function OwnPathsReviewEdit({ token, videosFolders }: { token: string | null; videosFolders: string[] }) {
  const { config } = useConfig(token);
  const ownBase = config.youtubeOutputDirectory || '';
  return (
    <div className="flex flex-col gap-1">
      <OwnPathsEditStep ownBase={ownBase} folders={videosFolders} />
      {ownBase && <Typography variant="caption" color="text.secondary">{OWN_PATH_CAVEAT}</Typography>}
    </div>
  );
}

/** Narrowing a library on the whole downloads folder, in the words of the move's result. */
function WholeLibraryEdit({ server, videosFolders }: { server: ServerSetup & { whole: NonNullable<ServerSetup['whole']> }; videosFolders: string[] }) {
  const paths = videosFolders.map((name) => folderServerPath(name, server.downloadsPath, server.name));
  const { lead, tail } = libraryEditLine({
    serverType: server.serverType, serverName: server.name, libraryName: server.whole.name, location: server.whole.location,
  }, paths.length);
  return <div className="text-sm leading-relaxed [overflow-wrap:anywhere]"><FolderPathsStep lead={lead} tail={tail} paths={paths} /></div>;
}

/** Step 1 before the move: the whole-folder library's edit, nothing to change, a Videos library to add, or the generic edit. */
function EditStep({ token, server, videosFolders, noServerToAsk }: {
  token: string | null; server: ServerSetup | undefined; videosFolders: string[]; noServerToAsk: boolean;
}) {
  if (server?.kind === 'whole' && server.whole) return <WholeLibraryEdit server={{ ...server, whole: server.whole }} videosFolders={videosFolders} />;
  // No library on the whole downloads folder; with none per folder either, step 2 also says the Videos folders need one.
  if (server?.kind === 'perFolder' || server?.kind === 'none') return <Typography variant="body2">{nothingToChangeLine(server.name)}</Typography>;
  if (noServerToAsk) return <OwnPathsReviewEdit token={token} videosFolders={videosFolders} />;
  return <OwnPathsEditStep ownBase={server?.downloadsPath ?? ''} folders={videosFolders} />;
}

export interface MainFolderReviewStepsProps {
  token: string | null;
  plan: MainFolderPlan;
  /** The Videos folders a library on the whole downloads folder has to show once narrowed, the target first */
  videosFolders: string[];
  /** The check, filtered to the folders the move fills; null when none answered */
  check: LibraryCheckResponse | null;
  /** No server answered (none connected, or the check failed) */
  noServerToAsk: boolean;
}

/** Each media server's two steps once the main folder is empty, by server, without states. */
export function MainFolderReviewSteps({ token, plan, videosFolders, check, noServerToAsk }: MainFolderReviewStepsProps) {
  const servers = (check?.servers ?? []).map((server) => ({ serverType: server.serverType, name: server.name }));
  const setup = detectSetup(foldersAfterMove(videosFolders), check, servers);
  const tabs = tvFolderSteps(setup).servers.map((group) => {
    const server = setup.servers.find((entry) => entry.serverType === group.serverType);
    const addTv = group.steps.find((step) => step.setup);
    const others = group.steps.filter((step) => !step.setup && server?.kind !== 'whole');
    const downloadsPath = group.serverType === 'kodi' ? null : server?.downloadsPath;
    return {
      key: group.serverType,
      label: group.name,
      content: (
        <ServerSteps
          server={group.serverType}
          stepOne={<EditStep token={token} server={server} videosFolders={videosFolders} noServerToAsk={noServerToAsk} />}
          stepTwo={addTv && (
            <div className="flex flex-col gap-1.5 text-sm">
              <span>{addTv.text}</span>
              <SetupRows server={group.serverType} layout="tv" path={folderServerPath(plan.tvFolder ?? '', downloadsPath, group.name)} />
              {others.map((step) => <span key={step.text}>{step.text}</span>)}
            </div>
          )}
        />
      ),
    };
  });
  return <ServerTabs label={TABS_LABEL} tabs={tabs} />;
}
