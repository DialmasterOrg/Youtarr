import React from 'react';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { render } from '@testing-library/react';
import { NavSidebar } from '../NavSidebar';
import { ThemeEngineProvider } from '../../../contexts/ThemeEngineContext';
import { TooltipProvider } from '../../ui/tooltip';

// Suppress storage widget — it makes real API calls
jest.mock('../StorageFooterWidget', () => ({
  StorageFooterWidget: () => null,
}));

const CHANNELS_ITEM = {
  key: 'channels',
  label: 'Channels',
  oldLabel: 'Your Channels',
  icon: <span>ChannelsIcon</span>,
  to: '/channels',
  subItems: [
    { key: 'channels-list', label: 'Your Channels', to: '/channels' },
    { key: 'channels-subscriptions', label: 'Imports', to: '/channels/imports' },
  ],
};

const DOWNLOADS_ITEM = {
  key: 'downloads',
  label: 'Downloads',
  oldLabel: 'Manage Downloads',
  icon: <span>DownloadsIcon</span>,
  to: '/downloads',
  subItems: [
    { key: 'download-manual', label: 'Manual Download', to: '/downloads/manual' },
    { key: 'download-activity', label: 'Activity', to: '/downloads/activity' },
    { key: 'download-history', label: 'History', to: '/downloads/history' },
  ],
};

const SETTINGS_ITEM = {
  key: 'settings',
  label: 'Settings',
  oldLabel: 'Configuration',
  icon: <span>SettingsIcon</span>,
  to: '/settings',
  subItems: [
    { key: 'core', label: 'Core', to: '/settings/core' },
    { key: 'appearance', label: 'Appearance', to: '/settings/appearance' },
  ],
};

const NAV_ITEMS = [CHANNELS_ITEM, DOWNLOADS_ITEM, SETTINGS_ITEM];

const DEFAULT_SIDEBAR_PROPS = {
  isMobile: false,
  isTopNav: false,
  drawerOpenMobile: false,
  collapsed: false,
  navItems: NAV_ITEMS,
  token: null,
  onCloseMobile: jest.fn(),
};

/** Button that triggers client-side navigation to a given route */
function NavigationTrigger({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button data-testid={`go-to-${to.replace(/\//g, '-')}`} onClick={() => navigate(to)}>
      Go to {to}
    </button>
  );
}

function renderSidebar(initialRoute: string, props = {}) {
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <ThemeEngineProvider>
        <TooltipProvider>
          <NavigationTrigger to="/channels" />
          <NavigationTrigger to="/settings/core" />
          <NavigationTrigger to="/settings/appearance" />
          <NavigationTrigger to="/downloads/activity" />
          <NavSidebar {...DEFAULT_SIDEBAR_PROPS} {...props} />
        </TooltipProvider>
      </ThemeEngineProvider>
    </MemoryRouter>
  );
}

// ─────────────────────────────────────────────────────────────────
// SECTION: Sub-item visibility based on current route
// ─────────────────────────────────────────────────────────────────

