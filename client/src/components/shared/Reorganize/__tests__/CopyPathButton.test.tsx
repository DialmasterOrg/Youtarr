import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import CopyPathButton, { FolderPathsStep } from '../CopyPathButton';
import { copyText } from '../../../../utils/copyText';

jest.mock('../../../../utils/copyText', () => ({
  COPY_FAILED_MESSAGE: "Couldn't copy to the clipboard",
  copyText: jest.fn(),
}));

const mockCopyText = copyText as jest.MockedFunction<typeof copyText>;

describe('CopyPathButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('copies the path and says so', async () => {
    mockCopyText.mockResolvedValueOnce(true);
    render(<CopyPathButton text="Q:\Youtube_test\__Videos" />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Copy path' }));

    expect(mockCopyText).toHaveBeenCalledWith('Q:\\Youtube_test\\__Videos');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  test('puts one path inside the sentence, with its copy button', () => {
    render(<p><FolderPathsStep lead="Add the folder " tail=", then remove /yt." paths={[{ text: '/yt/__Videos', copyable: true }]} /></p>);

    expect(screen.getByText(/^Add the folder/)).toHaveTextContent('Add the folder /yt/__Videos, then remove /yt.');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy path' })).toBeInTheDocument();
  });

  test('lists several paths after the sentence, each with its copy button, and a description without one', () => {
    render(
      <div>
        <FolderPathsStep lead="Add these folders, then remove /yt:" tail="" paths={[
          { text: '/yt/__Videos', copyable: true },
          { text: '/yt/__Kids', copyable: true },
          { text: '__Old in your downloads folder, as Plex sees it', copyable: false },
        ]} />
      </div>
    );

    const list = screen.getByRole('list', { name: 'Folders to add' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getAllByRole('button', { name: 'Copy path' })).toHaveLength(2);
  });

  test('says when the copy failed', async () => {
    mockCopyText.mockResolvedValueOnce(false);
    render(<CopyPathButton text="/yt/__Videos" />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Copy path' }));

    expect(await screen.findByText("Couldn't copy to the clipboard")).toBeInTheDocument();
  });
});
