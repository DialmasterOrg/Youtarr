import React from 'react';
import { render, screen, within, fireEvent, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { SubfolderAutocomplete } from '../SubfolderAutocomplete';
import { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } from '../../../utils/channelHelpers';

// Mock AddSubfolderDialog to simplify testing
jest.mock('../AddSubfolderDialog', () => ({
  AddSubfolderDialog: function MockAddSubfolderDialog({
    open,
    onClose,
    onAdd,
  }: {
    open: boolean;
    onClose: () => void;
    onAdd: (name: string) => void;
  }) {
    const React = require('react');
    const [inputValue, setInputValue] = React.useState('');
    if (!open) return null;
    return React.createElement('div', { 'data-testid': 'add-subfolder-dialog' },
      React.createElement('label', { htmlFor: 'subfolder-name-input' }, 'Subfolder Name'),
      React.createElement('input', {
        id: 'subfolder-name-input',
        value: inputValue,
        onChange: (e: { target: { value: string } }) => setInputValue(e.target.value),
      }),
      React.createElement('button', {
        'data-testid': 'dialog-close',
        onClick: onClose,
      }, 'Close'),
      React.createElement('button', {
        'data-testid': 'dialog-add',
        onClick: () => onAdd(inputValue || 'NewFolder'),
      }, 'Add Subfolder'),
    );
  }
}));

describe('SubfolderAutocomplete', () => {
  const mockOnChange = jest.fn();
  const defaultSubfolders = ['__Sports', '__Music', '__Tech'];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Global Mode', () => {
    const globalModeProps = {
      mode: 'global' as const,
      value: null,
      onChange: mockOnChange,
      subfolders: defaultSubfolders,
    };

    test('renders with correct label', () => {
      render(<SubfolderAutocomplete {...globalModeProps} />);
      expect(screen.getByLabelText('Subfolder')).toBeInTheDocument();
    });

    test('renders with custom label', () => {
      render(<SubfolderAutocomplete {...globalModeProps} label="Custom Label" />);
      expect(screen.getByLabelText('Custom Label')).toBeInTheDocument();
    });

    test('shows "No Subfolder (root)" special option when dropdown opened', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...globalModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(within(screen.getByRole('listbox')).getByText('No Subfolder (root)')).toBeInTheDocument();
    });

    test('shows existing subfolders with __ prefix', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...globalModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(screen.getByText('__Sports')).toBeInTheDocument();
      expect(screen.getByText('__Music')).toBeInTheDocument();
      expect(screen.getByText('__Tech')).toBeInTheDocument();
    });

    test('shows "Add Subfolder" action option', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...globalModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(screen.getByText('Add Subfolder')).toBeInTheDocument();
    });

    test('displays null value as "No Subfolder (root)"', () => {
      render(<SubfolderAutocomplete {...globalModeProps} value={null} />);

      const autocomplete = screen.getByRole('combobox');
      expect(autocomplete).toHaveValue('No Subfolder (root)');
    });

    test('displays subfolder value with __ prefix', () => {
      render(<SubfolderAutocomplete {...globalModeProps} value="Sports" />);

      const autocomplete = screen.getByRole('combobox');
      expect(autocomplete).toHaveValue('__Sports');
    });

    test('calls onChange with null when "No Subfolder (root)" selected', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...globalModeProps} value="Sports" />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(within(screen.getByRole('listbox')).getByText('No Subfolder (root)'));

      expect(mockOnChange).toHaveBeenCalledWith(null);
    });

    test('calls onChange with clean value when subfolder selected', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...globalModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('__Sports'));

      expect(mockOnChange).toHaveBeenCalledWith('Sports');
    });
  });

  describe('Channel Mode', () => {
    const channelModeProps = {
      mode: 'channel' as const,
      value: null,
      onChange: mockOnChange,
      subfolders: defaultSubfolders,
    };

    test('shows "No Subfolder (root)" special option', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...channelModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(within(screen.getByRole('listbox')).getByText('No Subfolder (root)')).toBeInTheDocument();
    });

    test('shows "Default Subfolder (root)" when no defaultSubfolderDisplay', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...channelModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(screen.getByText('Default Subfolder (root)')).toBeInTheDocument();
    });

    test('shows "Default Subfolder (__name)" when defaultSubfolderDisplay provided', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...channelModeProps} defaultSubfolderDisplay="Videos" />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(screen.getByText('Default Subfolder (__Videos)')).toBeInTheDocument();
    });

    test('calls onChange with GLOBAL_DEFAULT_SENTINEL when default option selected', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...channelModeProps} value={null} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('Default Subfolder (root)'));

      expect(mockOnChange).toHaveBeenCalledWith(GLOBAL_DEFAULT_SENTINEL);
    });

    test('displays GLOBAL_DEFAULT_SENTINEL as "Default Subfolder"', () => {
      render(<SubfolderAutocomplete {...channelModeProps} value={GLOBAL_DEFAULT_SENTINEL} />);

      const autocomplete = screen.getByRole('combobox');
      expect(autocomplete).toHaveValue('Default Subfolder (root)');
    });
  });

  describe('Download Mode', () => {
    const downloadModeProps = {
      mode: 'download' as const,
      value: null,
      onChange: mockOnChange,
      subfolders: defaultSubfolders,
    };

    test('shows "No override (use channel settings)" special option', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...downloadModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(within(screen.getByRole('listbox')).getByText('No override (use channel settings)')).toBeInTheDocument();
    });

    test('shows "Root directory (no subfolder)" option', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...downloadModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(screen.getByText('Root directory (no subfolder)')).toBeInTheDocument();
    });

    test('shows "Use Global Default Subfolder" option', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...downloadModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      expect(screen.getByText('Use Global Default Subfolder')).toBeInTheDocument();
    });

    test('calls onChange with ROOT_SENTINEL when root directory selected', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...downloadModeProps} />);

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('Root directory (no subfolder)'));

      expect(mockOnChange).toHaveBeenCalledWith(ROOT_SENTINEL);
    });

    test('displays ROOT_SENTINEL as "Root directory (no subfolder)"', () => {
      render(<SubfolderAutocomplete {...downloadModeProps} value={ROOT_SENTINEL} />);

      const autocomplete = screen.getByRole('combobox');
      expect(autocomplete).toHaveValue('Root directory (no subfolder)');
    });

    test('displays null as "No override (use channel settings)"', () => {
      render(<SubfolderAutocomplete {...downloadModeProps} value={null} />);

      const autocomplete = screen.getByRole('combobox');
      expect(autocomplete).toHaveValue('No override (use channel settings)');
    });
  });

  describe('Add Subfolder Dialog', () => {
    test('opens dialog when "Add Subfolder" clicked', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('Add Subfolder'));

      expect(screen.getByTestId('add-subfolder-dialog')).toBeInTheDocument();
    });

    test('does not change value when "Add Subfolder" clicked', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('Add Subfolder'));

      expect(mockOnChange).not.toHaveBeenCalled();
    });

    test('closes dialog when close button clicked', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('Add Subfolder'));

      expect(screen.getByTestId('add-subfolder-dialog')).toBeInTheDocument();

      await user.click(screen.getByTestId('dialog-close'));

      expect(screen.queryByTestId('add-subfolder-dialog')).not.toBeInTheDocument();
    });

    test('calls onChange with isNewlyCreated meta and closes dialog when subfolder added', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('Add Subfolder'));
      await user.click(screen.getByTestId('dialog-add'));

      expect(mockOnChange).toHaveBeenCalledWith('NewFolder', { isNewlyCreated: true });
      expect(screen.queryByTestId('add-subfolder-dialog')).not.toBeInTheDocument();
    });

    test('newly added subfolder appears in dropdown', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      // Add a new subfolder via dialog
      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);
      await user.click(screen.getByText('Add Subfolder'));
      await user.click(screen.getByTestId('dialog-add'));

      // Reopen dropdown and check for the new subfolder
      await user.click(autocomplete);

      expect(screen.getByText('__NewFolder')).toBeInTheDocument();
    });

    test('hides the Add Subfolder action when showAddAction is false', () => {
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
          showAddAction={false}
        />
      );

      expect(screen.queryByText('Add Subfolder')).not.toBeInTheDocument();
    });

    test('persists a newly added subfolder via createSubfolder when provided', async () => {
      const onChange = jest.fn();
      const createSubfolder = jest.fn().mockResolvedValue(undefined);
      render(
        <SubfolderAutocomplete
          mode="channel"
          value={null}
          onChange={onChange}
          subfolders={[]}
          createSubfolder={createSubfolder}
        />
      );

      fireEvent.click(screen.getByText('Add Subfolder'));
      fireEvent.change(screen.getByLabelText('Subfolder Name'), { target: { value: 'Sports' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add Subfolder' }));

      await waitFor(() => expect(createSubfolder).toHaveBeenCalledWith('Sports'));
      expect(onChange).toHaveBeenCalledWith('Sports', { isNewlyCreated: true });
    });

    describe('when persisting the new subfolder fails', () => {
      const refusal = 'Videos are still saved directly in the downloads folder.';
      let consoleError: jest.SpyInstance;

      beforeEach(() => {
        consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      });

      afterEach(() => {
        consoleError.mockRestore();
      });

      interface FormState { sub_folder: string | null; other: string }

      // Models Channel Settings: onChange writes the whole form state it closed over.
      function ParentForm({ initial, createSubfolder }: {
        initial: string | null;
        createSubfolder: (name: string) => Promise<void>;
      }) {
        const [state, setState] = React.useState<FormState>({ sub_folder: initial, other: 'original' });
        return (
          <div>
            <SubfolderAutocomplete
              mode="channel"
              value={state.sub_folder}
              onChange={(next) => setState({ ...state, sub_folder: next })}
              subfolders={['__Library1', '__Library2']}
              createSubfolder={createSubfolder}
            />
            <button type="button" onClick={() => setState((prev) => ({ ...prev, other: 'edited' }))}>Edit other</button>
            <output aria-label="form state">{`sub_folder=${String(state.sub_folder)} other=${state.other}`}</output>
          </div>
        );
      }

      const pendingCreate = () => {
        let reject: (err: Error) => void = () => undefined;
        const createSubfolder = jest.fn(() => new Promise<void>((_resolve, rej) => { reject = rej; }));
        return { createSubfolder, rejectCreate: () => reject(new Error(refusal)) };
      };

      const addSports = () => {
        fireEvent.click(screen.getByText('Add Subfolder'));
        fireEvent.change(screen.getByLabelText('Subfolder Name'), { target: { value: 'Sports' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add Subfolder' }));
      };

      const rejectedAdd = async (initial: string | null = null) => {
        const { createSubfolder, rejectCreate } = pendingCreate();
        render(<ParentForm initial={initial} createSubfolder={createSubfolder} />);
        addSports();
        await act(async () => { rejectCreate(); });
        await screen.findByText(refusal);
      };

      test("shows the server's text under the picker", async () => {
        await rejectedAdd();

        expect(screen.getByText(refusal)).toBeInTheDocument();
      });

      test('takes the optimistic option back out of the list', async () => {
        await rejectedAdd();

        fireEvent.click(screen.getByRole('combobox'));

        expect(await screen.findByRole('option', { name: /__Library1/ })).toBeInTheDocument();
        expect(screen.queryByRole('option', { name: /__Sports/ })).not.toBeInTheDocument();
      });

      test('puts the value from before the add back', async () => {
        await rejectedAdd('Library1');

        expect(screen.getByLabelText('form state')).toHaveTextContent('sub_folder=Library1');
      });

      test('selects the main folder again when nothing was chosen before', async () => {
        await rejectedAdd(null);

        expect(screen.getByLabelText('form state')).toHaveTextContent('sub_folder=null');
      });

      test('keeps a field edited while the create was pending', async () => {
        const user = userEvent.setup();
        const { createSubfolder, rejectCreate } = pendingCreate();
        render(<ParentForm initial="Library1" createSubfolder={createSubfolder} />);
        addSports();

        await user.click(screen.getByRole('button', { name: 'Edit other' }));
        await act(async () => { rejectCreate(); });
        await screen.findByText(refusal);

        expect(screen.getByLabelText('form state')).toHaveTextContent('sub_folder=Library1 other=edited');
      });

      test('leaves a folder picked while the create was pending selected', async () => {
        const user = userEvent.setup();
        const { createSubfolder, rejectCreate } = pendingCreate();
        render(<ParentForm initial={null} createSubfolder={createSubfolder} />);
        addSports();

        await user.click(screen.getByRole('combobox'));
        await user.click(await screen.findByRole('option', { name: /__Library2/ }));
        await act(async () => { rejectCreate(); });
        await screen.findByText(refusal);

        expect(screen.getByLabelText('form state')).toHaveTextContent('sub_folder=Library2');
        await user.click(screen.getByRole('combobox'));
        expect(screen.queryByRole('option', { name: /__Sports/ })).not.toBeInTheDocument();
      });

      test('logs the failure without the error object', async () => {
        await rejectedAdd();

        expect(consoleError).toHaveBeenCalledWith('Failed to persist subfolder:', { message: refusal });
      });

      test('clears the message when another subfolder is added', async () => {
        const createSubfolder = jest.fn().mockRejectedValueOnce(new Error(refusal)).mockResolvedValue(undefined);
        render(<ParentForm initial={null} createSubfolder={createSubfolder} />);
        addSports();
        await screen.findByText(refusal);

        fireEvent.click(screen.getByText('Add Subfolder'));
        fireEvent.change(screen.getByLabelText('Subfolder Name'), { target: { value: 'Music' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add Subfolder' }));

        await waitFor(() => expect(screen.queryByText(refusal)).not.toBeInTheDocument());
      });
    });
  });

  describe('State and Props', () => {
    test('disables autocomplete when disabled prop is true', () => {
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
          disabled={true}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      expect(autocomplete).toBeDisabled();
    });

    test('accepts loading prop without crashing', () => {
      // Verify the component accepts and handles the loading prop correctly
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
          loading={true}
        />
      );

      // Component should render successfully with loading prop
      const autocomplete = screen.getByRole('combobox');
      expect(autocomplete).toBeInTheDocument();
    });

    test('displays helper text when provided', () => {
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
          helperText="Choose a subfolder"
        />
      );

      expect(screen.getByText('Choose a subfolder')).toBeInTheDocument();
    });

    test('handles empty subfolders array', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={[]}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      // Should still show special options and Add Subfolder
      expect(within(screen.getByRole('listbox')).getByText('No Subfolder (root)')).toBeInTheDocument();
      expect(screen.getByText('Add Subfolder')).toBeInTheDocument();
    });

    test('handles undefined value', () => {
      render(
        <SubfolderAutocomplete
          mode="channel"
          value={undefined}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      // undefined should be treated as null (no subfolder)
      expect(autocomplete).toHaveValue('No Subfolder (root)');
    });

    test('handles custom subfolder value not in list', () => {
      // Custom values not in the list are still rendered with __ prefix
      // This test just verifies the component doesn't crash
      render(
        <SubfolderAutocomplete
          mode="global"
          value="CustomFolder"
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      // The component creates a synthetic option for values not in the list
      expect(autocomplete).toHaveValue('__CustomFolder');
    });
  });

  describe('Option Selection', () => {
    test('can select a subfolder from the list', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete
          mode="global"
          value={null}
          onChange={mockOnChange}
          subfolders={defaultSubfolders}
        />
      );

      const autocomplete = screen.getByRole('combobox');
      await user.click(autocomplete);

      // Select a subfolder
      await user.click(screen.getByText('__Music'));

      expect(mockOnChange).toHaveBeenCalledWith('Music');
    });
  });

  describe('TV show folders', () => {
    const TV_REASON = 'TV shows folders are set per channel, in Channel Settings.';
    const MAIN_REASON = 'The main folder is not available while TV shows folders exist.';
    const tvProps = {
      onChange: mockOnChange,
      subfolders: ['__Kids', '__TV Shows'],
      tvSubfolders: ['__TV Shows'],
    };

    const openList = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('combobox'));
    };

    test('disables the TV folder with its reason and keeps other folders enabled (download mode)', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...tvProps} mode="download" value={null} />);
      await openList(user);

      expect(screen.getByRole('option', { name: /__TV Shows/ })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByText(TV_REASON)).toBeInTheDocument();
      expect(screen.getByRole('option', { name: '__Kids' })).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('disables the root directory option with the main folder reason (download mode)', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...tvProps} mode="download" value={null} />);
      await openList(user);

      expect(screen.getByRole('option', { name: /Root directory \(no subfolder\)/ }))
        .toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByText(MAIN_REASON)).toBeInTheDocument();
      expect(screen.getByRole('option', { name: /No override/ })).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('choosing an enabled folder still calls onChange', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...tvProps} mode="download" value={null} />);
      await openList(user);

      await user.click(screen.getByText('__Kids'));

      expect(mockOnChange).toHaveBeenCalledWith('Kids');
    });

    test('clicking a disabled TV folder or the disabled root does not call onChange', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...tvProps} mode="download" value={null} />);
      await openList(user);

      await user.click(screen.getByText('__TV Shows'));
      await user.click(screen.getByText('Root directory (no subfolder)'));

      expect(mockOnChange).not.toHaveBeenCalled();
    });

    test('disables only "No Subfolder (root)" in channel mode', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...tvProps} mode="channel" value={GLOBAL_DEFAULT_SENTINEL} />);
      await openList(user);

      expect(screen.getByRole('option', { name: /No Subfolder \(root\)/ })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('option', { name: /Default Subfolder/ })).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('disables "No Subfolder (root)" in global mode', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...tvProps} mode="global" value="Kids" />);
      await openList(user);

      expect(screen.getByRole('option', { name: /No Subfolder \(root\)/ })).toHaveAttribute('aria-disabled', 'true');
    });

    test('leaves every option enabled and shows no reason without tvSubfolders', async () => {
      const user = userEvent.setup();
      render(
        <SubfolderAutocomplete mode="download" value={null} onChange={mockOnChange} subfolders={tvProps.subfolders} />
      );
      await openList(user);

      screen.getAllByRole('option').forEach((option) => {
        expect(option).not.toHaveAttribute('aria-disabled', 'true');
      });
      expect(screen.queryByText(TV_REASON)).not.toBeInTheDocument();
      expect(screen.queryByText(MAIN_REASON)).not.toBeInTheDocument();
    });

    test('closed picker shows only the label of a selected disabled option; the open list shows the reason', async () => {
      const user = userEvent.setup();
      render(<SubfolderAutocomplete {...tvProps} mode="download" value={ROOT_SENTINEL} />);

      const trigger = screen.getAllByRole('button')[0];
      expect(trigger).toHaveTextContent('Root directory (no subfolder)');
      expect(trigger).not.toHaveTextContent(MAIN_REASON);

      await user.click(screen.getByRole('combobox'));

      expect(within(screen.getByRole('option', { name: /Root directory/ })).getByText(MAIN_REASON)).toBeInTheDocument();
      expect(trigger).not.toHaveTextContent(MAIN_REASON);
    });

    describe('with tvFoldersSelectable', () => {
      const TV_CAPTION = 'TV shows folder. This channel is saved as a TV show.';

      test('enables the TV folder with the caption and chooses it', async () => {
        const user = userEvent.setup();
        render(<SubfolderAutocomplete {...tvProps} tvFoldersSelectable mode="channel" value={GLOBAL_DEFAULT_SENTINEL} />);
        await openList(user);

        expect(screen.getByRole('option', { name: /__TV Shows/ })).not.toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByText(TV_CAPTION)).toBeInTheDocument();
        expect(screen.queryByText(TV_REASON)).not.toBeInTheDocument();

        await user.click(screen.getByText('__TV Shows'));

        expect(mockOnChange).toHaveBeenCalledWith('TV Shows');
      });

      test('keeps the main folder disabled with its reason', async () => {
        const user = userEvent.setup();
        render(<SubfolderAutocomplete {...tvProps} tvFoldersSelectable mode="channel" value={GLOBAL_DEFAULT_SENTINEL} />);
        await openList(user);

        expect(screen.getByRole('option', { name: /No Subfolder \(root\)/ })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByText(MAIN_REASON)).toBeInTheDocument();
      });

      test('keeps the caption out of the closed picker', () => {
        render(<SubfolderAutocomplete {...tvProps} tvFoldersSelectable mode="channel" value="TV Shows" />);

        expect(screen.getAllByRole('button')[0]).not.toHaveTextContent(TV_CAPTION);
      });
    });

    test('still displays a selected value whose option is disabled', () => {
      render(<SubfolderAutocomplete {...tvProps} mode="channel" value="TV Shows" />);

      expect(screen.getByRole('combobox')).toHaveValue('__TV Shows');
    });
  });
});
