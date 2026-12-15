import { auth } from '@/auth';
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getToken } from 'next-auth/jwt';
import process from 'node:process';
import { parseCliCallback } from '../callback-url';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Authentication failed' }, { status: 401 });
  }

  const secret = process.env.AUTH_SECRET;
  const token = await getToken({
    req,
    secret: secret,
    raw: true,
    secureCookie: process.env.NODE_ENV === 'production',
  });
  const redirectUrl = parseCliCallback(
    (await cookies()).get('cli-callback')?.value,
  );

  if (!redirectUrl) {
    return NextResponse.json(
      { error: 'A loopback callback URL is required' },
      { status: 400 },
    );
  }

  if (token) {
    redirectUrl.searchParams.set('token', token);

    // Delete the cli-callback cookie as it's no longer necessary
    const cookieStore = await cookies();
    cookieStore.delete('cli-callback');

    return NextResponse.redirect(redirectUrl);
  } else {
    // Not Signed in
    return NextResponse.json(
      { error: 'Authentication failed or callback lost' },
      { status: 401 },
    );
  }
}
