/**
 * Where to go after signing in, only if it is a path on this site. Browsers read "/\evil.com" like "//evil.com" and
 * drop tabs and line breaks, so anything with a backslash or control character is refused too.
 */
export function safePath(to: unknown): string {
  return typeof to === "string" && to.length <= 2000 && /^\/(?![/\\])[^\\\u0000-\u001f\u007f]*$/.test(to) ? to : "";
}
