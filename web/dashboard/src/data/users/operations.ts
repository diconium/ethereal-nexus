import 'server-only';

import * as bcrypt from 'bcryptjs';
import { db } from '@/db';
import {apiKeys, invites, users} from '@/data/users/schema';
import {
  ApiKey,
  ApiPermissions,
  apiKeyPublicSchema,
  apiKeySchema,
  Invite,
  inviteSchema,
  NewApiKey,
  newApiKeySchema,
  newCredentialsUserSchema,
  NewInvite,
  newInviteSchema,
  newServiceUserSchema,
  NewServiceUserSchema,
  NewUser,
  newUserSchema,
  PublicApiKey,
  PublicUser,
  UpdatePassword,
  UpdateRole,
  updatePasswordSchema,
  updateRoleSchema,
  User,
  userIdSchema,
  UserLogin,
  userPublicSchema,
  userSchema,
} from '@/data/users/dto';
import { z } from 'zod';
import {and, count, eq, getTableColumns, inArray, isNotNull, sql} from 'drizzle-orm';
import { ActionResponse } from '@/data/action';
import { actionError, actionSuccess, actionZodError } from '@/data/utils';
import {members as membersSchema, members} from '@/data/member/schema';
import { lowestPermission } from '@/data/users/permission-utils';
import { auth, signIn, signOut } from '@/auth';
import process from 'node:process';
import { AuthError } from 'next-auth';
import { cookies } from 'next/headers';
import { logger } from '@/lib/logger';
import {notFound} from "next/navigation";
import {environments, projectComponentConfig} from "@/data/projects/schema";

type Providers =
  | 'credentials'
  | 'github'
  | 'microsoft-entra-id'
  | 'azure-communication-service'
  | 'keycloak';

export async function login(provider: Providers, login?: UserLogin) {
  // Check for 'cli-callback' cookie and use its value for redirectTo if present
  let redirectTo = '/';
  const cookieStore = await cookies();
  const cliCallback = cookieStore.get('cli-callback');

  if (cliCallback?.value) {
    redirectTo = '/api/v1/cli-auth/callback';
  }

  try {
    await signIn(
      provider,
      {
        email: login?.email,
        identifier: login?.email,
        password: login?.password,
        redirectTo,
      },
      {
        signin_type: 'login',
      },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      logger.error('Authentication error during login', error, {
        operation: 'user-login',
        provider,
        errorType: error.type,
      });
      return actionError(error.message);
    }
    throw error;
  }
}

export async function logout() {
  return await signOut();
}

async function insertUser(user: NewUser): ActionResponse<PublicUser> {
  try {
    const insert = await db.insert(users).values(user).returning();

    const result = userPublicSchema.safeParse(insert[0]);
    if (!result.success) {
      return actionZodError(
        'Failed to parse user inserted user.',
        result.error,
      );
    }

    return actionSuccess(result.data);
  } catch (error) {
    logger.error(
      'Failed to insert user into database',
      error instanceof Error ? error : undefined,
      {
        operation: 'user-insert',
        email: user.email,
      },
    );
    return actionError('Failed to insert user into database.');
  }
}

async function insertCredentialsUser(user: {
  email: string;
  password: string;
  name?: string | null;
}): ActionResponse<PublicUser> {
  const { email, password } = user;

  const existingUser = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  if (existingUser.length > 0) {
    return actionError('User with that email already exists.');
  }

  try {
    const hashedPassword = await bcrypt.hash(password!, 10);
    return insertUser({
      ...user,
      password: hashedPassword,
    });
  } catch (error) {
    return actionError('Failed to insert user into database.');
  }
}

