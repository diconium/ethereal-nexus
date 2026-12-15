'use server';

import * as users from './operations';
import type {
  NewApiKey,
  NewInvite,
  NewServiceUserSchema,
  PublicUser,
  UpdatePassword,
  UpdateRole,
  UserLogin,
} from './dto';

export async function deleteApiKey(id: string, userId: string | undefined) {
  return users.deleteApiKey(id, userId);
}

export async function deleteUser(id: string) {
  return users.deleteUser(id);
}

export async function insertInvite(invite: NewInvite) {
  return users.insertInvite(invite);
}

export async function insertInvitedCredentialsUser(
  user: unknown,
  key?: string | null,
) {
  return users.insertInvitedCredentialsUser(user, key);
}

export async function insertServiceUser(user: NewServiceUserSchema) {
  return users.insertServiceUser(user);
}

export async function login(
  provider: Parameters<typeof users.login>[0],
  credentials?: UserLogin,
) {
  return users.login(provider, credentials);
}

export async function logout() {
  return users.logout();
}

export async function updateUser(user: PublicUser) {
  return users.updateUser(user);
}

export async function updateUserPassword(user: UpdatePassword) {
  return users.updateUserPassword(user);
}

export async function updateUserRole(user: UpdateRole) {
  return users.updateUserRole(user);
}

export async function upsertApiKey(key: NewApiKey) {
  return users.upsertApiKey(key);
}
