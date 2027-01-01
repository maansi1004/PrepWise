import { describe, it, expect } from 'vitest';
import {
  validateReminderInput,
  validateSnoozeInput,
  MAX_SNOOZE_MINUTES,
} from '../src/controllers/reminderController.js';

describe('reminderController validation helpers', () => {
  it('validates reminder title bounds and remindAt timestamps', () => {
    expect(validateReminderInput({}).ok).toBe(false);
    expect(validateReminderInput({ title: '  ', remindAt: '2027-01-01T15:00:00Z' }).ok).toBe(false);
    expect(validateReminderInput({ title: 'x'.repeat(201), remindAt: '2027-01-01T15:00:00Z' }).ok).toBe(false);
    expect(validateReminderInput({ title: 'Call mentor', remindAt: 'not-a-date' }).ok).toBe(false);

    const ok = validateReminderInput({
      title: '  Review Redis caching notes ',
      remindAt: '2027-01-01T18:30:00.000Z',
    });
    expect(ok.ok).toBe(true);
    expect(ok.data.title).toBe('Review Redis caching notes');
    expect(ok.data.remindAt.toISOString()).toBe('2027-01-01T18:30:00.000Z');
  });

  it('computes snooze timestamps from minutes and enforces 30-day ceiling', () => {
    const base = new Date('2027-01-01T12:00:00.000Z');
    expect(validateSnoozeInput({ minutes: 0 }, base).ok).toBe(false);
    expect(validateSnoozeInput({ minutes: MAX_SNOOZE_MINUTES + 1 }, base).ok).toBe(false);

    const oneHour = validateSnoozeInput({ minutes: 60 }, base);
    expect(oneHour.ok).toBe(true);
    expect(oneHour.remindAt.toISOString()).toBe('2027-01-01T13:00:00.000Z');
  });
});