export async function insertInvitedCredentialsUser(
  user: unknown,
  key?: string | null,
): ActionResponse<PublicUser> {
  if (!key) {
    return actionError('No invite key was provided.');
  }

  const safeUser = newCredentialsUserSchema
    .pick({ email: true, name: true, password: true })
    .extend({
      email: newCredentialsUserSchema.shape.email.unwrap(),
      password: newCredentialsUserSchema.shape.password.unwrap(),
    })
    .safeParse(user);
  if (!safeUser.success) {
    return actionZodError('Failed to parse user input.', safeUser.error);
  }

  const invite = await db
    .select({ id: invites.id, email: invites.email })
    .from(invites)
    .where(eq(invites.key, key));

  if (invite.length <= 0) {
    return actionError('No invite matches the key.');
  }
  if (invite[0].email.toLowerCase() !== safeUser.data.email.toLowerCase()) {
    return actionError("The emails doesn't match the invite.");
  }

  const credentials = { ...safeUser.data, email: invite[0].email };
  const result = await insertCredentialsUser(credentials);

  if (result.success) {
    await removeInvite(key);

    if (process.env.COMMUNICATION_SERVICES_CONNECTION_STRING) {
      await login('azure-communication-service', credentials);
    }
  }
  return result;
}

export async function insertInvitedSsoUser(
  user: any,
): ActionResponse<PublicUser> {
  logger.debug('Processing SSO user invite', {
    operation: 'user-sso-invite',
    email: user?.email,
    provider: 'sso',
  });

  try {
    const safeUser = newUserSchema.safeParse(user);
    if (!safeUser.success) {
      logger.error('Failed to parse SSO user input', undefined, {
        operation: 'user-sso-invite',
        email: user?.email,
        validationError: safeUser.error.message,
      });

      // Try to create a valid user object with the available data
      const email = user.email;
      if (!email) {
        return actionError('Email is required for SSO login.');
      }

      const validUser = {
        email,
        name: user.name || user.preferred_username || email.split('@')[0],
        image: user.image || user.avatar_url || user.picture,
        type: 'oauth',
        emailVerified: new Date(),
      };

      logger.debug('Created valid user object from SSO data', {
        operation: 'user-sso-invite',
        email: validUser.email,
      });

      // Try again with the valid user object
      const retryParse = newUserSchema.safeParse(validUser);
      if (!retryParse.success) {
        logger.error('Failed to parse SSO user input after retry', undefined, {
          operation: 'user-sso-invite',
          email: validUser.email,
          validationError: retryParse.error.message,
        });
        return actionZodError('Failed to parse user input.', retryParse.error);
      }

      // Use the valid user object
      user = retryParse.data;
    } else {
      user = safeUser.data;
    }

    const email = user.email;

    // Check for an invite
    const invite = await db
      .select({ id: invites.id, email: invites.email, key: invites.key })
      .from(invites)
      .where(eq(invites.email, email!));

    if (invite.length > 0) {
      logger.info('Found invite for SSO user', {
        operation: 'user-sso-invite',
        email,
      });
    } else {
      logger.info('No invite found for SSO user', {
        operation: 'user-sso-invite',
        email,
        allowWithoutInvite: process.env.ALLOW_SSO_WITHOUT_INVITE === 'true',
      });
      // For Keycloak, we might want to allow users without invites
      // Check if this is a Keycloak login
      if (process.env.ALLOW_SSO_WITHOUT_INVITE !== 'true') {
        return actionError('No invite matches the email.');
      }
    }

    const result = await insertUser(user);
    if (result.success && invite.length > 0) {
      await removeInvite(invite[0].key);
    }
    return result;
  } catch (error) {
    logger.error(
      'Error processing SSO user invite',
      error instanceof Error ? error : undefined,
      {
        operation: 'user-sso-invite',
        email: user?.email,
      },
    );
    return actionError('Failed to process SSO login.');
  }
}

export async function insertServiceUser(
  user: NewServiceUserSchema,
): ActionResponse<PublicUser> {
  const session = await auth();

  if(!session?.user?.id) {
    return actionError('No user provided.');
  }

  if (!session?.user?.role || session.user.role !== 'admin') {
    return actionError(' User is not admin.');
  }
  const safeUser = newServiceUserSchema.safeParse(user);
  if (!safeUser.success) {
    return actionZodError('Failed to parse user input.', safeUser.error);
  }

  try {
    return insertUser({
      ...safeUser.data,
      type: 'oauth',
    });
  } catch (error) {
    logger.error(
      'Failed to insert service user',
      error instanceof Error ? error : undefined,
      {
        operation: 'user-service-insert',
        subject: safeUser.data.subject,
        issuer: safeUser.data.issuer,
        user: safeUser.data,
      },
    );
    return actionError('Failed to insert service user into database.');
  }
}

