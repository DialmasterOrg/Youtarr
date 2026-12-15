import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { ServerSteps } from '../ServerSteps';

const HINT = 'If videos do not show up in Emby afterwards: right-click the library card and choose Scan Library Files.';

describe('ServerSteps', () => {
  test('two numbered steps, each with its body and state', () => {
    render(<ServerSteps server="emby" stepOne={<p>edit body</p>} stepOneState={{ state: 'todo', issues: 0 }} stepTwo={<p>tv body</p>}
      stepTwoState={{ state: 'issues', issues: 1 }} />);

    expect(screen.getByRole('heading', { name: '1. Re-point your existing library' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2. Add a TV shows library' })).toBeInTheDocument();
    expect(screen.getByText('edit body')).toBeInTheDocument();
    expect(screen.getByText('tv body')).toBeInTheDocument();
    expect(screen.getByText('To do')).toBeInTheDocument();
    expect(screen.getByText('1 issue')).toBeInTheDocument();
  });

  test("the server's guide link opens in a new tab", () => {
    render(<ServerSteps server="emby" stepOne={null} stepTwo={null} />);

    const link = screen.getByRole('link', { name: 'Full Emby guide' });
    expect(link).toHaveAttribute('href', 'https://dialmasterorg.github.io/Youtarr/docs/media-servers/emby/#tv-shows');
    expect(link).toHaveAttribute('target', '_blank');
  });

  test('the hint sits behind Videos not showing up?, a button that says whether it is open', async () => {
    render(<ServerSteps server="emby" stepOne={null} stepTwo={null} hint={HINT} />);

    const toggle = screen.getByRole('button', { name: 'Videos not showing up?' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(HINT)).not.toBeVisible();

    await userEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(HINT)).toBeVisible();
  });

  test('without states or a hint (the review), no chip and no disclosure', () => {
    render(<ServerSteps server="plex" stepOne={<p>edit body</p>} stepTwo={<p>tv body</p>} />);

    expect(screen.queryByText('To do')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Videos not showing up?' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Full Plex guide' })).toBeInTheDocument();
  });
});
