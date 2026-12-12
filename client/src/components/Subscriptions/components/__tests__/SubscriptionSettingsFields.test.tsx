import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import SubscriptionSettingsFields, { SubscriptionSettingsValues } from '../SubscriptionSettingsFields';
import { renderWithProviders } from '../../../../test-utils';

let mockTvSubfolders: string[] = [];
jest.mock('../../../../hooks/useSubfolders', () => ({
  useSubfolders: () => ({
    subfolders: ['__Kids', ...mockTvSubfolders],
    tvSubfolders: mockTvSubfolders,
    loading: false,
    error: null,
    refetch: jest.fn(),
    createSubfolder: jest.fn(),
    deleteSubfolder: jest.fn(),
  }),
}));

const values: SubscriptionSettingsValues = {
  video_quality: null,
  audio_format: null,
  sub_folder: '##USE_GLOBAL_DEFAULT##',
};

const renderFields = (overrides: Partial<React.ComponentProps<typeof SubscriptionSettingsFields>> = {}) => {
  const onChange = jest.fn();
  renderWithProviders(
    <SubscriptionSettingsFields
      token="t"
      values={values}
      onChange={onChange}
      globalQuality="1080"
      defaultSubfolder={null}
      subfolderLabel="Subfolder"
      subfolderHelperText="Where videos are saved"
      {...overrides}
    />
  );
  return { onChange };
};

describe('SubscriptionSettingsFields', () => {
  test('shows the global quality in the default option', async () => {
    renderFields();

    fireEvent.mouseDown(screen.getByLabelText('Video Quality'));

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Using Global Setting (1080p)' })).toBeInTheDocument();
    });
  });

  test('reports a quality change', async () => {
    const { onChange } = renderFields();

    fireEvent.mouseDown(screen.getByLabelText('Video Quality'));
    fireEvent.click(await screen.findByRole('option', { name: '720p (HD)' }));

    expect(onChange).toHaveBeenCalledWith({ video_quality: '720' });
  });

  test('reports a download type change', async () => {
    const { onChange } = renderFields();

    fireEvent.mouseDown(screen.getByLabelText('Download Type'));
    fireEvent.click(await screen.findByRole('option', { name: 'MP3 Only' }));

    expect(onChange).toHaveBeenCalledWith({ audio_format: 'mp3_only' });
  });

  test('explains MP3 output when an MP3 download type is chosen', () => {
    renderFields({ values: { ...values, audio_format: 'video_mp3' } });

    expect(screen.getByText(/MP3 files are saved at 192kbps/)).toBeInTheDocument();
  });

  test('disables every field when read-only', () => {
    renderFields({ disabled: true });

    expect(screen.getByLabelText('Video Quality')).toBeDisabled();
  });

  describe('TV folders', () => {
    const TV_CAPTION = 'Saved as a TV show (season folders and episode NFO files).';

    beforeEach(() => {
      mockTvSubfolders = ['__TV Shows'];
    });

    afterEach(() => {
      mockTvSubfolders = [];
    });

    test('with allowTvFolder, a chosen TV folder is captioned and limits the download type to video', async () => {
      renderFields({ allowTvFolder: true, values: { ...values, sub_folder: 'TV Shows' } });

      expect(screen.getByText(TV_CAPTION)).toBeInTheDocument();
      expect(screen.getByText('TV shows are video-only.')).toBeInTheDocument();
      fireEvent.mouseDown(screen.getByLabelText('Download Type'));

      expect(await screen.findByRole('option', { name: 'MP3 Only' })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('option', { name: 'Video + MP3' })).toHaveAttribute('aria-disabled', 'true');
    });

    test('with allowTvFolder, the TV folder can be chosen', async () => {
      const user = userEvent.setup();
      const { onChange } = renderFields({ allowTvFolder: true });

      await user.click(screen.getByRole('combobox'));
      expect(await screen.findByRole('option', { name: /__TV Shows/ })).not.toHaveAttribute('aria-disabled', 'true');
      await user.click(screen.getByText('__TV Shows'));

      expect(onChange).toHaveBeenCalledWith({ sub_folder: 'TV Shows' });
    });

    test('with allowTvFolder, a Videos folder has no caption and keeps the MP3 types', async () => {
      renderFields({ allowTvFolder: true, values: { ...values, sub_folder: 'Kids' } });

      expect(screen.queryByText(TV_CAPTION)).not.toBeInTheDocument();
      fireEvent.mouseDown(screen.getByLabelText('Download Type'));

      expect(await screen.findByRole('option', { name: 'MP3 Only' })).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('without allowTvFolder, the TV folder is listed but disabled with its reason', async () => {
      renderFields();

      fireEvent.click(screen.getByRole('combobox'));

      expect(await screen.findByRole('option', { name: /__TV Shows/ })).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByText('TV shows folders are set per channel, in Channel Settings.')).toBeInTheDocument();
    });
  });
});
