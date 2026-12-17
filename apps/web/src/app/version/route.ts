/** The build this server runs; an open app built earlier sees a different id and offers the update. */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD_ID ?? '' }, { headers: { 'cache-control': 'no-store' } });
}
