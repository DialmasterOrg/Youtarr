import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import SeriesSuggestionChips from '../SeriesSuggestionChips';
import { SeriesSuggestion } from '../seriesSuggestions';

const series = (name: string, count: number): SeriesSuggestion => ({
  name, count, example: `${name} Episode 1`, pattern: `^${name} Episode {episode}`, seasonSource: 'fixed',
});

describe('SeriesSuggestionChips', () => {
  test('offers each series as a button with its count', () => {
    render(<SeriesSuggestionChips suggestions={[series('Final Life', 7), series('Hermitcraft', 3)]} onPick={jest.fn()} />);
    expect(screen.getByText('Found in this channel\'s titles')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use Final Life, 7 videos' })).toHaveTextContent('Final Life (7)');
    expect(screen.getByRole('button', { name: 'Use Hermitcraft, 3 videos' })).toHaveTextContent('Hermitcraft (3)');
  });

  test('hands the picked series on', () => {
    const onPick = jest.fn();
    const picked = series('Final Life', 7);
    render(<SeriesSuggestionChips suggestions={[picked]} onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use Final Life, 7 videos' }));
    expect(onPick).toHaveBeenCalledWith(picked);
  });

  test('explains the suggestions behind an info icon', () => {
    render(<SeriesSuggestionChips suggestions={[series('Final Life', 7)]} onPick={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'About Found in this channel\'s titles' })).toBeInTheDocument();
  });

  test('shows the first 8 of more, and all of them on request', () => {
    const many = Array.from({ length: 10 }, (_, index) => series(`Series ${index + 1}`, 20 - index));
    render(<SeriesSuggestionChips suggestions={many} onPick={jest.fn()} />);
    expect(screen.getAllByRole('button', { name: /^Use / })).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 10' }));
    expect(screen.getAllByRole('button', { name: /^Use / })).toHaveLength(10);
    expect(screen.queryByRole('button', { name: 'Show all 10' })).not.toBeInTheDocument();
  });

  test('marks counts as lower bounds when the titles were cut', () => {
    render(<SeriesSuggestionChips suggestions={[series('Final Life', 7)]} cut onPick={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Use Final Life, at least 7 videos' })).toHaveTextContent('Final Life (7+)');
  });

  test('shows a series\' example title on hover', async () => {
    const user = userEvent.setup();
    render(<SeriesSuggestionChips suggestions={[series('Final Life', 7)]} onPick={jest.fn()} />);
    await user.hover(screen.getByRole('button', { name: 'Use Final Life, 7 videos' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Final Life Episode 1');
  });

  test('tells chips with the same name apart by their example title', () => {
    const merged = { ...series('Hermitcraft', 40), example: 'Hermitcraft 10: Episode 1' };
    const plain = { ...series('Hermitcraft', 3), example: 'Hermitcraft: Episode 2' };
    render(<SeriesSuggestionChips suggestions={[merged, plain, series('Final Life', 2)]} onPick={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Use Hermitcraft, 40 videos, like "Hermitcraft 10: Episode 1"' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use Hermitcraft, 3 videos, like "Hermitcraft: Episode 2"' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use Final Life, 2 videos' })).toBeInTheDocument();
  });

  test('reads names that differ only in the apostrophe as the same name', () => {
    const straight = { ...series('Grian\'s World', 4), example: 'Grian\'s World Episode 1' };
    const curly = { ...series('Grian\u2019s World', 2), example: 'Grian\u2019s World Episode 1' };
    render(<SeriesSuggestionChips suggestions={[straight, curly]} cut onPick={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Use Grian\'s World, at least 4 videos, like "Grian\'s World Episode 1"' })).toBeInTheDocument();
  });

  test('offers no Show all for 8 or fewer', () => {
    const eight = Array.from({ length: 8 }, (_, index) => series(`Series ${index + 1}`, 20 - index));
    render(<SeriesSuggestionChips suggestions={eight} onPick={jest.fn()} />);
    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeInTheDocument();
  });
});
