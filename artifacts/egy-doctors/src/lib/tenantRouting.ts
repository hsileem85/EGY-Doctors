/** Slugs are decoded once, never interpreted as additional path segments. */
export function portalPath(pathname: string, basePath = ""): { slug: string; prefix: string } | null {
  const base = basePath.replace(/\/$/, "");
  if (base && pathname !== base && !pathname.startsWith(`${base}/`)) return null;
  const path = base ? pathname.slice(base.length) : pathname;
  const match = /^\/t\/([^/]+)(?:\/|$)/.exec(path);
  if (!match) return null;
  try {
    const slug = decodeURIComponent(match[1]).toLowerCase();
    if (!/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(slug)) return null;
    return { slug, prefix: `/t/${match[1]}` };
  } catch {
    return null;
  }
}

export function selectedTenant(pathname: string, search: string, basePath = ""): string | undefined {
  const portal = portalPath(pathname, basePath);
  const params = new URLSearchParams(search);
  return portal?.slug || params.get("preview_tenant") || params.get("tenant") || undefined;
}