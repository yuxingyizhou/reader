/** EPUB 版本、邀请和缓存标识统一使用小写的 SHA-256 十六进制字符串。 */
export async function sha256Hex(value: BufferSource | string): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}
