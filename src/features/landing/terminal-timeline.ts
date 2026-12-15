export const TERMINAL_PROMPT = "What renews this week, and what's my yearly total?";

export type ToolCallStatus = 'hidden' | 'running' | 'done';

export type TerminalFrame = {
  typed: number;
  caret: 'hidden' | 'blinking' | 'solid';
  toolCalls: readonly [ToolCallStatus, ToolCallStatus];
  answer: boolean;
};

export type TimelineStep = {
  atMs: number;
  frame: TerminalFrame;
};

export const TERMINAL_START: TerminalFrame = {
  typed: 0,
  caret: 'hidden',
  toolCalls: ['hidden', 'hidden'],
  answer: false,
};

export const TERMINAL_END: TerminalFrame = {
  typed: TERMINAL_PROMPT.length,
  caret: 'hidden',
  toolCalls: ['done', 'done'],
  answer: true,
};

const CARET_HOLD_MS = 400;
const KEYSTROKE_MIN_MS = 22;
const KEYSTROKE_MAX_MS = 40;
const AFTER_TYPING_MS = 300;
const TOOL_CALL_MS = 500;
const BEFORE_ANSWER_MS = 200;

export function buildTerminalTimeline(): TimelineStep[] {
  const steps: TimelineStep[] = [];
  let atMs = 0;
  let frame = TERMINAL_START;

  const show = (changes: Partial<TerminalFrame>) => {
    frame = { ...frame, ...changes };
    steps.push({ atMs, frame });
  };

  show({ caret: 'blinking' });
  atMs += CARET_HOLD_MS;

  for (let typed = 1; typed <= TERMINAL_PROMPT.length; typed += 1) {
    if (typed > 1) {
      atMs += KEYSTROKE_MIN_MS + Math.random() * (KEYSTROKE_MAX_MS - KEYSTROKE_MIN_MS);
    }

    show({ typed, caret: 'solid' });
  }

  show({ caret: 'blinking' });
  atMs += AFTER_TYPING_MS;
  show({ caret: 'hidden', toolCalls: ['running', 'hidden'] });
  atMs += TOOL_CALL_MS;
  show({ toolCalls: ['done', 'running'] });
  atMs += TOOL_CALL_MS;
  show({ toolCalls: ['done', 'done'] });
  atMs += BEFORE_ANSWER_MS;
  show({ answer: true });

  return steps;
}
