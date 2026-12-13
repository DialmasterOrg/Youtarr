import React, { useId, useState } from 'react';
import { ChevronDown, ChevronUp } from '../../../lib/icons';
import { SetupServer, guideLink } from '../LibraryCheck/libraryTypes';
import { StepStatus } from '../LibraryCheck/stepState';
import { StepStateChip } from '../LibraryCheck/StepStateChip';
import { SCAN_HINT_TOGGLE, STEP_ONE_TITLE, STEP_TWO_TITLE } from './mainFolderText';

function Step({ title, state, children }: { title: string; state?: StepStatus | null; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{title}</h4>
        {state && <StepStateChip status={state} />}
      </div>
      {children}
    </div>
  );
}

/** The server's scan hint, folded away until something goes wrong. */
function HintDisclosure({ hint }: { hint: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-[32px] items-center gap-1 text-[13px] text-primary max-md:min-h-[44px]">
        {SCAN_HINT_TOGGLE}
        {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
      </button>
      <p id={id} hidden={!open} className="text-[12.5px] text-muted-foreground">{hint}</p>
    </div>
  );
}

export interface ServerStepsProps {
  server: SetupServer;
  /** Step 1: the existing library to re-point */
  stepOne: React.ReactNode;
  stepOneState?: StepStatus | null;
  /** Step 2: the TV shows library to add */
  stepTwo: React.ReactNode;
  stepTwoState?: StepStatus | null;
  /** The server's scan hint, behind a disclosure; none in the review */
  hint?: string;
}

/** A main folder move's two steps on one media server, then its scan hint and guide link. */
export function ServerSteps({ server, stepOne, stepOneState, stepTwo, stepTwoState, hint }: ServerStepsProps) {
  const guide = guideLink(server);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Step title={STEP_ONE_TITLE} state={stepOneState}>{stepOne}</Step>
      <Step title={STEP_TWO_TITLE} state={stepTwoState}>{stepTwo}</Step>
      {hint && <HintDisclosure hint={hint} />}
      <a href={guide.href} target="_blank" rel="noopener noreferrer"
        className="self-start text-[13px] text-primary underline max-md:inline-flex max-md:min-h-[44px] max-md:items-center">
        {guide.text}
      </a>
    </div>
  );
}
