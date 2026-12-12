import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import PatternRow from '../PatternRow';
import { TitlePatternDraft } from '../../../../../types/titleShows';
import { MAX_SEASON } from '../../../../../utils/seasonNumbers';

const PATTERN: TitlePatternDraft = {
  text: 'BEYBLADE EN Episode {episode}: {title}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title',
};

function renderRow(props: Partial<React.ComponentProps<typeof PatternRow>> = {}) {
  const onChange = jest.fn();
  const onRemove = jest.fn();
  const onMove = jest.fn();
  render(
    <PatternRow
      index={0}
      count={2}
      pattern={PATTERN}
      compiledRegex={'(?i)BEYBLADE\\s+EN'}
      missingNameOrPattern={false}
      onChange={onChange}
      onRemove={onRemove}
      onMove={onMove}
      {...props}
    />
  );
  return { onChange, onRemove, onMove };
}

describe('PatternRow', () => {
  test('edits the pattern text', () => {
    const { onChange } = renderRow();
    fireEvent.change(screen.getByLabelText('Pattern 1'), { target: { value: 'Ep {episode}' } });
    expect(onChange).toHaveBeenCalledWith({ ...PATTERN, text: 'Ep {episode}' });
  });

  test.each([
    ['simple', PATTERN],
    ['regex', { ...PATTERN, kind: 'regex' as const, text: '(?i)BEYBLADE\\s+EN' }],
  ])('styles the %s pattern input like the row\'s other text fields', (_mode, pattern) => {
    renderRow({ pattern });
    const fieldClasses = screen.getByLabelText('Season number').className.split(' ');
    expect(screen.getByLabelText('Pattern 1')).toHaveClass(...fieldClasses);
  });

  test('shows an example pattern while it is empty', () => {
    renderRow({ pattern: { ...PATTERN, text: '' } });
    expect(screen.getByLabelText('Pattern 1')).toHaveAttribute('placeholder', '^Show Name: Episode {episode} - {title}');
  });

  test('shows no simple-syntax example in an empty regular expression', () => {
    renderRow({ pattern: { ...PATTERN, kind: 'regex', text: '' } });
    expect(screen.getByLabelText('Pattern 1')).not.toHaveAttribute('placeholder', '^Show Name: Episode {episode} - {title}');
  });

  test('keeps the labels of its text fields on the border while they are empty', () => {
    renderRow({ pattern: { ...PATTERN, text: '' } });
    expect(screen.getByLabelText('Pattern 1')).not.toHaveClass('placeholder-transparent');
    expect(screen.getByLabelText('Season number')).not.toHaveClass('placeholder-transparent');
  });

  test('explains Season and Episode behind info icons', () => {
    renderRow();
    expect(screen.getByRole('button', { name: 'About Season' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'About Episode' })).toBeInTheDocument();
  });

  test('shows its own problem under the pattern', () => {
    renderRow({ pattern: { ...PATTERN, text: '' }, problem: 'Write a pattern.' });
    expect(screen.getByText('Write a pattern.')).toBeInTheDocument();
    expect(screen.getByLabelText('Pattern 1')).toHaveAttribute('aria-invalid', 'true');
  });

  test('shows what the preview read with the pattern', () => {
    renderRow({ reading: <span>Matches 2 titles.</span> });
    expect(screen.getByText('Matches 2 titles.')).toBeInTheDocument();
  });

  test('says when its text field takes focus', () => {
    const onFocus = jest.fn();
    renderRow({ onFocus });
    fireEvent.focus(screen.getByLabelText('Pattern 1'));
    expect(onFocus).toHaveBeenCalled();
  });

  test('explains the regex syntax only in regex mode', () => {
    renderRow({ pattern: { ...PATTERN, kind: 'regex', text: '(?i)BEYBLADE\\s+EN' } });
    expect(screen.getByText('Python regular expression with named groups season, episode and title')).toBeInTheDocument();
  });

  test('switches to regex mode with the compiled pattern', () => {
    const { onChange } = renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Edit as regular expression' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ kind: 'regex', text: '(?i)BEYBLADE\\s+EN' }));
  });

  test('keeps the simple text for the way back', () => {
    const { onChange } = renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Edit as regular expression' }));
    expect(onChange.mock.calls[0][0].simpleText).toBe(PATTERN.text);
  });

  test('switches back to the simple text it started from', () => {
    const { onChange } = renderRow({ pattern: { ...PATTERN, kind: 'regex', text: '(?i)BEYBLADE\\s+EN', simpleText: PATTERN.text } });
    fireEvent.click(screen.getByRole('button', { name: 'Use the simple syntax' }));
    expect(onChange).toHaveBeenCalledWith({ ...PATTERN, simpleText: undefined });
  });

  test('offers regex mode only once the preview has compiled the current text', () => {
    renderRow({ compiledRegex: null });
    expect(screen.getByRole('button', { name: 'Edit as regular expression' })).toBeDisabled();
  });

  describe('why regex mode is not offered yet', () => {
    const REASON = 'Name the show and write a pattern first.';

    test('says so while the show needs a name or a pattern, and describes the button with it', () => {
      renderRow({ compiledRegex: null, missingNameOrPattern: true });
      const button = screen.getByRole('button', { name: 'Edit as regular expression' });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(REASON);
    });

    test('says nothing while the preview of a complete show is pending', () => {
      renderRow({ compiledRegex: null, missingNameOrPattern: false });
      const button = screen.getByRole('button', { name: 'Edit as regular expression' });
      expect(button).toBeDisabled();
      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
      expect(button).not.toHaveAccessibleDescription();
    });

    test('says nothing once the pattern is compiled', () => {
      renderRow({ missingNameOrPattern: false });
      expect(screen.getByRole('button', { name: 'Edit as regular expression' })).toBeEnabled();
      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    });

    test('says nothing where the button is available anyway (a regex, or a saved one to go back to)', () => {
      renderRow({ compiledRegex: null, missingNameOrPattern: true, pattern: { ...PATTERN, text: 'x', regexText: 'x' } });
      expect(screen.getByRole('button', { name: 'Edit as regular expression' })).toBeEnabled();
      expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    });
  });

  test('keeps a saved regex for the way back when it switches to the simple syntax', () => {
    const { onChange } = renderRow({ pattern: { ...PATTERN, kind: 'regex', text: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use the simple syntax' }));
    expect(onChange).toHaveBeenCalledWith({ ...PATTERN, kind: 'simple', text: 'x', simpleText: undefined, regexText: 'x' });
  });

  test('restores the saved regex without a compiled preview', () => {
    const { onChange } = renderRow({ pattern: { ...PATTERN, text: 'x', regexText: 'x' }, compiledRegex: null });
    const button = screen.getByRole('button', { name: 'Edit as regular expression' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onChange).toHaveBeenCalledWith({ ...PATTERN, kind: 'regex', text: 'x', regexText: undefined });
  });

  test('forgets the saved regex once the simple text is edited', () => {
    const { onChange } = renderRow({ pattern: { ...PATTERN, text: 'x', regexText: 'x' } });
    fireEvent.change(screen.getByLabelText('Pattern 1'), { target: { value: 'Ep {episode}' } });
    expect(onChange).toHaveBeenCalledWith({ ...PATTERN, text: 'Ep {episode}', regexText: undefined });
  });

  test('sets a fixed season number', () => {
    const { onChange } = renderRow();
    fireEvent.change(screen.getByLabelText('Season number'), { target: { value: '2' } });
    expect(onChange).toHaveBeenCalledWith({ ...PATTERN, seasonFixed: 2 });
  });

  test('limits a fixed season to the season numbers a show can have', () => {
    renderRow();
    expect(screen.getByLabelText('Season number')).toHaveAttribute('max', String(MAX_SEASON));
  });

  test('hides the season number for a season taken from the title', () => {
    renderRow({ pattern: { ...PATTERN, seasonSource: 'title' } });
    expect(screen.queryByLabelText('Season number')).not.toBeInTheDocument();
  });

  test('removes the pattern', () => {
    const { onRemove } = renderRow();
    fireEvent.click(screen.getByRole('button', { name: 'Remove pattern 1' }));
    expect(onRemove).toHaveBeenCalled();
  });

  test('offers no Remove and no arrows while it is the only pattern', () => {
    renderRow({ count: 1 });
    expect(screen.queryByRole('button', { name: 'Remove pattern 1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Move pattern 1/ })).not.toBeInTheDocument();
  });

  test('offers Remove and both arrows beside another pattern', () => {
    renderRow({ count: 2 });
    expect(screen.getByRole('button', { name: 'Remove pattern 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move pattern 1 up' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move pattern 1 down' })).toBeInTheDocument();
  });

  test('moves the pattern down but not up from the top', () => {
    const { onMove } = renderRow();
    expect(screen.getByRole('button', { name: 'Move pattern 1 up' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move pattern 1 down' }));
    expect(onMove).toHaveBeenCalledWith(1);
  });

  test('moves the last pattern up but not down', () => {
    const { onMove } = renderRow({ index: 1 });
    expect(screen.getByRole('button', { name: 'Move pattern 2 down' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move pattern 2 up' }));
    expect(onMove).toHaveBeenCalledWith(0);
  });
});
