import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import TvFolderSetup from '../TvFolderSetup';
import { SubfolderCreateError } from '../../../../hooks/useSubfolders';

describe('TvFolderSetup', () => {
  const setup = () => {
    const calls: string[] = [];
    const createSubfolder = jest.fn(async (name: string, layout: string) => { calls.push(`create:${name}:${layout}`); });
    const onSwitch = jest.fn(async (layout: string, folder: string) => { calls.push(`switch:${layout}:${folder}`); });
    render(<TvFolderSetup createSubfolder={createSubfolder} onSwitch={onSwitch} />);
    return { calls, createSubfolder, onSwitch, user: userEvent.setup() };
  };

  test('suggests "TV Shows" and shows where it is saved', () => {
    setup();

    expect(screen.getByLabelText('Folder name')).toHaveValue('TV Shows');
    expect(screen.getByText('Saved as __TV Shows in your downloads folder.')).toBeInTheDocument();
  });

  test('titles the form and says what creating the folder does', () => {
    setup();

    expect(screen.getByText('Set up a TV shows folder')).toBeInTheDocument();
    expect(screen.getByText('TV shows are saved in a folder of their own. Create one to switch this channel to it.')).toBeInTheDocument();
  });

  test('falls back to its own message when the failure has none', async () => {
    render(<TvFolderSetup createSubfolder={jest.fn().mockRejectedValue(new Error(''))} onSwitch={jest.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

    expect(await screen.findByText("Couldn't set up the TV shows folder.")).toBeInTheDocument();
  });

  test('refuses an empty name without calling the server', async () => {
    const { user, createSubfolder } = setup();

    await user.clear(screen.getByLabelText('Folder name'));
    await user.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

    expect(screen.getByText('Enter a folder name.')).toBeInTheDocument();
    expect(createSubfolder).not.toHaveBeenCalled();
  });

  test('creates the suggested folder as a TV folder, then switches the channel to it', async () => {
    const { user, calls } = setup();

    await user.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

    await waitFor(() => {
      expect(calls).toEqual(['create:TV Shows:tv', 'switch:tv:TV Shows']);
    });
  });

  test('trims the typed name', async () => {
    const { user, calls } = setup();

    await user.clear(screen.getByLabelText('Folder name'));
    await user.type(screen.getByLabelText('Folder name'), '  Shows  ');
    await user.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

    await waitFor(() => {
      expect(calls).toEqual(['create:Shows:tv', 'switch:tv:Shows']);
    });
  });

  test('shows the server message and stops when the folder cannot be created', async () => {
    const refusal =
      'Videos are still saved directly in the downloads folder. They have to move into a folder before a TV shows folder can be added.';
    const createSubfolder = jest.fn().mockRejectedValue(new Error(refusal));
    const onSwitch = jest.fn();
    render(<TvFolderSetup createSubfolder={createSubfolder} onSwitch={onSwitch} />);

    await userEvent.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

    expect(await screen.findByText(refusal)).toBeInTheDocument();
    expect(onSwitch).not.toHaveBeenCalled();
    expect(screen.queryByText(/That move starts/)).not.toBeInTheDocument();
  });

  describe('while the main folder is in use', () => {
    const MOVE_FIRST = 'Videos are still saved directly in the downloads folder. Adding a TV shows folder starts with moving them into a '
      + 'Videos folder; you review the move first.';

    const renderInUse = (props: Partial<React.ComponentProps<typeof TvFolderSetup>> = {}) => {
      const createSubfolder = jest.fn();
      render(
        <MemoryRouter>
          <TvFolderSetup createSubfolder={createSubfolder} onSwitch={jest.fn()} mainFolderInUse {...props} />
        </MemoryRouter>
      );
      return { createSubfolder };
    };

    test('keeps the heading and says, in the neutral tone, that the move comes first', () => {
      renderInUse();
      expect(screen.getByText('Set up a TV shows folder')).toBeInTheDocument();
      const note = screen.getByRole('status');
      expect(note).toHaveTextContent(MOVE_FIRST);
      expect(note).toHaveClass('text-info');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    test('links Start using TV shows to the Library folders page, which opens it', () => {
      renderInUse();
      expect(screen.getByRole('link', { name: 'Start using TV shows' })).toHaveAttribute('href', '/settings/library?start=tv');
    });

    test('offers no name field and no Create TV shows folder', () => {
      renderInUse();
      expect(screen.queryByLabelText('Folder name')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Create TV shows folder' })).not.toBeInTheDocument();
      expect(screen.queryByText('TV shows are saved in a folder of their own. Create one to switch this channel to it.')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Open Library folders' })).not.toBeInTheDocument();
    });

    test('a create refused because the main folder is in use turns the form into the same text and link', async () => {
      const refusal =
        'Videos are still saved directly in the downloads folder. They have to move into a folder before a TV shows folder can be added.';
      render(
        <MemoryRouter>
          <TvFolderSetup createSubfolder={jest.fn().mockRejectedValue(new SubfolderCreateError(refusal, 'MAIN_FOLDER_IN_USE'))} onSwitch={jest.fn()} />
        </MemoryRouter>
      );

      await userEvent.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

      expect(await screen.findByRole('link', { name: 'Start using TV shows' })).toHaveAttribute('href', '/settings/library?start=tv');
      expect(screen.getByRole('status')).toHaveTextContent(MOVE_FIRST);
      expect(screen.queryByText(refusal)).not.toBeInTheDocument();
      expect(screen.queryByText(/That move starts/)).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Open Library folders' })).not.toBeInTheDocument();
    });

    test('that refusal is reported to the section once', async () => {
      const onMainFolderInUse = jest.fn();
      render(
        <MemoryRouter>
          <TvFolderSetup createSubfolder={jest.fn().mockRejectedValue(new SubfolderCreateError('In use.', 'MAIN_FOLDER_IN_USE'))}
            onSwitch={jest.fn()} onMainFolderInUse={onMainFolderInUse} />
        </MemoryRouter>
      );

      await userEvent.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

      await screen.findByRole('link', { name: 'Start using TV shows' });
      expect(onMainFolderInUse).toHaveBeenCalledTimes(1);
    });
  });

  test('shows the server message when the switch is refused', async () => {
    const refusal = "TV shows are video-only. Change this channel's download type to Video Only first.";
    render(
      <TvFolderSetup
        createSubfolder={jest.fn().mockResolvedValue(undefined)}
        onSwitch={jest.fn().mockRejectedValue(new Error(refusal))}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Create TV shows folder' }));

    expect(await screen.findByText(refusal)).toBeInTheDocument();
  });

  test('disables the form while the section is locked', () => {
    render(<TvFolderSetup createSubfolder={jest.fn()} onSwitch={jest.fn()} disabled />);

    expect(screen.getByLabelText('Folder name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Create TV shows folder' })).toBeDisabled();
  });
});
