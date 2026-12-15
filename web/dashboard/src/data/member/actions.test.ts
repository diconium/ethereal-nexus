/** @jest-environment node */

import { auth } from '@/auth';
import { db } from '@/db';
import type { Session } from 'next-auth';
import { insertMembers, updateMemberPermissions } from './actions';

jest.mock('server-only', () => ({}), { virtual: true });
jest.mock('@/auth', () => ({ auth: jest.fn() }));
jest.mock('@/db', () => ({ db: { insert: jest.fn(), update: jest.fn() } }));
jest.mock('@/lib/events/event-middleware', () => ({ logEvent: jest.fn() }));

const projectId = '504f42aa-9e03-4484-b9d1-6baaeef37cdf';

it('denies membership changes to a project reader', async () => {
  jest.mocked<() => Promise<Session | null>>(auth).mockResolvedValue({
    user: { id: '90b63618-2270-437a-a5bb-4a46f6c517c1', role: 'user' },
    permissions: { [projectId]: 'read' },
    expires: '2099-01-01T00:00:00.000Z',
  });

  await expect(
    insertMembers([
      { user_id: 'fc175059-4368-4a06-8c43-86fbd7f383e0', resource: projectId },
    ]),
  ).resolves.toMatchObject({ success: false });
  await expect(
    updateMemberPermissions(
      { id: 'eca98871-59b9-4cca-b26a-ab6ecc01d572', permissions: 'write' },
      projectId,
    ),
  ).resolves.toMatchObject({ success: false });

  expect(db.insert).not.toHaveBeenCalled();
  expect(db.update).not.toHaveBeenCalled();
});
