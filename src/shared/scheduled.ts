import { isUuid } from './model';

export type ScheduledPost = {
  id: string;
  accountId: string;
  text: string;
  scheduledAt: number;
  status: 'pending' | 'posting' | 'done' | 'failed';
  error?: string;
  createdAt: number;
};

export type ScheduledInput = Pick<ScheduledPost, 'accountId' | 'text' | 'scheduledAt'>;

export function validateScheduledInput(input: unknown): ScheduledInput {
  if (!input || typeof input !== 'object') throw new Error('INVALID_SETTINGS');
  const { accountId, text: rawText, scheduledAt } = input as Record<string, unknown>;
  if (!isUuid(accountId)) throw new Error('INVALID_ID');
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  if (!text || [...text].length > 280) throw new Error('INVALID_POST_TEXT');
  if (typeof scheduledAt !== 'number' || !Number.isFinite(scheduledAt)) throw new Error('INVALID_SCHEDULED_TIME');
  return { accountId, text, scheduledAt };
}

export function normalizeScheduledPosts(input: unknown): ScheduledPost[] {
  if (!Array.isArray(input)) return [];
  const posts: ScheduledPost[] = [];
  const ids = new Set<string>();
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const { id, status, createdAt, error } = item as Record<string, unknown>;
    if (!isUuid(id) || ids.has(id) || typeof createdAt !== 'number' || !Number.isFinite(createdAt)) continue;
    if (status !== 'pending' && status !== 'posting' && status !== 'done' && status !== 'failed') continue;
    if (error !== undefined && typeof error !== 'string') continue;
    try {
      posts.push({ ...validateScheduledInput(item), id, status, createdAt, ...(error === undefined ? {} : { error }) });
      ids.add(id);
    } catch { /* skip corrupt entry */ }
  }
  return posts;
}

export function nextDueScheduledPost(posts: readonly ScheduledPost[], now: number): ScheduledPost | undefined {
  let next: ScheduledPost | undefined;
  for (const post of posts) {
    if (post.status === 'pending' && post.scheduledAt <= now && (!next || post.scheduledAt < next.scheduledAt)) next = post;
  }
  return next;
}

export type ScheduledRule = {
  id: string;
  accountId: string;
  name: string;
  enabled: boolean;
  startTime: string;
  endTime: string;
  texts: string[];
  nextIndex: number;
  nextRunAt: number | null;
  createdAt: number;
};

export type ScheduledRuleInput = Pick<ScheduledRule, 'accountId' | 'name' | 'startTime' | 'endTime'> & {
  bulkText: string;
};

export type ScheduledData = {
  version: 2;
  posts: ScheduledPost[];
  rules: ScheduledRule[];
  backgroundEnabled: boolean;
};

function validateRuleFields(input: Record<string, unknown>) {
  const { accountId, startTime, endTime } = input;
  if (!isUuid(accountId)) throw new Error('INVALID_ID');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw new Error('INVALID_RULE_NAME');
  const timePattern = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
  if (typeof startTime !== 'string' || typeof endTime !== 'string' ||
      !timePattern.test(startTime) || !timePattern.test(endTime) || startTime >= endTime) {
    throw new Error('INVALID_RULE_WINDOW');
  }
  return { accountId, name, startTime, endTime };
}

function validateRuleTexts(texts: string[]): string[] {
  if (texts.length > 200) throw new Error('INVALID_RULE_LIMIT');
  if (!texts.length || texts.some(text => !text || [...text].length > 280)) {
    throw new Error('INVALID_RULE_TEXT');
  }
  return texts;
}

export function splitRuleTexts(input: unknown): string[] {
  const texts = typeof input === 'string'
    ? input.replace(/\r\n?/g, '\n').split(/\n[^\S\n]*\n/).map(text => text.trim()).filter(Boolean)
    : [];
  return validateRuleTexts(texts);
}

export function validateScheduledRuleInput(input: unknown) {
  if (!input || typeof input !== 'object') throw new Error('INVALID_SETTINGS');
  const fields = input as Record<string, unknown>;
  return { ...validateRuleFields(fields), texts: splitRuleTexts(fields.bulkText) };
}