export async function getUserById(userId?: string): ActionResponse<User> {
  try {
    if (!userId) {
      return actionError('No user id provided.');
    }

    const userSelect = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    const safeUser = userSchema.safeParse(userSelect);
    if (!safeUser.success) {
      return actionZodError(
        "There's an issue with the user record.",
        safeUser.error,
      );
    }

    return actionSuccess(safeUser.data);
  } catch {
    return actionError('Failed to fetch user from database.');
  }
}

export async function getPublicUserById(
  userId?: string,
): ActionResponse<PublicUser> {
  const session = await auth();

  if(!session?.user?.id) {
    return actionError('No user provided.');
  }

  try {
    const input = userIdSchema.safeParse({ id: userId });
    if (!input.success) {
      return actionZodError('The id input is not valid.', input.error);
    }

    const user = await getUserById(input.data.id);
    if (!user.success) {
      return user;
    }

    const safeUser = userPublicSchema.safeParse(user.data);
    if (!safeUser.success) {
      return actionZodError(
        "There's an issue with the user record.",
        safeUser.error,
      );
    }

    return actionSuccess(safeUser.data);
  } catch {
    return actionError('Failed to fetch user from database.');
  }
}

export async function getUserByEmail(
  email: string | undefined | null,
): ActionResponse<User> {
  if (!email) {
    return actionError('The email input is not valid.');
  }

  try {
    const userSelect = await db
      .select()
      .from(users)
      .where(eq(users.email, email));

    const safeUser = userSchema.safeParse(userSelect[0]);
    if (!safeUser.success) {
      return actionZodError(
        "There's an issue with the user record.",
        safeUser.error,
      );
    }

    return actionSuccess(safeUser.data);
  } catch {
    return actionError('Failed to fetch user from database.');
  }
}

export async function deleteUser(id: string): ActionResponse<PublicUser> {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }
  const role = session.user.role;

  if (role !== 'admin') {
    return actionError('Forbidden.');
  }

  try {
    const deleted = await db.delete(users).where(eq(users.id, id)).returning();

    const safeDeleted = userPublicSchema.safeParse(deleted[0]);
    if (!safeDeleted.success) {
      return actionZodError(
        "There's an issue with the API key record.",
        safeDeleted.error,
      );
    }

    return actionSuccess(safeDeleted.data);
  } catch {
    return actionError('Failed to delete user from database.');
  }
}

export async function getApiKeyById(
  apiKey: string,
): ActionResponse<Omit<ApiKey, 'member_permissions'>> {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }

  const input = apiKeySchema.pick({ id: true }).safeParse({ id: apiKey });
  if (!input.success) {
    return actionZodError('The api key is not valid.', input.error);
  }

  const { id } = input.data;
  try {
    const result = await db.query.apiKeys.findFirst({
      where: and(eq(apiKeys.id, id), eq(apiKeys.user_id, session.user.id)),
    });

    const safe = apiKeySchema
      .omit({ member_permissions: true })
      .safeParse(result);
    if (!safe.success) {
      return actionZodError(
        "There's an issue with the api key record.",
        safe.error,
      );
    }

    return actionSuccess(safe.data);
  } catch {
    return actionError('Failed to fetch user from database.');
  }
}

const apiKeyValidPermissions = apiKeySchema.transform((val) => {
  let permissions = val.permissions;
  const memberPermissions = val.member_permissions;

  if (permissions && memberPermissions) {
    permissions = Object.keys(permissions).reduce((acc, resource) => {
      const keyPermission = permissions![resource];
      const memberPermission = memberPermissions[resource];

      if (!memberPermission) {
        acc[resource] = keyPermission;
      } else {
        acc[resource] = lowestPermission(keyPermission, memberPermission);
      }

      return acc;
    }, {});
  }

  return {
    ...val,
    permissions,
    member_permissions: undefined,
  };
});

