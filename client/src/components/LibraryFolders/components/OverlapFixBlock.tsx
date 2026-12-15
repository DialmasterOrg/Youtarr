import React from 'react';
import { Button } from '../../ui';
import { cn } from '../../../lib/cn';
import type { LibraryCheckIssue, LibraryCheckServerReport } from '../../../types/libraryCheck';
import { ServerRef, folderState, needsLibrary } from '../../../utils/libraryAttention';
import { useLibraryPage } from '../LibraryFoldersContext';
import { countOf, folderLabel, units } from '../folderText';
import { joinServerPath } from '../../shared/LibraryCheck/libraryTypes';
import { overlapAddStep, overlapRemoveStep } from '../../shared/LibraryCheck/serverMenus';
import { scanHintLine } from '../../shared/LibraryCheck/scanText';
import { overlapEditStep } from '../mediaServerText';
import { CopyButton } from './CopyButton';

/** What editing a library's folders does to the items already in it; with folders to add, why they come first. */
export function editNote(libraryName: string, serverName: string, addsFolders: boolean): string {
  const kept = `${libraryName} keeps its type, so editing its folders is enough.`;
  return addsFolders
    ? `${kept} Add first, then remove: in that order the videos stay in ${serverName} with their watch state.`
    : `${kept} Their watch state stays.`;
}

export interface OverlapFixBlockProps {
  issue: LibraryCheckIssue;
  server: ServerRef;
  report: LibraryCheckServerReport;
  downloadsPath: string | null;
}

/** The exact library edit for a nestedLibrary / overlap issue (UI 5.7.2.2). */
export function OverlapFixBlock({ issue, server, report, downloadsPath }: OverlapFixBlockProps) {
  const page = useLibraryPage();
  const main = page.folders.find((entry) => !entry.name) ?? null;
  const mainState = main ? folderState(main) : 'emptyMain';
  const library = report.libraries.find((entry) => entry.id === issue.libraryId);
  const name = library?.name ?? `library ${issue.libraryId}`;
  const location = library?.location ?? '';
  const videoFolders = page.folders.filter((entry) => entry.name && entry.layout === 'videos' && needsLibrary(folderState(entry)));
  const mainUnit = units(main?.layout ?? 'videos');

  return (
    <div className="rounded-ui border border-border bg-card px-2.5 py-2 text-[13px]">
      <p className="font-semibold">Your step: fix it in {server.name}</p>
      <ol className="mt-1 list-decimal space-y-1.5 pl-5">
        {videoFolders.length > 0 ? (
          <>
            <li>
              {overlapAddStep(server.serverType, name)}
              {downloadsPath ? (
                <ul className="mt-1 space-y-0.5">
                  {videoFolders.map((entry) => {
                    const text = joinServerPath(downloadsPath, entry.name);
                    return (
                      <li key={entry.name} className="flex items-center gap-1 font-mono text-xs">
                        <span className="[overflow-wrap:anywhere]">{text}</span><CopyButton text={text} />
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <> {videoFolders.map((entry) => folderLabel(entry.name)).join(', ')} inside your downloads folder, as {server.name} sees it</>
              )}
            </li>
            <li>{overlapRemoveStep(location)}</li>
          </>
        ) : (
          <li>{overlapEditStep(server.serverType, name, location)}</li>
        )}
        {main && mainState === 'holdsVideos' && (
          <li>
            {(main.fileCount ?? 0) > 0 ? countOf(main.fileCount ?? 0, mainUnit.one, mainUnit.many) : 'Files Youtarr does not track'}
            {main.fileCount === 1 ? ` still sits in the main folder; ${name} would stop showing it.` : ` still sit in the main folder; ${name} would stop showing them.`}
          </li>
        )}
        <li>
          Then check again.{' '}
          <Button variant="outlined" size="sm" onClick={() => { void page.checkFromStep(); }}
            className={page.phone ? 'mt-1 min-h-[44px] w-full' : 'h-[30px]'}>
            Check again
          </Button>
        </li>
      </ol>
      <p className="mt-1.5 text-xs text-muted-foreground">{scanHintLine(server.serverType)}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">{editNote(name, server.name, videoFolders.length > 0)}</p>
      <button type="button" onClick={page.openStartTv} className={cn('mt-1 text-xs text-primary underline', page.phone && 'inline-flex min-h-[44px] items-center')}>See all your options</button>
    </div>
  );
}