describe('NavSidebar – sub-item visibility', () => {
  it('shows channels sub-items when at the channels root page', () => {
    renderSidebar('/channels');

    expect(screen.getByText('Imports')).toBeInTheDocument();
    expect(screen.getAllByText('Channels').length).toBeGreaterThan(0);
  });

  it('shows channels sub-items when at the imports sub-page', () => {
    renderSidebar('/channels/imports');

    expect(screen.getByText('Imports')).toBeInTheDocument();
    expect(screen.getAllByText('Channels').length).toBeGreaterThan(0);
  });

  it('shows settings sub-items when at the settings root page', () => {
    renderSidebar('/settings');

    expect(screen.getByText('Core')).toBeInTheDocument();
    expect(screen.getByText('Appearance')).toBeInTheDocument();
  });

  it('shows settings sub-items when at a settings sub-page (/settings/core)', () => {
    renderSidebar('/settings/core');

    expect(screen.getByText('Core')).toBeInTheDocument();
    expect(screen.getByText('Appearance')).toBeInTheDocument();
  });

  it('shows settings sub-items when at a different settings sub-page (/settings/appearance)', () => {
    renderSidebar('/settings/appearance');

    expect(screen.getByText('Core')).toBeInTheDocument();
    expect(screen.getByText('Appearance')).toBeInTheDocument();
  });

  it('shows downloads sub-items when at a downloads sub-page (/downloads/activity)', () => {
    renderSidebar('/downloads/activity');

    expect(screen.getByText('Manual Download')).toBeInTheDocument();
    expect(screen.getByText('Activity')).toBeInTheDocument();
    expect(screen.getByText('History')).toBeInTheDocument();
  });

  it('does not show settings sub-items when at an unrelated route (/channels)', () => {
    renderSidebar('/channels');

    expect(screen.queryByText('Core')).not.toBeInTheDocument();
    expect(screen.queryByText('Appearance')).not.toBeInTheDocument();
  });

  it('does not show downloads sub-items when at an unrelated route (/channels)', () => {
    renderSidebar('/channels');

    expect(screen.queryByText('Manual Download')).not.toBeInTheDocument();
    expect(screen.queryByText('Activity')).not.toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────
// SECTION: Grouped sub-items
// ─────────────────────────────────────────────────────────────────

const GROUPED_SETTINGS_ITEM = {
  ...SETTINGS_ITEM,
  hideSubItemsOnMobile: true,
  subItems: [
    { key: 'core', label: 'Core', to: '/settings/core', group: 'Downloads & library' },
    { key: 'cookies', label: 'Cookies', to: '/settings/cookies', group: 'Downloads & library' },
    { key: 'appearance', label: 'Appearance', to: '/settings/appearance', group: 'System' },
  ],
};
const GROUPED_NAV_ITEMS = [CHANNELS_ITEM, DOWNLOADS_ITEM, GROUPED_SETTINGS_ITEM];

describe('NavSidebar – grouped sub-items', () => {
  it('prints each group heading once, above its first sub-item', () => {
    renderSidebar('/settings/core', { navItems: GROUPED_NAV_ITEMS });

    const rows = screen.getAllByText(/^(Downloads & library|Core|Cookies|System|Appearance)$/);
    expect(rows.map((row) => row.textContent)).toEqual(['Downloads & library', 'Core', 'Cookies', 'System', 'Appearance']);
  });

  it('scrolls the current page\'s sub-item into view', () => {
    // jest.setup.ts stubs scrollIntoView on HTMLElement.prototype
    const scrollIntoView = jest.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    try {
      renderSidebar('/settings/appearance', { navItems: GROUPED_NAV_ITEMS });

      expect(scrollIntoView.mock.instances).toEqual([screen.getByRole('link', { name: 'Appearance' })]);
    } finally {
      scrollIntoView.mockRestore();
    }
  });

  it('scrolls the sub-item into view once more when its page is reopened, not on other re-renders', async () => {
    const user = userEvent.setup();
    const scrollIntoView = jest.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    try {
      renderSidebar('/settings/appearance', { navItems: GROUPED_NAV_ITEMS });

      await user.hover(screen.getByRole('link', { name: 'Core' }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('link', { name: /^SettingsIcon/ }));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('link', { name: 'Appearance' }));
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    } finally {
      scrollIntoView.mockRestore();
    }
  });

  it('links grouped sub-items like any other', () => {
    renderSidebar('/settings/core', { navItems: GROUPED_NAV_ITEMS });

    expect(screen.getByRole('link', { name: 'Cookies' })).toHaveAttribute('href', '/settings/cookies');
    expect(screen.queryByRole('link', { name: 'System' })).not.toBeInTheDocument();
  });
});

describe('NavSidebar – phone sub-item strip', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--mobile-nav-total-offset-px');
  });

  it('shows the strip for a section that keeps its sub-items on phones', () => {
    renderSidebar('/downloads/activity', { navItems: GROUPED_NAV_ITEMS, isMobile: true });

    expect(screen.getByTestId('mobile-subnav')).toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue('--mobile-nav-total-offset-px')).toBe('112');
  });

  it('shows no strip, and reserves no room for one, on a section that hides its sub-items on phones', () => {
    renderSidebar('/settings/core', { navItems: GROUPED_NAV_ITEMS, isMobile: true });

    expect(screen.queryByTestId('mobile-subnav')).not.toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue('--mobile-nav-total-offset-px')).toBe('64');
    expect(screen.getByRole('button', { name: /Settings/ })).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────
// SECTION: Sub-items re-appear after navigating away and back
// This covers a regression where sub-items were hidden after the
// Collapse component unmounted and then re-mounted (unmountOnExit bug).
// ─────────────────────────────────────────────────────────────────

describe('NavSidebar – sub-items re-appear after navigation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('shows settings sub-items again after navigating away to /channels and back', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderSidebar('/settings/core');

    // Sub-items are visible initially
    expect(screen.getByText('Core')).toBeInTheDocument();

    // Navigate away to /channels — wait for Collapse animation to unmount
    await user.click(screen.getByTestId('go-to--channels'));
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('Core')).not.toBeInTheDocument();

    // Navigate back to a settings sub-page — sub-items MUST reappear (regression guard)
    await user.click(screen.getByTestId('go-to--settings-core'));
    act(() => { jest.runAllTimers(); });
    expect(screen.getByText('Core')).toBeInTheDocument();
    expect(screen.getByText('Appearance')).toBeInTheDocument();
  });

  it('shows downloads sub-items again after navigating away and back', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderSidebar('/downloads/activity');

    expect(screen.getByText('Activity')).toBeInTheDocument();

    await user.click(screen.getByTestId('go-to--channels'));
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('Activity')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('go-to--downloads-activity'));
    act(() => { jest.runAllTimers(); });
    expect(screen.getByText('Activity')).toBeInTheDocument();
    expect(screen.getByText('Manual Download')).toBeInTheDocument();
    expect(screen.getByText('History')).toBeInTheDocument();
  });

  it('correctly switches expanded section when navigating between sections', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderSidebar('/settings/core');

    // Settings open
    expect(screen.getByText('Core')).toBeInTheDocument();
    expect(screen.queryByText('Activity')).not.toBeInTheDocument();

    // Navigate to downloads — wait for settings section to collapse/unmount
    await user.click(screen.getByTestId('go-to--downloads-activity'));
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('Core')).not.toBeInTheDocument();
    expect(screen.getByText('Activity')).toBeInTheDocument();

    // Navigate back to settings — downloads section collapses, settings expands
    await user.click(screen.getByTestId('go-to--settings-appearance'));
    act(() => { jest.runAllTimers(); });
    expect(screen.getByText('Core')).toBeInTheDocument();
    expect(screen.getByText('Appearance')).toBeInTheDocument();
    expect(screen.queryByText('Activity')).not.toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────
