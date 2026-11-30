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
