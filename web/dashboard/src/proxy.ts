import { auth } from '@/auth';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export const config = {
  matcher: [
    '/((?!(?:api|public|_next/static|_next/image)(?:/|$)|auth/(?:signin|signup)/?$).*)',
  ],
};

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isRead = request.method === 'GET' || request.method === 'HEAD';

  if (
    isRead &&
    (pathname === '/hero-image.png' || pathname === '/favicon.ico')
  ) {
    return NextResponse.next();
  }

  const session = await auth();
  if (!session?.user?.id) {
    if (!isRead) {
      return new NextResponse(null, { status: 401 });
    }
    return NextResponse.redirect(new URL('/auth/signin', request.url));
  }
}
