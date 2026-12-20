import {
  addDays,
  canDeleteSprint,
  canManageSprints,
  daysBetween,
  isDateOnly,
  sortSprints,
  SprintDto,
  sprintDatesError,
  sprintDaysLeft,
} from './sprints';

function sprint(overrides: Partial<SprintDto>): SprintDto {
  return {
    id: 's',
    projectId: 'p',
    number: 1,
    name: 'Sprint',
    goal: null,
    status: 'PLANNED',
    startDate: null,
    endDate: null,
    startedAt: null,
    completedAt: null,
    taskCount: 0,
    doneCount: 0,
    ...overrides,
  };
}

describe('sprint dates', () => {
  it('accepts only real YYYY-MM-DD dates', () => {
    expect(isDateOnly('2026-12-20')).toBe(true);
    expect(isDateOnly('2028-02-29')).toBe(true);
    expect(isDateOnly('2026-02-30')).toBe(false);
    expect(isDateOnly('2026-1-5')).toBe(false);
    expect(isDateOnly('2026-12-20T00:00:00Z')).toBe(false);
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-20', 14)).toBe('2027-01-03');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('counts whole days between dates', () => {
    expect(daysBetween('2026-12-20', '2027-01-03')).toBe(14);
    expect(daysBetween('2026-12-20', '2026-12-19')).toBe(-1);
  });

  it('validates a start/end pair', () => {
    expect(sprintDatesError('2026-12-20', '2027-01-03')).toBeNull();
    expect(sprintDatesError('2026-12-20', '2026-12-20')).toContain('after');
    expect(sprintDatesError('2026-12-20', '2027-12-20')).toContain('90 days');
    expect(sprintDatesError('2026-12-20', 'soon')).toContain('YYYY-MM-DD');
  });

  it('counts days left until the end date', () => {
    expect(
      sprintDaysLeft(sprint({ endDate: '2026-12-24' }), '2026-12-20'),
    ).toBe(4);
    expect(sprintDaysLeft(sprint({}), '2026-12-20')).toBeNull();
  });
});

describe('sortSprints', () => {
  it('puts the active sprint first, then planned in order, then completed newest first', () => {
    const sorted = sortSprints([
      sprint({ id: 'c1', number: 1, status: 'COMPLETED' }),
      sprint({ id: 'p4', number: 4, status: 'PLANNED' }),
      sprint({ id: 'c2', number: 2, status: 'COMPLETED' }),
      sprint({ id: 'a3', number: 3, status: 'ACTIVE' }),
      sprint({ id: 'p5', number: 5, status: 'PLANNED' }),
    ]);

    expect(sorted.map((s) => s.id)).toEqual(['a3', 'p4', 'p5', 'c2', 'c1']);
  });
});

describe('sprint permissions', () => {
  it('lets members manage sprints but only admins delete them', () => {
    expect(canManageSprints('VIEWER')).toBe(false);
    expect(canManageSprints('MEMBER')).toBe(true);
    expect(canDeleteSprint('MEMBER')).toBe(false);
    expect(canDeleteSprint('ADMIN')).toBe(true);
  });
});
