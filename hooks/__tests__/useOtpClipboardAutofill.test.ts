import { extractOtp } from '@/hooks/useOtpClipboardAutofill';

jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn() }));

describe('extractOtp', () => {
  it('accepts a bare code, with spaces or a dash', () => {
    expect(extractOtp('482913', 6)).toBe('482913');
    expect(extractOtp(' 482 913\n', 6)).toBe('482913');
    expect(extractOtp('482-913', 6)).toBe('482913');
  });

  it('ignores anything that is not just the code', () => {
    expect(extractOtp(null, 6)).toBeNull();
    expect(extractOtp('', 6)).toBeNull();
    expect(extractOtp('48291', 6)).toBeNull();
    expect(extractOtp('4829130', 6)).toBeNull();
    expect(extractOtp('Your code is 482913', 6)).toBeNull();
    expect(extractOtp('+91 98765 43210', 6)).toBeNull();
  });
});