export async function getApiKeyByKey(
  apiKey: string,
): ActionResponse<z.infer<typeof apiKeyValidPermissions>> {
  const input = apiKeySchema.pick({ id: true }).safeParse({ id: apiKey });
  if (!input.success) {
    return actionZodError('The api key is not valid.', input.error);
  }

  const { id } = input.data;

  try {
    const permissions = db
      .select({
        id: apiKeys.id,
        user_id: apiKeys.user_id,
        api_resource: sql`jsonb_object_keys
        (
        ${apiKeys.permissions}
        )`.as('api_resource'),
      })
      .from(apiKeys)
      .as('api_resource');

    const result = await db
      .select({
        ...getTableColumns(apiKeys),
        member_permissions: sql`jsonb_object_agg
        (
        ${members.resource},
        ${members.permissions}
        )`,
      })
      .from(apiKeys)
      .leftJoin(permissions, eq(permissions.id, apiKeys.id))
      .leftJoin(
        members,
        and(
          eq(
            sql`${members.resource}
          ::text`,
            permissions.api_resource,
          ),
          eq(members.user_id, apiKeys.user_id),
        ),
      )
      .where(and(eq(apiKeys.key, id), isNotNull(members.id)))
      .groupBy(apiKeys.id)
      .$withCache();

    const safe = apiKeyValidPermissions.array().safeParse(result);
    if (!safe.success) {
      return actionZodError(
        "There's an issue with the api key record.",
        safe.error,
      );
    }
    return actionSuccess(result[0]);
  } catch (error) {
    logger.error(
      'Failed to fetch API key by key',
      error instanceof Error ? error : undefined,
      {
        operation: 'apikey-fetch',
        keyId: id,
      },
    );
    return actionError('Failed to get api key.');
  }
}

export async function upsertApiKey(
  key: NewApiKey,
): ActionResponse<Omit<ApiKey, 'member_permissions'>> {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }
  const input = newApiKeySchema.safeParse(key);
  if (!input.success) {
    return actionZodError('The resources are not valid.', input.error);
  }
  if (input.data.user_id !== session.user.id) {
    return actionError('Forbidden.');
  }

  try {
    const { id, alias, permissions } = input.data;
    const insert = await db
      .insert(apiKeys)
      .values({
        id,
        alias,
        permissions,
        user_id: session.user.id,
      })
      .onConflictDoUpdate({
        target: apiKeys.id,
        set: {
          alias,
          permissions,
        },
        setWhere: eq(apiKeys.user_id, session.user.id),
      })
      .returning();

    const safeKey = apiKeySchema
      .omit({ member_permissions: true })
      .safeParse(insert[0]);
    if (!safeKey.success) {
      return actionZodError(
        "There's an issue with the api key record.",
        safeKey.error,
      );
    }

    return actionSuccess(safeKey.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to insert an API key into the database.');
  }
}

export async function getApiKeys(
  userId?: string,
  omitKey: boolean = true,
): ActionResponse<z.infer<typeof apiKeyPublicSchema>[]> {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }
  const input = userIdSchema.safeParse({ id: userId });
  if (!input.success) {
    return actionZodError('The user id is not valid.', input.error);
  }

  const { id } = input.data;
  if (id !== session.user.id) {
    return actionError('Forbidden.');
  }
  try {
    const select = await db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.user_id, id));

    const safe = z
      .array(omitKey ? apiKeyPublicSchema : apiKeySchema)
      .safeParse(select);

    if (!safe.success) {
      logger.error('Failed to parse API keys from database', undefined, {
        operation: 'apikey-list',
        userId: id,
        validationError: safe.error.message,
      });
      return actionZodError(
        "There's an issue with the api keys records.",
        safe.error,
      );
    }

    return actionSuccess(safe.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to fetch users from database.');
  }
}

export async function getUsers(): ActionResponse<PublicUser[]> {
  try {
    const session = await auth();

    if(!session?.user?.id) {
      return actionError('No user provided.');
    }

    if (!session?.user?.role || session.user.role !== 'admin') {
      return actionError(' User is not admin.');
    }

    const userSelect = await db.select().from(users);
    const safeUsers = z.array(userPublicSchema).safeParse(userSelect);
    if (!safeUsers.success) {
      return actionZodError(
        "There's an issue with the user records.",
        safeUsers.error,
      );
    }
    return actionSuccess(safeUsers.data);
  } catch (error) {
    logger.error(
      'Failed to fetch users from database',
      error instanceof Error ? error : undefined,
      {
        operation: 'user-list',
      },
    );
    return actionError('Failed to fetch users from database.');
  }
}

