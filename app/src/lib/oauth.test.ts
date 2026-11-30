import { describe, expect, it } from 'vitest';
import { errorCode } from './oauth';

describe('errorCode', () => {
  it('uses the plugin code, else the bracketed number in Google\'s message', () => {
    expect(errorCode({ code: '10', message: 'Developer console is not set up correctly.' })).toBe('10');
    expect(errorCode({ code: '', message: 'Google Sign-In failed: [16] Account reauth failed. The plugin cleared…' })).toBe('16');
    expect(errorCode({ message: 'No credentials available' })).toBe('');
    expect(errorCode(null)).toBe('');
  });
});
