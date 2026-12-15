export function parseCliCallback(value: string | null | undefined): URL | null {
  if (!value) return null;

  const url = URL.parse(value);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password
  ) {
    return null;
  }

  return url;
}
