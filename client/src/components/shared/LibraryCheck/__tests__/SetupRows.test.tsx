import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SetupRows } from '../SetupRows';
import { copyText } from '../../../../utils/copyText';

jest.mock('../../../../utils/copyText', () => ({ ...jest.requireActual('../../../../utils/copyText'), copyText: jest.fn() }));

const mockCopy = copyText as jest.MockedFunction<typeof copyText>;

describe('SetupRows', () => {
  beforeEach(() => {
    mockCopy.mockReset();
    mockCopy.mockResolvedValue(true);
  });

  test('renders the title, each key and value, and the closing line', () => {
    render(<SetupRows server="plex" layout="tv" path={{ text: '/yt/__TV', copyable: true }} />);

    expect(screen.getByText('In Plex: Settings > Manage > Libraries > Add Library')).toBeInTheDocument();
    expect(screen.getByText('Library type')).toBeInTheDocument();
    expect(screen.getByText('TV Shows')).toBeInTheDocument();
    expect(screen.getByText('Folder (as Plex sees it)')).toBeInTheDocument();
    expect(screen.getByText('/yt/__TV')).toBeInTheDocument();
    expect(screen.getByText('Agent (Advanced tab)')).toBeInTheDocument();
    expect(screen.getByText('Plex NFO Series (or Plex Personal Media)')).toBeInTheDocument();
    expect(screen.getByText('Use local assets')).toBeInTheDocument();
    expect(screen.getByText('On (the default)')).toBeInTheDocument();
    expect(screen.getByText(/pick Plex TV Series\.$/)).toBeInTheDocument();
  });

  test('has no closing line when the guide has none', () => {
    render(<SetupRows server="plex" layout="videos" path={{ text: '/yt/__Kids', copyable: true }} />);

    expect(screen.getByText('Plex Personal Media')).toBeInTheDocument();
    expect(screen.queryByText(/keeps its default/)).not.toBeInTheDocument();
  });

  test('offers a copy button for a copyable path and reports the result', async () => {
    const onCopied = jest.fn();
    render(<SetupRows server="emby" layout="videos" path={{ text: '/yt/__Kids', copyable: true }} onCopied={onCopied} />);

    await userEvent.click(screen.getByRole('button', { name: 'Copy path' }));

    expect(mockCopy).toHaveBeenCalledWith('/yt/__Kids');
    expect(onCopied).toHaveBeenCalledWith(true);
  });

  test('gives the copy button a 44px target on phones', () => {
    render(<SetupRows server="plex" layout="tv" path={{ text: '/yt/__TV', copyable: true }} />);

    expect(screen.getByRole('button', { name: 'Copy path' })).toHaveClass('max-md:h-11', 'max-md:w-11');
  });

  test('reports a failed copy', async () => {
    mockCopy.mockResolvedValue(false);
    const onCopied = jest.fn();
    render(<SetupRows server="emby" layout="videos" path={{ text: '/yt/__Kids', copyable: true }} onCopied={onCopied} />);

    await userEvent.click(screen.getByRole('button', { name: 'Copy path' }));

    expect(onCopied).toHaveBeenCalledWith(false);
  });

  test('with a handler, leaves the copy feedback to it', async () => {
    render(<SetupRows server="emby" layout="videos" path={{ text: '/yt/__Kids', copyable: true }} onCopied={jest.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Copy path' }));

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  test('without a handler, says the path was copied', async () => {
    render(<SetupRows server="emby" layout="videos" path={{ text: '/yt/__Kids', copyable: true }} />);
    expect(screen.getByRole('status')).toHaveTextContent('');

    await userEvent.click(screen.getByRole('button', { name: 'Copy path' }));

    expect(screen.getByRole('status')).toHaveTextContent('Copied');
  });

  test('without a handler, says when the copy failed', async () => {
    mockCopy.mockResolvedValue(false);
    render(<SetupRows server="emby" layout="videos" path={{ text: '/yt/__Kids', copyable: true }} />);

    await userEvent.click(screen.getByRole('button', { name: 'Copy path' }));

    expect(screen.getByRole('status')).toHaveTextContent("Couldn't copy to the clipboard");
  });

  test('has no copy button for a path that is only a description', () => {
    render(
      <SetupRows
        server="jellyfin"
        layout="videos"
        path={{ text: '__Kids in your downloads folder, as Jellyfin sees it', copyable: false }}
      />
    );

    expect(screen.getByText('__Kids in your downloads folder, as Jellyfin sees it')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy path' })).not.toBeInTheDocument();
  });
});