// SECTION: Collapsed sidebar hides sub-items (by design)
// ─────────────────────────────────────────────────────────────────

describe('NavSidebar – collapsed state', () => {
  it('hides sub-items when sidebar is collapsed', () => {
    renderSidebar('/settings/core', { collapsed: true });

    // Sub-items should not be visible when sidebar is fully collapsed
    expect(screen.queryByText('Core')).not.toBeInTheDocument();
    expect(screen.queryByText('Appearance')).not.toBeInTheDocument();
  });

  it('does not render a yt-dlp update badge in the sidebar footer', () => {
    renderSidebar('/channels', {
      versionLabel: 'v1.59.0 • yt-dlp: 2025.09.23',
      ytDlpUpdateAvailable: true,
      ytDlpUpdateTooltip: 'yt-dlp update available (2025.10.01). Go to Settings > YT-DLP to update.',
    });

    expect(screen.queryByLabelText(/yt-dlp update available/i)).not.toBeInTheDocument();
  });

  it('shows section icons when the preference is enabled', () => {
    localStorage.setItem('uiThemeMode', 'playful');
    localStorage.setItem('uiSectionIconsVisible:playful', 'true');

    renderSidebar('/channels');

    expect(screen.getByText('ChannelsIcon')).toBeInTheDocument();
  });

  it('hides section icons when the preference is disabled', () => {
    localStorage.setItem('uiThemeMode', 'playful');
    localStorage.setItem('uiSectionIconsVisible:playful', 'false');

    renderSidebar('/channels');

    expect(screen.queryByText('ChannelsIcon')).not.toBeInTheDocument();
  });
});
