/** @jest-environment node */

import { auth } from '@/auth';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import proxy, { config } from './proxy';

jest.mock('@/auth', () => ({ auth: jest.fn() }));

const origin = 'https://dashboard.example';

describe('dashboard proxy matcher', () => {
  it.each([
    '/projects',
    '/projects/example.png',
    '/auth/signin-extra',
    '/publications',
  ])('matches the dashboard path %s', (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
  });

  it.each([
    '/api/v1/publish',
    '/public/example/suggest',
    '/_next/static/chunk.js',
    '/_next/image',
    '/auth/signin',
    '/auth/signup',
  ])('leaves %s outside dashboard session enforcement', (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });
});

describe('dashboard proxy', () => {
  beforeEach(() => {
    jest.mocked(auth).mockReset();
  });

  it.each(['GET', 'HEAD'])(
    'serves the public image for %s without a session',
    async (method) => {
      const response = await proxy(
        new NextRequest(`${origin}/hero-image.png`, { method }),
      );

      expect(response?.headers.get('x-middleware-next')).toBe('1');
    },
  );

  it.each(['/projects', '/hero-image.png'])(
    'requires a session for POST to %s',
    async (path) => {
      const response = await proxy(
        new NextRequest(`${origin}${path}`, { method: 'POST' }),
      );

      expect(response?.status).toBe(401);
    },
  );

  it('redirects an anonymous dashboard navigation to sign-in', async () => {
    const response = await proxy(new NextRequest(`${origin}/projects`));

    expect(response?.headers.get('location')).toBe(`${origin}/auth/signin`);
  });
});
