import {
  completionPercent,
  emptyPriorityCounts,
  emptyStatusCounts,
} from './dashboard';

describe('completionPercent', () => {
  it.each([
    [0, 0, 0],
    [0, 5, 0],
    [1, 3, 33],
    [2, 3, 67],
    [5, 5, 100],
  ])('%p of %p done -> %p%', (completed, total, expected) => {
    expect(completionPercent(completed, total)).toBe(expected);
  });
});

describe('empty counts', () => {
  it('cover every status and priority with zero', () => {
    expect(emptyStatusCounts()).toEqual({
      TODO: 0,
      IN_PROGRESS: 0,
      IN_REVIEW: 0,
      DONE: 0,
    });
    expect(emptyPriorityCounts()).toEqual({
      LOW: 0,
      MEDIUM: 0,
      HIGH: 0,
      URGENT: 0,
    });
  });

  it('return a fresh object each time (callers mutate them)', () => {
    expect(emptyStatusCounts()).not.toBe(emptyStatusCounts());
  });
});
