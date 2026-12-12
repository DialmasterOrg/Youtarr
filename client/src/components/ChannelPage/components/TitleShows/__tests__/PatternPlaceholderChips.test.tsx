import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import PatternPlaceholderChips from '../PatternPlaceholderChips';

describe('PatternPlaceholderChips', () => {
  test('offers the three placeholders to insert', () => {
    render(<PatternPlaceholderChips onInsert={jest.fn()} />);
    expect(screen.getByText('Insert:')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['{episode}', '{season}', '{title}']);
  });

  test('inserts the picked placeholder', () => {
    const onInsert = jest.fn();
    render(<PatternPlaceholderChips onInsert={onInsert} />);
    fireEvent.click(screen.getByRole('button', { name: '{title}' }));
    expect(onInsert).toHaveBeenCalledWith('{title}');
  });

  test('says what a placeholder stands for', async () => {
    const user = userEvent.setup();
    render(<PatternPlaceholderChips onInsert={jest.fn()} />);
    await user.hover(screen.getByRole('button', { name: '{episode}' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('The episode number in the title.');
  });
});
