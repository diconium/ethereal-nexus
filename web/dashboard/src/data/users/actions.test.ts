/** @jest-environment node */

import { auth } from '@/auth';
import { db } from '@/db';
import { hashSync } from 'bcryptjs';
import type { Session } from 'next-auth';
import { deleteApiKey, updateUser, updateUserPassword } from './actions';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@/auth', () => ({ auth: jest.fn() }));
jest.mock('@/db', () => ({
  db: {
    query: { users: { findFirst: jest.fn() } },
    update: jest.fn(),
    delete: jest.fn(),
  },
}));
jest.mock('@/lib/logger', () => ({ logger: {} }));

const user = {
  id: '84c1f3de-04fb-46b7-9e97-5dd1743956bc',
  email: 'user@example.com',
  name: 'Example User',
  emailVerified: null,
  image: null,
  issuer: null,
  subject: null,
  client_id: null,
  client_secret: null,
  type: 'email' as const,
  role: 'user' as const,
};

beforeEach(() => {
  jest.resetAllMocks();
});

it('rejects profile changes without a session before writing', async () => {
  await expect(updateUser(user)).resolves.toMatchObject({ success: false });
  expect(db.update).not.toHaveBeenCalled();
});

it('rejects a password change when the old password does not match', async () => {
  jest.mocked<() => Promise<Session | null>>(auth).mockResolvedValue({
    user,
    permissions: {},
    expires: '2099-01-01T00:00:00.000Z',
  });
  db.query.users.findFirst.mockResolvedValue({
    ...user,
    password: hashSync('original password', 4),
  });

  await expect(
    updateUserPassword({
      id: user.id,
      oldPassword: 'incorrect password',
      password: 'replacement password',
    }),
  ).resolves.toMatchObject({ success: false });
  expect(db.update).not.toHaveBeenCalled();
});

it('denies API key deletion for a different account', async () => {
  jest.mocked<() => Promise<Session | null>>(auth).mockResolvedValue({
    user,
    permissions: {},
    expires: '2099-01-01T00:00:00.000Z',
  });

  await expect(
    deleteApiKey(
      'bba6fe2d-4c16-4756-b12c-2aa305937163',
      '8fcdbc46-0d8c-4980-a8a0-a916cb038ddb',
    ),
  ).resolves.toMatchObject({ success: false });
  expect(db.delete).not.toHaveBeenCalled();
});
