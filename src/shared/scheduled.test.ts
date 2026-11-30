import { describe, expect, it } from 'vitest';
import { nextDueScheduledPost, normalizeScheduledPosts, validateScheduledInput, type ScheduledPost } from './scheduled';

const post: ScheduledPost = {
  id: '00000000-0000-0000-0000-000000000001',
  accountId: '00000000-0000-0000-0000-000000000002',
  text: 'hello',
  scheduledAt: 100,
  createdAt: 10,
  status: 'pending'
};

describe('scheduled posts', () => {
  it('trims text and counts Unicode code points', () => {
    const text = '🙂'.repeat(280);
    expect(validateScheduledInput({ ...post, text: ` ${text}\n` }).text).toBe(text);
    expect(() => validateScheduledInput({ ...post, text: text + 'a' })).toThrow('INVALID_POST_TEXT');
    expect(() => validateScheduledInput({ ...post, text: '  ' })).toThrow('INVALID_POST_TEXT');
    expect(() => validateScheduledInput({ ...post, accountId: 'invalid' })).toThrow('INVALID_ID');
    expect(() => validateScheduledInput({ ...post, scheduledAt: Infinity })).toThrow('INVALID_SCHEDULED_TIME');
  });

  it('normalizes valid entries and discards corrupt or duplicate entries', () => {
    expect(normalizeScheduledPosts(null)).toEqual([]);
    expect(normalizeScheduledPosts([
      null,
      { ...post, status: 'unknown' },
      { ...post, createdAt: NaN },
      { ...post, error: 5 },
      { ...post, text: ' hello ' },
      { ...post, text: 'duplicate' }
    ])).toEqual([post]);
  });

  it('chooses the earliest due pending entry and keeps queue order for ties', () => {
    const earlier = { ...post, scheduledAt: 90 };
    const tied = { ...earlier };
    const future = { ...post, scheduledAt: 101 };
    const finished = (['posting', 'done', 'failed'] as const).map(status => ({ ...post, status, scheduledAt: 1 }));
    expect(nextDueScheduledPost([...finished, future], 100)).toBeUndefined();
    expect(nextDueScheduledPost([post], 100)).toBe(post);
    expect(nextDueScheduledPost([...finished, future, post, earlier, tied], 100)).toBe(earlier);
  });
});