export async function deleteApiKey(
  id: string,
  userId: string | undefined,
): ActionResponse<PublicApiKey> {
  const session = await auth();
  if (!session?.user?.id) {
    return actionError('No user provided.');
  }
  if (userId !== session.user.id) {
    return actionError('Forbidden.');
  }

  try {
    const deleted = await db
      .delete(apiKeys)
      .where(and(eq(apiKeys.user_id, userId), eq(apiKeys.id, id)))
      .returning();

    const safeDeleted = apiKeyPublicSchema.safeParse(deleted);
    if (!safeDeleted.success) {
      return actionZodError(
        "There's an issue with the API key record.",
        safeDeleted.error,
      );
    }

    return actionSuccess(safeDeleted.data);
  } catch {
    return actionError('Failed to delete key from database.');
  }
}

export async function insertInvite(invite: NewInvite): ActionResponse<Invite> {
  const session = await auth();

  if(!session?.user?.id) {
    return actionError('No user provided.');
  }

  if (!session?.user?.role || session.user.role !== 'admin') {
    return actionError(' User is not admin.');
  }
  const input = newInviteSchema.safeParse(invite);
  if (!input.success) {
    return actionZodError('Failed to parse invite input.', input.error);
  }

  const { email } = input.data;

  const existingUser = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));

  if (existingUser.length > 0) {
    return actionError('User with that email already exists.');
  }

  try {
    const insert = await db.insert(invites).values(input.data).returning();

    const result = inviteSchema.safeParse(insert[0]);
    if (!result.success) {
      return actionZodError('Failed to parse inserted invite.', result.error);
    }

    return actionSuccess(result.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to insert invite into database.');
  }
}

async function removeInvite(key: string): Promise<void> {
  try {
    await db.delete(invites).where(eq(invites.key, key));
  } catch (error) {
    console.error(error);
  }
}

