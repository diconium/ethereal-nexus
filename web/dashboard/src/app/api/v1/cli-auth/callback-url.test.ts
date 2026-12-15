/** @jest-environment node */

import { parseCliCallback } from './callback-url';

it('allows the loopback callback used by the CLI', () => {
  expect(parseCliCallback('http://localhost:49152')?.href).toBe(
    'http://localhost:49152/',
  );
});

it('rejects a callback on an external host', () => {
  expect(parseCliCallback('https://dashboard.example')).toBeNull();
});
