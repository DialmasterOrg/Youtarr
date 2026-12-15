import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import { usePatternInsert } from '../usePatternInsert';
import { EditablePattern, EMPTY_PATTERN } from '../useTitleShowForm';

interface HarnessProps {
  initial: EditablePattern[];
  open?: boolean;
  onSet?: (position: number, pattern: EditablePattern) => void;
}

// Pattern fields as the editor wires them, with its remove and move.
function Harness({ initial, open = true, onSet }: HarnessProps) {
  const [patterns, setPatterns] = useState(initial);
  const setPattern = (position: number, pattern: EditablePattern) => {
    onSet?.(position, pattern);
    setPatterns((current) => current.map((entry, i) => (i === position ? pattern : entry)));
  };
  const insertion = usePatternInsert(open, patterns, setPattern);
  const remove = (index: number) => {
    setPatterns((current) => current.filter((_, i) => i !== index));
    insertion.removed(index);
  };
  const move = (from: number, to: number) => {
    setPatterns((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    insertion.moved(from, to);
  };
  return (
    <div>
      {patterns.map((pattern, index) => (
        <input
          // eslint-disable-next-line react/no-array-index-key
          key={index}
          aria-label={`Pattern ${index + 1}`}
          ref={insertion.inputRef(index)}
          value={pattern.text}
          onFocus={insertion.onFocus(index)}
          onChange={(event) => setPattern(index, { ...pattern, text: event.target.value })}
        />
      ))}
      <button type="button" onClick={() => insertion.insert('{episode}')}>episode</button>
      <button type="button" onClick={() => insertion.insert('{season}')}>season</button>
      <button type="button" onClick={() => insertion.insert('{title}')}>title</button>
      <button type="button" onClick={() => remove(1)}>remove 2</button>
      <button type="button" onClick={() => move(2, 1)}>move 3 up</button>
      <button type="button" onClick={() => move(0, 1)}>move 1 down</button>
      <button type="button" onClick={insertion.reset}>reset</button>
    </div>
  );
}

const simple = (...texts: string[]): EditablePattern[] => texts.map((text) => ({ ...EMPTY_PATTERN, text }));
const field = (n: number) => screen.getByLabelText(`Pattern ${n}`);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('usePatternInsert', () => {
  test('inserts into the first pattern when no pattern had focus, and puts the cursor after it', async () => {
    const user = userEvent.setup();
    render(<Harness initial={simple('', '')} />);
    await user.click(screen.getByRole('button', { name: 'episode' }));
    expect(field(1)).toHaveValue('{episode}');
    expect(field(1)).toHaveFocus();
    await user.keyboard(' - ');
    expect(field(1)).toHaveValue('{episode} - ');
  });

  test('inserts at the cursor of the pattern that had focus last', async () => {
    const user = userEvent.setup();
    render(<Harness initial={simple('First', '')} />);
    await user.click(field(2));
    await user.keyboard('Ep  - x');
    await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    await user.click(screen.getByRole('button', { name: 'episode' }));
    expect(field(2)).toHaveValue('Ep {episode} - x');
    expect(field(1)).toHaveValue('First');
    expect(field(2)).toHaveFocus();
    await user.keyboard('!');
    expect(field(2)).toHaveValue('Ep {episode}! - x');
  });

  test('replaces the selected text', async () => {
    const user = userEvent.setup();
    render(<Harness initial={simple('', '')} />);
    fireEvent.change(field(1), { target: { value: 'Episode N' } });
    await user.tripleClick(field(1));
    await user.click(screen.getByRole('button', { name: 'episode' }));
    expect(field(1)).toHaveValue('{episode}');
  });

  test('follows the focused pattern when a pattern above it is removed', () => {
    render(<Harness initial={simple('A', 'B', 'C')} />);
    fireEvent.focus(field(3));
    click('remove 2');
    click('episode');
    expect([field(1), field(2)].map((input) => (input as HTMLInputElement).value)).toEqual(['A', 'C{episode}']);
  });

  test('goes back to the first pattern when the focused pattern is removed', () => {
    render(<Harness initial={simple('A', 'B', 'C')} />);
    fireEvent.focus(field(2));
    click('remove 2');
    click('episode');
    expect([field(1), field(2)].map((input) => (input as HTMLInputElement).value)).toEqual(['A{episode}', 'C']);
  });

  test('follows the focused pattern when it moves', () => {
    render(<Harness initial={simple('A', 'B', 'C')} />);
    fireEvent.focus(field(3));
    click('move 3 up');
    click('episode');
    expect([field(1), field(2), field(3)].map((input) => (input as HTMLInputElement).value)).toEqual(['A', 'C{episode}', 'B']);
  });

  test('follows the focused pattern when another moves over it', () => {
    render(<Harness initial={simple('A', 'B', 'C')} />);
    fireEvent.focus(field(2));
    click('move 1 down');
    click('episode');
    expect([field(1), field(2), field(3)].map((input) => (input as HTMLInputElement).value)).toEqual(['B{episode}', 'A', 'C']);
  });

  test('follows the focused pattern when another moves up over it', () => {
    render(<Harness initial={simple('A', 'B', 'C')} />);
    fireEvent.focus(field(2));
    click('move 3 up');
    click('episode');
    expect([field(1), field(2), field(3)].map((input) => (input as HTMLInputElement).value)).toEqual(['A', 'C', 'B{episode}']);
  });

  test('inserts nothing, and does not fail, when every pattern was removed', () => {
    render(<Harness initial={[]} />);
    click('episode');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  test('starts from the first pattern again when the editor opens again', () => {
    const view = render(<Harness initial={simple('A', 'B')} />);
    fireEvent.focus(field(2));
    view.rerender(<Harness initial={simple('A', 'B')} open={false} />);
    view.rerender(<Harness initial={simple('A', 'B')} open />);
    click('episode');
    expect([field(1), field(2)].map((input) => (input as HTMLInputElement).value)).toEqual(['A{episode}', 'B']);
  });

  test('starts from the first pattern again on reset', () => {
    render(<Harness initial={simple('A', 'B')} />);
    fireEvent.focus(field(2));
    click('reset');
    click('episode');
    expect([field(1), field(2)].map((input) => (input as HTMLInputElement).value)).toEqual(['A{episode}', 'B']);
  });

  test('inserts named groups into a regular expression, as the simple syntax compiles them', () => {
    const regex: EditablePattern = { ...EMPTY_PATTERN, kind: 'regex', text: '' };
    render(<Harness initial={[regex]} />);
    click('season');
    click('episode');
    click('title');
    expect(field(1)).toHaveValue('(?P<season>[0-9]+)(?P<episode>[0-9]+)(?P<title>.+)');
  });

  test('inserts a lazy title group before more text of a regular expression', async () => {
    const user = userEvent.setup();
    const regex: EditablePattern = { ...EMPTY_PATTERN, kind: 'regex', text: 'x' };
    render(<Harness initial={[regex]} />);
    await user.click(field(1));
    await user.keyboard('{Home}');
    await user.click(screen.getByRole('button', { name: 'title' }));
    expect(field(1)).toHaveValue('(?P<title>.+?)x');
  });

  test('inserts the greedy title group when only spaces follow the cursor of a regular expression', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[{ ...EMPTY_PATTERN, kind: 'regex', text: 'x  ' }]} />);
    await user.click(field(1));
    await user.keyboard('{End}{ArrowLeft}{ArrowLeft}');
    await user.click(screen.getByRole('button', { name: 'title' }));
    expect(field(1)).toHaveValue('x(?P<title>.+)  ');
  });

  test('an insert into simple text forgets the saved regex to go back to, as typing does', () => {
    const onSet = jest.fn();
    render(<Harness initial={[{ ...EMPTY_PATTERN, text: 'Ep ', regexText: '(?i)Ep' }]} onSet={onSet} />);
    click('episode');
    expect(onSet).toHaveBeenLastCalledWith(0, expect.objectContaining({ text: 'Ep {episode}', regexText: undefined }));
  });

  test('an insert into a regular expression keeps the simple text to go back to', () => {
    const onSet = jest.fn();
    render(<Harness initial={[{ ...EMPTY_PATTERN, kind: 'regex', text: '(?i)Ep ', simpleText: 'Ep {episode}' }]} onSet={onSet} />);
    click('episode');
    expect(onSet).toHaveBeenLastCalledWith(0, expect.objectContaining({ simpleText: 'Ep {episode}' }));
  });
});
