import { expect, it, vi } from 'vitest';
import { kioskSession } from '../../app/areas/services/requests/kiosk-session';

it('clears the sitting at sign-out and after idle, even when a response arrives late', () => {
  vi.useFakeTimers();
  try {
    let displayed = ['first worker', 'unsent form'];
    const session = kioskSession(() => {
      displayed = [];
    });
    const first = session.capture();
    session.finish();
    expect(displayed).toEqual([]);
    const second = session.capture();
    if (first()) displayed = ['late first-worker response'];
    expect(displayed).toEqual([]);
    if (second()) displayed = ['second worker'];
    expect(displayed).toEqual(['second worker']);
    vi.advanceTimersByTime(60_000);
    expect(displayed).toEqual([]);
    expect(second()).toBe(false);
  }
  finally {
    vi.useRealTimers();
  }
});