export function normalizeScheduledData(input: unknown): ScheduledData {
  const object = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const rules: ScheduledRule[] = [];
  const ids = new Set<string>();
  if (Array.isArray(object.rules)) {
    for (const item of object.rules) {
      if (!item || typeof item !== 'object') continue;
      const fields = item as Record<string, unknown>;
      const { id, texts, nextIndex, nextRunAt, createdAt } = fields;
      if (!isUuid(id) || ids.has(id) || typeof fields.enabled !== 'boolean' ||
          !Array.isArray(texts) || !texts.every(text => typeof text === 'string') ||
          typeof nextIndex !== 'number' || !Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex > texts.length ||
          (nextRunAt !== null && (typeof nextRunAt !== 'number' || !Number.isFinite(new Date(nextRunAt).getTime()))) ||
          typeof createdAt !== 'number' || !Number.isFinite(createdAt)) continue;
      try {
        const enabled = fields.enabled && nextIndex < texts.length;
        rules.push({ ...validateRuleFields(fields), id, texts: validateRuleTexts(texts.map(text => text.trim())),
          nextIndex, nextRunAt: enabled ? nextRunAt : null, enabled, createdAt });
        ids.add(id);
      } catch { /* skip corrupt entry */ }
    }
  }
  return {
    version: 2,
    posts: normalizeScheduledPosts(Array.isArray(input) ? input : object.posts),
    rules,
    backgroundEnabled: object.backgroundEnabled === true
  };
}

function localDay(timestamp: number, offset = 0): number {
  const date = new Date(timestamp);
  date.setDate(date.getDate() + offset);
  return date.setHours(0, 0, 0, 0);
}

export function randomWindowTime(day: number, startTime: string, endTime: string, random = Math.random): number | null {
  const minutes: number[] = [];
  const end = localDay(day, 1);
  // Iterate actual minutes to handle local clock changes within the window.
  for (let timestamp = localDay(day); timestamp < end; timestamp += 60_000) {
    const time = new Date(timestamp).toTimeString().slice(0, 5);
    if (time >= startTime && time <= endTime) minutes.push(timestamp);
  }
  if (!minutes.length) return null;
  return minutes[Math.min(minutes.length - 1, Math.floor(random() * minutes.length))];
}

function windowFromDay(day: number, rule: Pick<ScheduledRule, 'startTime' | 'endTime'>, random: () => number): number {
  // A clock change can skip the entire window on a particular date.
  let timestamp = randomWindowTime(day, rule.startTime, rule.endTime, random);
  while (timestamp === null) {
    day = localDay(day, 1);
    timestamp = randomWindowTime(day, rule.startTime, rule.endTime, random);
  }
  return timestamp;
}

export function nextRuleOccurrence(rule: Pick<ScheduledRule, 'startTime' | 'endTime'>, now: number, random = Math.random): number {
  const today = randomWindowTime(now, rule.startTime, rule.endTime, random);
  return today !== null && today > now ? today : windowFromDay(localDay(now, 1), rule, random);
}

export function materializeDueRules(data: ScheduledData, now: number, createId: () => string, random = Math.random): ScheduledData {
  const posts: ScheduledPost[] = [];
  let changed = false;
  const rules = data.rules.map(rule => {
    if (!rule.enabled || rule.nextIndex >= rule.texts.length) return rule;
    if (rule.nextRunAt === null) {
      changed = true;
      return { ...rule, nextRunAt: nextRuleOccurrence(rule, now, random) };
    }
    const due = rule.nextRunAt;
    if (due > now) return rule;
    posts.push({ id: createId(), accountId: rule.accountId, text: rule.texts[rule.nextIndex],
      scheduledAt: due, createdAt: now, status: 'pending' });
    changed = true;
    const nextIndex = rule.nextIndex + 1;
    const enabled = nextIndex < rule.texts.length;
    const nextRunAt = !enabled ? null : localDay(due) < localDay(now)
      ? nextRuleOccurrence(rule, now, random)
      : windowFromDay(localDay(due, 1), rule, random);
    return { ...rule, nextIndex, enabled, nextRunAt };
  });
  return changed ? { ...data, posts: [...data.posts, ...posts], rules } : data;
}
