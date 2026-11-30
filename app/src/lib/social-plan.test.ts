import { describe, expect, it } from 'vitest';
import { canSetStatus, duePosts, expiredPosts, holds, textProblem, windowMs } from './social-plan';

const H = 3_600_000;
const now = Date.parse('2027-01-17T12:00:00Z');
const at = (h: number) => new Date(now + h * H).toISOString();

describe('duePosts / expiredPosts', () => {
  const posts = [
    { id: 'a', status: 'approved' as const, pillar: 'prepare', at: at(-2) },   // due
    { id: 'b', status: 'approved' as const, pillar: 'remember', at: at(-2) },  // due (within 3 h)
    { id: 'c', status: 'approved' as const, pillar: 'remember', at: at(-4) },  // remembrance window passed
    { id: 'd', status: 'approved' as const, pillar: 'wonder', at: at(-25) },   // 24 h window passed
    { id: 'e', status: 'draft' as const, pillar: 'prepare', at: at(-1) },      // not approved: never due
    { id: 'f', status: 'approved' as const, pillar: 'app', at: at(1) },        // in the future
    { id: 'g', status: 'skipped' as const, pillar: 'app', at: at(-30) },       // skipped: never expired either
  ];
  it('takes approved posts whose time has come, within their window, oldest first', () => {
    expect(duePosts(posts, now).map(p => p.id)).toEqual(['a', 'b']);
  });
  it('marks approved posts past their window, and only those', () => {
    expect(expiredPosts(posts, now).map(p => p.id).sort()).toEqual(['c', 'd']);
  });
  it('gives remembrance posts a 3-hour window and others 24 hours', () => {
    expect(windowMs('remember')).toBe(3 * H);
    expect(windowMs('data')).toBe(24 * H);
  });
});

describe('canSetStatus', () => {
  it('lets an administrator approve, return to draft or skip, but never touch a posted post', () => {
    expect(canSetStatus('draft', 'approved')).toBe(true);
    expect(canSetStatus('approved', 'draft')).toBe(true);
    expect(canSetStatus('missed', 'skipped')).toBe(true);
    expect(canSetStatus('failed', 'approved')).toBe(true);
    expect(canSetStatus('posted', 'draft')).toBe(false);
    expect(canSetStatus('posting', 'skipped')).toBe(false);
    expect(canSetStatus('draft', 'posted')).toBe(false);
  });
});

describe('textProblem', () => {
  it('accepts up to 300 graphemes, counting an emoji or a CJK character as one', () => {
    expect(textProblem('')).toBe('empty');
    expect(textProblem('a'.repeat(300))).toBeNull();
    expect(textProblem('a'.repeat(301))).toBe('too_long');
    expect(textProblem('地'.repeat(300))).toBeNull();
    expect(textProblem('👨‍👩‍👧'.repeat(300))).toBeNull();
  });
});

describe('holds', () => {
  it('holds after an M7.5+ earthquake or a tsunami warning, threat or watch; not after advisories, information, forecasts or cancellations', () => {
    expect(holds({ mag: '7.5', tsunami_key: null })).toBe(true);
    expect(holds({ mag: 7.4, tsunami_key: null })).toBe(false);
    expect(holds({ mag: '7.0', tsunami_key: null })).toBe(false);
    expect(holds({ mag: '4.1', tsunami_key: 'ntwc:tp8wuz|information|a' })).toBe(false);
    expect(holds({ mag: null, tsunami_key: 'jma:1|forecast|a' })).toBe(false);
    expect(holds({ mag: null, tsunami_key: 'ptwc:1|threat|a' })).toBe(true);
    expect(holds({ mag: null, tsunami_key: 'jma:1|advisory|a' })).toBe(false);
    expect(holds({ mag: null, tsunami_key: 'ntwc:1|watch|a' })).toBe(true);
    expect(holds({ mag: null, tsunami_key: 'jma:1|major_warning|a' })).toBe(true);
    expect(holds({ mag: null, tsunami_key: 'jma:1|warning|c' })).toBe(false);
  });
});