export async function updateUser(user: PublicUser): ActionResponse<PublicUser> {
  const session = await auth();
  if (!session?.user?.id || session.user.id !== user?.id) {
    return actionError('Forbidden.');
  }

  const input = userPublicSchema.pick({ name: true, email: true }).safeParse(user);
  if (!input.success) {
    return actionZodError('Failed to parse profile input.', input.error);
  }

  try {
    const updated = await db
      .update(users)
      .set(input.data)
      .where(eq(users.id, session.user.id))
      .returning();

    const safeUpdated = userPublicSchema.safeParse(updated[0]);
    if (!safeUpdated.success) {
      return actionZodError(
        "There's an issue with the user record.",
        safeUpdated.error,
      );
    }

    return actionSuccess(safeUpdated.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to update user on the database.');
  }
}

export async function updateUserPassword(
  user: UpdatePassword,
): ActionResponse<PublicUser> {
  const session = await auth();
  if (!session?.user?.id || session.user.id !== user?.id) {
    return actionError('Forbidden.');
  }

  const input = updatePasswordSchema.safeParse(user);
  if (!input.success) {
    return actionZodError('Failed to parse password input.', input.error);
  }

  try {
    const existingUser = await getUserById(session.user.id);
    const currentPassword = existingUser.success
      ? existingUser.data.password
      : null;
    if (!currentPassword || !input.data.oldPassword || !input.data.password) {
      return actionError("Cannot update user's password.");
    }

    const passwordMatches = await bcrypt.compare(
      input.data.oldPassword,
      currentPassword,
    );
    if (!passwordMatches) {
      return actionError("Cannot update user's password.");
    }

    const newPassword = await bcrypt.hash(input.data.password, 10);
    const updated = await db
      .update(users)
      .set({
        password: newPassword,
      })
      .where(
        and(eq(users.id, session.user.id), eq(users.password, currentPassword)),
      )
      .returning();

    const safeUpdated = userPublicSchema.safeParse(updated[0]);
    if (!safeUpdated.success) {
      return actionZodError(
        "There's an issue with the user record.",
        safeUpdated.error,
      );
    }

    return actionSuccess(safeUpdated.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to update user password on the database.');
  }
}

export async function updateUserRole(
  user: UpdateRole,
): ActionResponse<PublicUser> {
  const session = await auth();

  if (!session?.user?.id || session.user.role !== 'admin') {
    return actionError('Forbidden.');
  }

  const input = updateRoleSchema.safeParse(user);
  if (!input.success) {
    return actionZodError('Failed to parse user role.', input.error);
  }

  try {
    const updated = await db
      .update(users)
      .set({ role: input.data.role })
      .where(eq(users.id, input.data.id))
      .returning();

    const safeUpdated = userPublicSchema.safeParse(updated[0]);
    if (!safeUpdated.success) {
      return actionZodError(
        "There's an issue with the user record.",
        safeUpdated.error,
      );
    }

    return actionSuccess(safeUpdated.data);
  } catch (error) {
    console.error(error);
    return actionError('Failed to update user role on the database.');
  }
}

export async function getServiceUser(
  issuer: string,
  subject: string,
): ActionResponse<
  NewServiceUserSchema & {
    permissions: ApiPermissions;
  }
> {
  try {
    const user = await db
      .select({
        id: users.id,
        subject: users.subject,
        issuer: users.issuer,
        client_id: users.client_id,
        client_secret: users.client_secret,
        permissions: sql`jsonb_object_agg
      (
      ${members.resource},
      ${members.permissions}
      )`,
      })
      .from(users)
      .where(and(eq(users.issuer, issuer), eq(users.subject, subject)))
      .leftJoin(members, eq(members.user_id, users.id))
      .groupBy(users.id);

    return actionSuccess(user[0]);
  } catch (error) {
    logger.error(
      'Failed to fetch service user',
      error instanceof Error ? error : undefined,
      {
        operation: 'user-service-fetch',
        issuer,
        subject,
      },
    );
    return actionError('Failed to fetch service user on the database.');
  }
}


export async function getUserProjectIds(): ActionResponse<{ id: string }[] | undefined> {
  const session = await auth();

  if (!session?.user) {
    notFound();
  }

  const userId = session.user.id!;
  const isAdmin = session.user.role === 'admin';

  if (isAdmin) {
    return actionSuccess(undefined)
  }

  try {
    const ids: { id: string }[] = await db
      .select({id: membersSchema.resource})
      .from(membersSchema)
      .where(eq(membersSchema.user_id, userId))

    return actionSuccess(ids);

  } catch (error) {
    logger.error('Failed to fetch user project ids');
    return actionError('Failed to fetch user project ids.');
  }
}


export async function getActiveDeployments(userProjectIds: string[]): ActionResponse<number> {
  const session = await auth();

  if (!session?.user) {
    notFound();
  }

  try {
    const activeDeploymentsQuery = db
      .select({count: count()})
      .from(projectComponentConfig)
      .innerJoin(
        environments,
        eq(projectComponentConfig.environment_id, environments.id),
      );

    if (userProjectIds && userProjectIds.length > 0) {
      activeDeploymentsQuery.where(
        and(
          eq(projectComponentConfig.is_active, true),
          inArray(environments.project_id, userProjectIds),
        )
      );
    } else {
      activeDeploymentsQuery.where(eq(projectComponentConfig.is_active, true));
    }

    const [{count: activeDeploymentCount}] = await activeDeploymentsQuery;
    return actionSuccess(activeDeploymentCount);
  } catch(error){
    logger.error("It was not possible to determinate the number of active deployments");
    return actionError("It was not possible to determinate the number of active deployments");
  }

}


export async function getRegisteredUsersCount(): ActionResponse<number | null> {
  const session = await auth();

  if (!session?.user) {
    notFound();
  }

  const isAdmin = session.user.role === 'admin';

  try {

    if (!isAdmin) {
      return actionSuccess(null);
    }
    const [{count: uc}] = await db
      .select({count: count()})
      .from(users);

    return actionSuccess(uc);

  }catch(error) {
    logger.error("Not possible to determinate the number of registered users");
    return actionError("Not possible to determinate the number of registered users");
  }
}
