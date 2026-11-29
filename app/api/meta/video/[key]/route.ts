import { publicPostVideo, videoAnswer } from "@/lib/meta/post-video";

export const dynamic = "force-dynamic";

// Film i inlägg (0.93.0): public, because Instagram and Facebook fetch the film without signing in. Only a post's film, by a random
// key that is made just before the run and removed right after (at most one hour); nothing else about the post or the company is
// shown, and an unknown or expired key is simply not found. Range is answered, as a fetcher may ask for parts.
const HEADERS = { "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'", "Cross-Origin-Resource-Policy": "cross-origin" };

async function answer(request: Request, key: string) {
  const film = await publicPostVideo(key).catch(() => null);
  if (!film) return new Response("Finns inte.", { status: 404, headers: { "Cache-Control": "no-store" } });
  return videoAnswer(film.organizationId, film.videoKey, film.size, request.headers.get("range"), HEADERS);
}

export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  return answer(request, (await params).key);
}

export async function HEAD(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const response = await answer(request, (await params).key);
  await response.body?.cancel().catch(() => undefined);
  return new Response(null, { status: response.status, headers: response.headers });
}
