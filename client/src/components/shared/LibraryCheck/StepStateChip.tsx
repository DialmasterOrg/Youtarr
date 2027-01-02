import React from 'react';
import { Chip } from '../../ui';
import { StepStatus, stepLabel } from './stepState';

const COLORS = { done: 'success', issues: 'warning', todo: 'default', unknown: 'default' } as const;

/** A step's state as a chip of text: To do, Done, Could not check, or its issue count. */
export function StepStateChip({ status }: { status: StepStatus }) {
  return <Chip size="small" variant="outlined" color={COLORS[status.state]} label={stepLabel(status)} className="shrink-0" />;
}
