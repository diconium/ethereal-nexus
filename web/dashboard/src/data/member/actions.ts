'use server';

import * as members from './operations';
import type { UpdateMemberPermissions } from './dto';

export async function deleteMember(id: string) {
  return members.deleteMember(id);
}

export async function insertMembers(
  input: Parameters<typeof members.insertMembers>[0],
) {
  return members.insertMembers(input);
}

export async function updateMemberPermissions(
  member: UpdateMemberPermissions,
  resourceId: string,
) {
  return members.updateMemberPermissions(member, resourceId);
}
