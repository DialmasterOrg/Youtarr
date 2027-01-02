import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { StepStateChip } from '../StepStateChip';

describe('StepStateChip', () => {
  test.each([
    ['todo', 'To do'],
    ['done', 'Done'],
    ['unknown', 'Could not check'],
  ] as const)('%s reads %s, as text', (state, text) => {
    render(<StepStateChip status={{ state, issues: 0 }} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  test('a step with issues reads their count', () => {
    render(<StepStateChip status={{ state: 'issues', issues: 2 }} />);
    expect(screen.getByText('2 issues')).toBeInTheDocument();
  });
});
