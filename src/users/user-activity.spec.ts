import { randomUUID } from 'node:crypto';
import { decodeActivityCursor, encodeActivityCursor } from './user-activity.js';
describe('user activity cursor', () => {
  it('round-trips audit and session seek identities', () => {
    for (const cursor of [
      {
        at: '2026-01-01T00:00:00.000Z',
        source: 'audit' as const,
        id: randomUUID(),
      },
      { at: '2026-01-01T00:00:00.000Z', source: 'session' as const, id: '100' },
    ])
      expect(decodeActivityCursor(encodeActivityCursor(cursor))).toEqual(
        cursor,
      );
  });
  it.each([
    {},
    { v: 1, at: 'bad', source: 'audit', id: randomUUID() },
    { v: 2, at: '2026-01-01T00:00:00.000Z', source: 'session', id: '1' },
    { v: 1, at: '2026-01-01', source: 'session', id: '1' },
    ...['0', '-1', '01', '2147483648'].map((id) => ({
      v: 1,
      at: '2026-01-01T00:00:00.000Z',
      source: 'session',
      id,
    })),
    { v: 1, at: '2026-01-01T00:00:00.000Z', source: 'audit', id: 'not-a-uuid' },
    { v: 1, at: '2026-01-01T00:00:00.000Z', source: 'other', id: '1' },
    { v: 1, at: '2026-01-01T00:00:00.000Z', source: 'session', id: 1 },
    {
      v: 1,
      at: '2026-01-01T00:00:00.000Z',
      source: 'session',
      id: '1',
      userId: 99,
    },
  ])('rejects malformed, ambiguous and out-of-range cursors', (value) => {
    expect(() =>
      decodeActivityCursor(
        Buffer.from(JSON.stringify(value)).toString('base64url'),
      ),
    ).toThrow('user_activity_cursor_invalid');
  });
  it.each(['', '%bad', 'x'.repeat(1025)])(
    'rejects invalid encoding and oversized input',
    (value) => {
      expect(() => decodeActivityCursor(value)).toThrow(
        'user_activity_cursor_invalid',
      );
    },
  );
});
