/**
 * Coverage sweep for converted UI components.
 * Tests edge-cases not exercised by application-level tests.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// ─── dialog.tsx ──────────────────────────────────────────────────────────────
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentBody,
  DialogContentText,
  DialogActions,
} from '../dialog';

describe('Dialog', () => {
  it('renders children when open', () => {
    render(
      <Dialog open onClose={jest.fn()}>
        <DialogTitle>Test Title</DialogTitle>
        <DialogContent>
          <p>Body text</p>
        </DialogContent>
      </Dialog>
    );
    expect(screen.getByText('Test Title')).toBeInTheDocument();
    expect(screen.getByText('Body text')).toBeInTheDocument();
  });

  it('does not render when open=false', () => {
    render(
      <Dialog open={false} onClose={jest.fn()}>
        <p>Hidden</p>
      </Dialog>
    );
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();
  });

  it('calls onClose with escapeKeyDown when Escape pressed', async () => {
    const onClose = jest.fn();
    render(
      <Dialog open onClose={onClose}>
        <DialogTitle>Title</DialogTitle>
      </Dialog>
    );
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    expect(onClose).toHaveBeenCalledWith({}, 'escapeKeyDown');
  });

  it('does NOT call onClose on Escape when disableEscapeKeyDown', () => {
    const onClose = jest.fn();
    render(
      <Dialog open onClose={onClose} disableEscapeKeyDown>
        <DialogTitle>Title</DialogTitle>
      </Dialog>
    );
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders fullScreen dialog with correct class', () => {
    render(
      <Dialog open onClose={jest.fn()} fullScreen>
        <DialogTitle>FullScreen</DialogTitle>
      </Dialog>
    );
    expect(screen.getByText('FullScreen')).toBeInTheDocument();
  });

  it('uses fade-only dialog entrance styling', () => {
    render(
      <Dialog open onClose={jest.fn()}>
        <DialogTitle>Animated Title</DialogTitle>
        <DialogContent>
          <p>Animated body</p>
        </DialogContent>
      </Dialog>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('data-[state=open]:animate-fade-in');
    expect(dialog.className).not.toContain('data-[state=open]:animate-slide-up');
  });

  it('calls onClose via backdrop click', async () => {
    const onClose = jest.fn();
    render(
      <Dialog
        open
        onClose={onClose}
        BackdropProps={{ 'data-testid': 'backdrop' }}
      >
        <DialogTitle>Title</DialogTitle>
      </Dialog>
    );
    const backdrop = screen.getByTestId('backdrop');
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledWith({}, 'backdropClick');
  });
});

describe('DialogTitle', () => {
  it('renders without close button when no onClose', () => {
    render(<DialogTitle>My Title</DialogTitle>);
    expect(screen.getByText('My Title')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument();
  });

  it('renders close button and calls onClose when clicked', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<DialogTitle onClose={onClose}>My Title</DialogTitle>);
    const closeBtn = screen.getByRole('button', { name: /close/i });
    await user.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('DialogContentBody', () => {
  it('renders children with correct classes', () => {
    render(<DialogContentBody data-testid="content">Content here</DialogContentBody>);
    expect(screen.getByTestId('content')).toHaveTextContent('Content here');
  });
});

describe('DialogContentText', () => {
  it('renders as paragraph with text', () => {
    render(<DialogContentText>Helper text</DialogContentText>);
    const el = screen.getByText('Helper text');
    expect(el.tagName).toBe('P');
  });
});

describe('DialogActions', () => {
  it('renders action buttons', () => {
    render(
      <DialogActions>
        <button>Cancel</button>
        <button>OK</button>
      </DialogActions>
    );
    expect(screen.getByText('Cancel')).toBeInTheDocument();
    expect(screen.getByText('OK')).toBeInTheDocument();
  });
});

// ─── label.tsx ───────────────────────────────────────────────────────────────
import { Label } from '../label';
import { TextField } from '../text-field';

describe('Label', () => {
  it('renders basic label', () => {
    render(<Label>Name</Label>);
    expect(screen.getByText('Name')).toBeInTheDocument();
  });

  it('renders required indicator when required=true', () => {
    render(<Label required>Email</Label>);
    expect(screen.getByText('Email')).toBeInTheDocument();
    expect(screen.getByText('*')).toBeInTheDocument();
  });

  it('applies disabled styling when disabled', () => {
    render(<Label disabled data-testid="lbl">Password</Label>);
    const el = screen.getByTestId('lbl');
    expect(el).toHaveClass('opacity-50');
  });
});

describe('TextField', () => {
  it('applies the shared centered floating-label classes', () => {
    render(<TextField label="Username" defaultValue="" />);
    const label = screen.getByText('Username');

    expect(label).toHaveClass('inline-flex');
    expect(label).toHaveStyle({ lineHeight: '1' });
  });

  it('allows callers to override the floating-label background color', () => {
    render(
      <TextField
        label="Password"
        InputLabelProps={{ style: { backgroundColor: 'rgb(18, 18, 20)' } }}
      />
    );

    expect(screen.getByText('Password')).toHaveStyle({ backgroundColor: 'rgb(18, 18, 20)' });
  });

  it('moves the label into an empty field and hides its placeholder by default', () => {
    render(<TextField label="Folder" placeholder="Same as the name" value="" onChange={jest.fn()} />);

    expect(screen.getByText('Folder')).toHaveClass('peer-placeholder-shown:top-1/2');
    expect(screen.getByLabelText('Folder')).toHaveClass('placeholder-transparent');
  });

  it('keeps the label on the border and shows the placeholder of an empty field with shrinkLabel', () => {
    render(<TextField label="Folder" placeholder="Same as the name" value="" onChange={jest.fn()} shrinkLabel />);

    expect(screen.getByText('Folder')).not.toHaveClass('peer-placeholder-shown:top-1/2');
    expect(screen.getByLabelText('Folder')).not.toHaveClass('placeholder-transparent');
  });

  it('keeps the label of an empty multiline field on the border with shrinkLabel', () => {
    render(<TextField label="Terms" placeholder="Trailer" multiline rows={3} value="" onChange={jest.fn()} shrinkLabel />);

    expect(screen.getByText('Terms')).not.toHaveClass('peer-placeholder-shown:top-1/2');
    expect(screen.getByLabelText('Terms')).not.toHaveClass('placeholder-transparent');
  });
});

// ─── card.tsx ────────────────────────────────────────────────────────────────
import { Card, CardActionArea, CardContent, CardHeader } from '../card';

describe('Card', () => {
  it('renders children', () => {
    render(<Card><span>Card body</span></Card>);
    expect(screen.getByText('Card body')).toBeInTheDocument();
  });

  it('applies outlined variant styling', () => {
    render(<Card variant="outlined" data-testid="card">Content</Card>);
    expect(screen.getByTestId('card')).toHaveClass('shadow-none');
  });

  it('applies disabled styling', () => {
    render(<Card disabled data-testid="card">Content</Card>);
    expect(screen.getByTestId('card')).toHaveClass('opacity-50');
  });
});

describe('CardActionArea', () => {
  it('calls onClick via click', async () => {
    const user = userEvent.setup();
    const onClick = jest.fn();
    render(<CardActionArea onClick={onClick}>Action</CardActionArea>);
    await user.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('triggers onClick with Enter key', () => {
    const onClick = jest.fn();
    render(<CardActionArea onClick={onClick}>Action</CardActionArea>);
    fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('triggers onClick with Space key', () => {
    const onClick = jest.fn();
    render(<CardActionArea onClick={onClick}>Action</CardActionArea>);
    fireEvent.keyDown(screen.getByRole('button'), { key: ' ' });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('CardContent', () => {
  it('renders content', () => {
    render(<CardContent>Content</CardContent>);
    expect(screen.getByText('Content')).toBeInTheDocument();
  });
});

describe('CardHeader', () => {
  it('renders title and subheader', () => {
    render(<CardHeader title="Title" subheader="Sub" />);
    expect(screen.getByText('Title')).toBeInTheDocument();
    expect(screen.getByText('Sub')).toBeInTheDocument();
  });

  it('renders avatar and action', () => {
    render(
      <CardHeader
        title="Title"
        avatar={<span data-testid="avatar">A</span>}
        action={<button>X</button>}
      />
    );
    expect(screen.getByTestId('avatar')).toBeInTheDocument();
    expect(screen.getByRole('button')).toBeInTheDocument();
  });
});

// ─── accordion.tsx ───────────────────────────────────────────────────────────
import { AccordionRoot, AccordionItem, AccordionTrigger, AccordionContent } from '../accordion';
import { Tabs, Tab } from '../tabs';

describe('Accordion', () => {
  it('renders collapsed by default', () => {
    render(
      <AccordionRoot type="single" collapsible>
        <AccordionItem value="item1">
          <AccordionTrigger>Section 1</AccordionTrigger>
          <AccordionContent>Content 1</AccordionContent>
        </AccordionItem>
      </AccordionRoot>
    );
    expect(screen.getByText('Section 1')).toBeInTheDocument();
    // Content is in DOM (forceMount) but accordion is closed
    expect(screen.getByText('Content 1')).toBeInTheDocument();
  });

  it('hides collapsed content from keyboard and assistive tech until expanded', async () => {
    const user = userEvent.setup();
    render(
      <AccordionRoot type="single" collapsible>
        <AccordionItem value="item1">
          <AccordionTrigger>Section 1</AccordionTrigger>
          <AccordionContent data-testid="content">Content 1</AccordionContent>
        </AccordionItem>
      </AccordionRoot>
    );
    expect(screen.getByTestId('content')).toHaveClass('data-[state=closed]:invisible');
    expect(screen.getByTestId('content')).toHaveAttribute('data-state', 'closed');
    await user.click(screen.getByText('Section 1'));
    expect(screen.getByTestId('content')).toHaveAttribute('data-state', 'open');
  });

  it('expands on trigger click', async () => {
    const user = userEvent.setup();
    render(
      <AccordionRoot type="single" collapsible>
        <AccordionItem value="item1">
          <AccordionTrigger>Section 1</AccordionTrigger>
          <AccordionContent>Expanded Content</AccordionContent>
        </AccordionItem>
      </AccordionRoot>
    );
    await user.click(screen.getByText('Section 1'));
    expect(screen.getByText('Expanded Content')).toBeInTheDocument();
  });

  it('allows multiple open items with type=multiple', async () => {
    const user = userEvent.setup();
    render(
      <AccordionRoot type="multiple">
        <AccordionItem value="item1">
          <AccordionTrigger>Section 1</AccordionTrigger>
          <AccordionContent>Content 1</AccordionContent>
        </AccordionItem>
        <AccordionItem value="item2">
          <AccordionTrigger>Section 2</AccordionTrigger>
          <AccordionContent>Content 2</AccordionContent>
        </AccordionItem>
      </AccordionRoot>
    );
    await user.click(screen.getByText('Section 1'));
    await user.click(screen.getByText('Section 2'));
    expect(screen.getByText('Content 1')).toBeInTheDocument();
    expect(screen.getByText('Content 2')).toBeInTheDocument();
  });
});

describe('Tabs', () => {
  it('forwards aria-label to the tablist', () => {
    render(
      <Tabs value="videos" aria-label="channel video tabs">
        <Tab value="videos" label="Videos" />
        <Tab value="shorts" label="Shorts" />
      </Tabs>
    );

    expect(screen.getByRole('tablist', { name: 'channel video tabs' })).toBeInTheDocument();
  });

  it('uses fullWidth layout classes when requested', () => {
    render(
      <Tabs value="videos" variant="fullWidth" aria-label="video filters">
        <Tab value="videos" label="Videos" />
        <Tab value="shorts" label="Shorts" />
      </Tabs>
    );

    const tablist = screen.getByRole('tablist', { name: 'video filters' });
    expect(tablist).toHaveClass('grid');
    expect(screen.getByRole('tab', { name: 'Videos' })).toHaveClass('w-full');
  });

  it('uses scrollable layout classes when requested', () => {
    render(
      <Tabs value="videos" variant="scrollable" aria-label="settings sections">
        <Tab value="videos" label="Videos" />
        <Tab value="shorts" label="Shorts" />
        <Tab value="streams" label="Streams" />
      </Tabs>
    );

    const tablist = screen.getByRole('tablist', { name: 'settings sections' });
    expect(tablist).toHaveClass('overflow-x-auto');
    expect(screen.getByRole('tab', { name: 'Videos' })).toHaveClass('shrink-0');
  });

  it('auto-assigns numeric values and passes the interaction event to onChange', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();

    render(
      <Tabs value={0} onChange={onChange} aria-label="download tabs">
        <Tab label="Manual Download" />
        <Tab label="Channel Download" />
      </Tabs>
    );

    await user.click(screen.getByRole('tab', { name: 'Channel Download' }));

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'change' }),
      1
    );
  });
});

// ─── transitions.tsx ─────────────────────────────────────────────────────────
import { Grow, Slide, Fade, Collapse } from '../transitions';

describe('Grow', () => {
  it('renders children when in=true', () => {
    render(<Grow in><div>Visible</div></Grow>);
    expect(screen.getByText('Visible')).toBeInTheDocument();
  });

  it('renders when in=false and mountOnEnter=false (default)', () => {
    render(<Grow in={false}><div>Hidden</div></Grow>);
    expect(screen.getByText('Hidden')).toBeInTheDocument();
  });

  it('does not render when in=false and mountOnEnter=true', () => {
    render(<Grow in={false} mountOnEnter><div>NotMounted</div></Grow>);
    expect(screen.queryByText('NotMounted')).not.toBeInTheDocument();
  });

  it('unmounts after exit when unmountOnExit=true', async () => {
    jest.useFakeTimers();
    const { rerender } = render(
      <Grow in timeout={0} unmountOnExit><div>Content</div></Grow>
    );
    rerender(<Grow in={false} timeout={0} unmountOnExit><div>Content</div></Grow>);
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('Content')).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  it('accepts object timeout without enter key', () => {
    // Tests the `timeout.enter ?? 300` fallback
    render(<Grow in timeout={{ exit: 100 }}><div>NoEnter</div></Grow>);
    expect(screen.getByText('NoEnter')).toBeInTheDocument();
  });

  it('transitions visible=true when inProp changes from false to true', async () => {
    const { rerender } = render(<Grow in={false}><div>Toggle</div></Grow>);
    rerender(<Grow in><div>Toggle</div></Grow>);
    expect(screen.getByText('Toggle')).toBeInTheDocument();
  });
});

describe('Slide', () => {
  it('renders when in=true with default direction', () => {
    render(<Slide in><div>SlideIn</div></Slide>);
    expect(screen.getByText('SlideIn')).toBeInTheDocument();
  });

  it('renders all slide directions', () => {
    const directions = ['up', 'down', 'left', 'right'] as const;
    directions.forEach(dir => {
      const { unmount } = render(
        <Slide in direction={dir}><div>Slide {dir}</div></Slide>
      );
      expect(screen.getByText(`Slide ${dir}`)).toBeInTheDocument();
      unmount();
    });
  });

  it('unmounts on exit when unmountOnExit=true', async () => {
    jest.useFakeTimers();
    const { rerender } = render(
      <Slide in timeout={0} unmountOnExit><div>SlideContent</div></Slide>
    );
    rerender(<Slide in={false} timeout={0} unmountOnExit><div>SlideContent</div></Slide>);
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('SlideContent')).not.toBeInTheDocument();
    jest.useRealTimers();
  });
});

describe('Fade', () => {
  it('renders when in=true', () => {
    render(<Fade in><div>Fading</div></Fade>);
    expect(screen.getByText('Fading')).toBeInTheDocument();
  });

  it('does not render when in=false and unmountOnExit after timeout', async () => {
    jest.useFakeTimers();
    const { rerender } = render(
      <Fade in timeout={0} unmountOnExit><div>FadeOut</div></Fade>
    );
    rerender(<Fade in={false} timeout={0} unmountOnExit><div>FadeOut</div></Fade>);
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('FadeOut')).not.toBeInTheDocument();
    jest.useRealTimers();
  });
});

describe('Collapse', () => {
  it('renders when in=true', () => {
    render(<Collapse in><div>CollapseContent</div></Collapse>);
    expect(screen.getByText('CollapseContent')).toBeInTheDocument();
  });

  it('does not render when in=false initially', () => {
    render(<Collapse in={false}><div>CollapsedOut</div></Collapse>);
    expect(screen.queryByText('CollapsedOut')).not.toBeInTheDocument();
  });

  it('unmounts when in=false with unmountOnExit', async () => {
    jest.useFakeTimers();
    const { rerender } = render(
      <Collapse in timeout={0} unmountOnExit><div>CollapseFade</div></Collapse>
    );
    rerender(<Collapse in={false} timeout={0} unmountOnExit><div>CollapseFade</div></Collapse>);
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('CollapseFade')).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  it('re-shows content when in transitions false→true after unmountOnExit removal', async () => {
    jest.useFakeTimers();
    const { rerender } = render(
      <Collapse in timeout={0} unmountOnExit><div>ReappearContent</div></Collapse>
    );
    // Collapse it — contents unmount after timeout
    rerender(<Collapse in={false} timeout={0} unmountOnExit><div>ReappearContent</div></Collapse>);
    act(() => { jest.runAllTimers(); });
    expect(screen.queryByText('ReappearContent')).not.toBeInTheDocument();

    // Expand again — contents should be visible
    rerender(<Collapse in timeout={0} unmountOnExit><div>ReappearContent</div></Collapse>);
    act(() => { jest.runAllTimers(); });
    expect(screen.getByText('ReappearContent')).toBeInTheDocument();
    jest.useRealTimers();
  });

  it('accepts auto timeout', () => {
    render(<Collapse in timeout="auto"><div>AutoCollapse</div></Collapse>);
    expect(screen.getByText('AutoCollapse')).toBeInTheDocument();
  });
});

// ─── snackbar.tsx ────────────────────────────────────────────────────────────
import { Snackbar } from '../snackbar';

describe('Snackbar', () => {
  it('renders message when open', () => {
    render(<Snackbar open message="Hello World" />);
    expect(screen.getByText('Hello World')).toBeInTheDocument();
  });

  it('does not render when open=false', () => {
    render(<Snackbar open={false} message="Hidden" />);
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();
  });

  it('renders action element', () => {
    render(
      <Snackbar
        open
        message="Message"
        action={<button>Undo</button>}
      />
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('calls onClose when close button clicked', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<Snackbar open message="Closeable" onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledWith(expect.anything(), 'closeButton');
  });

  it('auto-hides after autoHideDuration', async () => {
    jest.useFakeTimers();
    const onClose = jest.fn();
    render(<Snackbar open message="AutoHide" autoHideDuration={3000} onClose={onClose} />);
    act(() => { jest.advanceTimersByTime(3000); });
    expect(onClose).toHaveBeenCalledWith(null, 'timeout');
    jest.useRealTimers();
  });

  it('renders at top-left with anchorOrigin top-left', () => {
    render(
      <Snackbar
        open
        message="TopLeft"
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        data-testid="snack"
      />
    );
    expect(screen.getByText('TopLeft')).toBeInTheDocument();
  });

  it('renders at bottom-right with anchorOrigin bottom-right', () => {
    render(
      <Snackbar
        open
        message="BottomRight"
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        data-testid="snack"
      />
    );
    expect(screen.getByText('BottomRight')).toBeInTheDocument();
  });

  it('renders children instead of message when children provided', () => {
    render(
      <Snackbar open>
        <div data-testid="custom-content">Custom</div>
      </Snackbar>
    );
    expect(screen.getByTestId('custom-content')).toBeInTheDocument();
  });
});
