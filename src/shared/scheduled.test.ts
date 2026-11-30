import { describe, expect, it } from 'vitest';
import {
  materializeDueRules, nextDueScheduledPost, nextRuleOccurrence, normalizeScheduledData, normalizeScheduledPosts,
  randomWindowTime, splitRuleTexts, validateScheduledInput, validateScheduledRuleInput,
  type ScheduledData, type ScheduledPost, type ScheduledRule
} from './scheduled';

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

const local = (day: number, hour = 0, minute = 0, second = 0) => new Date(2026, 4, day, hour, minute, second).getTime();
const rule: ScheduledRule = {
  id: '00000000-0000-0000-0000-000000000003',
  accountId: post.accountId,
  name: 'Morning',
  enabled: true,
  startTime: '07:00',
  endTime: '09:00',
  texts: ['first', 'second', 'third'],
  nextIndex: 0,
  nextRunAt: local(10, 8),
  createdAt: local(9)
};
const data: ScheduledData = { version: 2, posts: [], rules: [rule], backgroundEnabled: true };

describe('recurring queues', () => {
  it('splits blank lines, preserves single newlines, trims, and drops empty entries', () => {
    expect(splitRuleTexts('\r\n  first\r\nnext line\r\n \t\r\n\r\n second \r\n\r\n')).toEqual(['first\nnext line', 'second']);
    const text = '🙂'.repeat(280);
    expect(splitRuleTexts(Array(200).fill(text).join('\n\n'))).toHaveLength(200);
    expect(() => splitRuleTexts(Array(201).fill('a').join('\n\n'))).toThrow('INVALID_RULE_LIMIT');
    expect(() => splitRuleTexts(`ok\n\n${text}a`)).toThrow('INVALID_RULE_TEXT');
    expect(() => splitRuleTexts(' \n\n ')).toThrow('INVALID_RULE_TEXT');
  });

  it('validates names and same-day windows', () => {
    const input = { ...rule, name: ' Morning ', bulkText: 'one\n\ntwo' };
    expect(validateScheduledRuleInput(input)).toEqual({
      accountId: rule.accountId, name: rule.name, startTime: rule.startTime, endTime: rule.endTime, texts: ['one', 'two']
    });
    expect(() => validateScheduledRuleInput({ ...input, name: ' ' })).toThrow('INVALID_RULE_NAME');
    for (const startTime of ['7:00', '08:60', '09:00', '21:00']) {
      expect(() => validateScheduledRuleInput({ ...input, startTime })).toThrow('INVALID_RULE_WINDOW');
    }
  });

  it('picks whole local minutes across the inclusive window', () => {
    const day = local(10, 20, 30, 50);
    expect(randomWindowTime(day, rule.startTime, rule.endTime, () => 0)).toBe(local(10, 7));
    expect(randomWindowTime(day, rule.startTime, rule.endTime, () => 0.5)).toBe(local(10, 8));
    expect(randomWindowTime(day, rule.startTime, rule.endTime, () => 1)).toBe(local(10, 9));
  });

  it('keeps a future selection today and uses tomorrow if the selected minute has passed', () => {
    expect(nextRuleOccurrence(rule, local(10, 8), () => 1)).toBe(local(10, 9));
    expect(nextRuleOccurrence(rule, local(10, 8), () => 0)).toBe(local(11, 7));
    expect(nextRuleOccurrence(rule, local(10, 7), () => 0)).toBe(local(11, 7));
  });

  it('normalizes both file shapes, filters rules, and keeps persisted run times', () => {
    expect(normalizeScheduledData([post])).toEqual({ version: 2, posts: [post], rules: [], backgroundEnabled: false });
    expect(normalizeScheduledData({ ...data, posts: [post], rules: [
      null, { ...rule, endTime: '05:00' }, { ...rule, nextIndex: 4 }, { ...rule, texts: [' '] },
      { ...rule, nextRunAt: 'invalid' }, rule, { ...rule, name: 'duplicate' }
    ] })).toEqual({ ...data, posts: [post] });
    expect(normalizeScheduledData({ ...data, backgroundEnabled: 'true', rules: [{ ...rule, enabled: false }] }))
      .toEqual({ ...data, backgroundEnabled: false, rules: [{ ...rule, enabled: false, nextRunAt: null }] });
    expect(normalizeScheduledData({ ...data, rules: [{ ...rule, nextIndex: 3 }] }))
      .toEqual({ ...data, rules: [{ ...rule, nextIndex: 3, enabled: false, nextRunAt: null }] });
  });

  it('leaves a persisted future run alone and initializes a missing one', () => {
    const now = local(10, 7, 30);
    expect(materializeDueRules(data, now, () => post.id, () => { throw new Error('unexpected reroll'); })).toBe(data);
    const missingRun = { ...data, rules: [{ ...rule, nextRunAt: null }] };
    expect(materializeDueRules(missingRun, now, () => post.id, () => 1))
      .toEqual({ ...data, rules: [{ ...rule, nextRunAt: local(10, 9) }] });
  });

  it('generates one pending post per due queue and advances each to the next day', () => {
    const now = local(10, 8, 0, 20);
    const night = { ...rule, id: '00000000-0000-0000-0000-000000000004',
      name: 'Evening', startTime: '21:00', endTime: '22:00', nextRunAt: local(9, 22) };
    const nightPostId = '00000000-0000-0000-0000-000000000005';
    const ids = [nightPostId, post.id];
    const result = materializeDueRules({ ...data, rules: [rule, night] }, now, () => ids.pop()!, () => 1);
    expect(result.posts).toEqual([
      { ...post, text: 'first', scheduledAt: rule.nextRunAt, createdAt: now },
      { ...post, id: nightPostId, text: 'first', scheduledAt: night.nextRunAt, createdAt: now }
    ]);
    expect(result.rules).toEqual([
      { ...rule, nextIndex: 1, nextRunAt: local(11, 9) },
      { ...night, nextIndex: 1, nextRunAt: local(10, 22) }
    ]);
    expect(data.posts).toEqual([]);
    expect(materializeDueRules(result, now, () => post.id)).toBe(result);
  });

  it('catches up only once even after multiple missed days', () => {
    for (const [now, nextRunAt] of [[local(15, 6), local(15, 7)], [local(15, 10), local(16, 7)]]) {
      const result = materializeDueRules(data, now, () => post.id, () => 0);
      expect(result.posts).toHaveLength(1);
      expect(result.posts[0].text).toBe('first');
      expect(result.rules).toEqual([{ ...rule, nextIndex: 1, nextRunAt }]);
      expect(materializeDueRules(result, now, () => post.id)).toBe(result);
    }
  });

  it('disables the queue when materializing its last text', () => {
    const last = { ...rule, nextIndex: 2 };
    const now = local(10, 8);
    const result = materializeDueRules({ ...data, rules: [last] }, now, () => post.id);
    expect(result.posts).toEqual([{ ...post, text: 'third', scheduledAt: now, createdAt: now }]);
    expect(result.rules).toEqual([{ ...last, nextIndex: 3, enabled: false, nextRunAt: null }]);
  });
});
