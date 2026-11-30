import { describe, expect, it } from 'vitest';
import { justCreatedBySocial, NEW_ACCOUNT_MS } from './new-account';

const now = Date.parse('2026-11-30T09:05:00Z');
const g = { app_metadata: { provider: 'google', providers: ['google'] } };

describe('justCreatedBySocial', () => {
  it('is true right after Google or Apple sign-in created the account', () => {
    expect(justCreatedBySocial({ ...g, created_at: '2026-11-30T09:02:05Z', last_sign_in_at: '2026-11-30T09:02:05Z' }, now)).toBe(true);
    expect(justCreatedBySocial({ app_metadata: { provider: 'apple', providers: ['apple'] }, created_at: '2026-11-30T09:02:05Z', last_sign_in_at: '2026-11-30T09:02:05Z' }, now)).toBe(true);
  });
  it('is false for an account that signed in again, is older, or also has email sign-in', () => {
    expect(justCreatedBySocial({ ...g, created_at: '2026-11-30T09:02:05Z', last_sign_in_at: '2026-11-30T09:04:30Z' }, now)).toBe(false);
    const old = new Date(now - NEW_ACCOUNT_MS - 1000).toISOString();
    expect(justCreatedBySocial({ ...g, created_at: old, last_sign_in_at: old }, now)).toBe(false);
    expect(justCreatedBySocial({ app_metadata: { provider: 'email', providers: ['email', 'google'] }, created_at: '2026-11-30T09:02:05Z', last_sign_in_at: '2026-11-30T09:02:05Z' }, now)).toBe(false);
    expect(justCreatedBySocial({ ...g, created_at: null, last_sign_in_at: null }, now)).toBe(false);
  });
});
