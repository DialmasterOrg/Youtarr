import React, { useId, useRef } from 'react';
import { Alert, AlertTitle, Button } from '../../ui';
import { useLibraryPage } from '../LibraryFoldersContext';

const TITLE = 'Videos are saved directly in the downloads folder';
const TEXT = 'This still works. To use TV shows, Youtarr first moves these videos into a Videos folder; '
  + 'you review the move before anything moves.';

export interface MainFolderNoticeProps {
  /** Focus something else once the move dialog closes over a notice the move removed (the main folder is empty) */
  onGone?: () => void;
}

/** The main folder panel's way out of the main folder, while videos are still saved in it. */
export function MainFolderNotice({ onGone }: MainFolderNoticeProps) {
  const page = useLibraryPage();
  const titleId = useId();
  const moveButtonRef = useRef<HTMLButtonElement>(null);
  const full = page.phone ? 'min-h-[44px] w-full' : undefined;
  // Radix gives focus back to this button; a finished move reloads the folders and the notice, and the button, are gone.
  const focusAfterMove = (event: Event) => {
    if (moveButtonRef.current) return;
    event.preventDefault();
    onGone?.();
  };
  return (
    <div className="px-4 py-3">
      <Alert severity="info" role="region" aria-labelledby={titleId} className="text-[13px]">
        <AlertTitle id={titleId}>{TITLE}</AlertTitle>
        <p>{TEXT}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="contained" size="sm" onClick={page.openStartTv} className={full}>Start using TV shows</Button>
          <Button ref={moveButtonRef} variant="outlined" size="sm" className={full}
            onClick={() => page.reviewMainFolderMove(null, { onCloseAutoFocus: focusAfterMove })}>
            Move into a Videos folder
          </Button>
        </div>
      </Alert>
    </div>
  );
}
