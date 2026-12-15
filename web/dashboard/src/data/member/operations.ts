import 'server-only';

import { ActionResponse } from '@/data/action';
import { z } from 'zod';
import { db } from '@/db';
import { actionError, actionSuccess, actionZodError } from '@/data/utils';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { members as memberTable } from '@/data/member/schema';
import {
  Member,
  memberSchema,
  MemberWithPublicUser,
  memberWithPublicUserSchema,
  newMemberSchema,
  UpdateMemberPermissions,
  updateMemberPermissionsSchema,
} from '@/data/member/dto';
import { projects } from '@/data/projects/schema';
import { PgColumn } from 'drizzle-orm/pg-core';
import { logEvent } from '@/lib/events/event-middleware';
import { auth } from '@/auth';
import type { Session } from 'next-auth';
import { revalidatePath } from 'next/cache';

export function canWriteProject(session: Session, projectId: string): boolean {
  const permission = session.permissions?.[projectId];
  return (
    session.user?.role === 'admin' ||
    permission === 'write' ||
    permission === 'manage'
  );
}

export async function getMembersByResourceId(
  id: string,
): ActionResponse<MemberWithPublicUser[]> {
  if (!id) {
    return actionError('No resource identifier provided.');
  }

  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }
  if (!canWriteProject(session, id) && session.permissions?.[id] !== 'read') {
    return actionError('Forbidden.');
  }

  try {
    const select = await db.query.members.findMany({
      where: eq(memberTable.resource, id),
      with: {
        user: true,
      },
    });

    const safe = z.array(memberWithPublicUserSchema).safeParse(select);
    if (!safe.success) {
      return actionZodError(
        "There's an issue with the member records.",
        safe.error,
      );
    }

    return actionSuccess(safe.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to fetch members from database.');
  }
}

export async function getMembersByUser(
  userId: string | undefined | null,
): ActionResponse<Member[]> {
  if (!userId) {
    return actionError('No user provided.');
  }

  try {
    const select = await db.query.members.findMany({
      where: eq(memberTable.user_id, userId),
    });

    const safe = z.array(memberSchema).safeParse(select);
    if (!safe.success) {
      return actionZodError(
        "There's an issue with the member records.",
        safe.error,
      );
    }

    return actionSuccess(safe.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to fetch members from database.');
  }
}

export async function insertMembers(
  members: z.infer<typeof newMemberSchema>[],
): ActionResponse<z.infer<typeof memberSchema>[]> {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }

  const input = z
    .array(newMemberSchema.pick({ user_id: true, resource: true }))
    .min(1)
    .safeParse(members);
  if (!input.success) {
    return actionZodError('Failed to parse member input.', input.error);
  }
  if (input.data.some((member) => !canWriteProject(session, member.resource))) {
    return actionError('Forbidden.');
  }

  return addProjectMembers(input.data, session.user.id);
}

export async function insertProjectOwner(projectId: string, userId: string) {
  return addProjectMembers(
    [
      {
        resource: projectId,
        user_id: userId,
        role: 'owner',
        permissions: 'write',
      },
    ],
    userId,
  );
}

async function addProjectMembers(
  members: z.infer<typeof newMemberSchema>[],
  actorId: string,
): ActionResponse<Member[]> {
  try {
    const insert = await db.insert(memberTable).values(members).returning();

    const result = z.array(memberSchema).safeParse(insert);
    if (!result.success) {
      return actionZodError(
        'Failed to parse user inserted user.',
        result.error,
      );
    }

    members.map((member) => {
      const logData = { member_id: member.user_id };
      logEvent({
        type: 'project_member_added',
        user_id: actorId,
        data: logData,
        resource_id: member.resource,
      });
    });

    revalidatePath('/(layout)/(session)/projects/[id]', 'layout');
    return actionSuccess(result.data);
  } catch (error) {
    return actionError('Failed to insert user into database.');
  }
}

export async function updateMemberPermissions(
  member: UpdateMemberPermissions,
  resourceId: string,
) {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }

  const input = updateMemberPermissionsSchema
    .extend({ permissions: z.enum(['none', 'read', 'write']) })
    .safeParse(member);
  if (!input.success) {
    return actionZodError('Failed to parse member input.', input.error);
  }
  if (!canWriteProject(session, resourceId)) {
    return actionError('Forbidden.');
  }

  const { id, permissions } = input.data;
  try {
    const update = await db
      .update(memberTable)
      .set({ permissions })
      .where(
        and(
          eq(memberTable.id, id),
          eq(memberTable.resource, resourceId),
          ne(memberTable.role, 'owner'),
        ),
      )
      .returning();

    const result = memberSchema.safeParse(update[0]);
    if (!result.success) {
      console.error(result.error);
      return actionZodError('Failed to parse updated user.', result.error);
    }

    const logData = {
      member_id: result.data.user_id,
      permissions,
    };
    await logEvent({
      type: 'project_member_permissions_updated',
      user_id: session.user.id,
      data: logData,
      resource_id: resourceId,
    });
  } catch (error) {
    return actionError('Failed to update user permissions into database.');
  }
}

export async function deleteMember(id: string): ActionResponse<Member> {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }
  const writableProjectIds = Object.keys(session.permissions ?? {}).filter(
    (projectId) => canWriteProject(session, projectId),
  );

  try {
    const deleted = await db
      .delete(memberTable)
      .where(
        and(
          eq(memberTable.id, id),
          ne(memberTable.role, 'owner'),
          session.user.role === 'admin'
            ? undefined
            : inArray(memberTable.resource, writableProjectIds),
        ),
      )
      .returning();

    const safeDeleted = memberSchema.safeParse(deleted[0]);
    if (!safeDeleted.success) {
      return actionZodError(
        "There's an issue with the member record.",
        safeDeleted.error,
      );
    }

    revalidatePath('/(layout)/(session)/projects/[id]', 'layout');
    return actionSuccess(safeDeleted.data);
  } catch {
    return actionError('Failed to delete member from database.');
  }
}

export const userIsMember = async (
  userId: string,
  projectColumn: PgColumn = projects.id,
) =>
  inArray(
    projectColumn,
    db
      .select({ id: memberTable.resource })
      .from(memberTable)
      .where(eq(memberTable.user_id, userId)),
  );
