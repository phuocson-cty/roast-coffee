/** ROASTD_SOCKET, else a named pipe on Windows (development) or the systemd runtime dir on Linux. */
export function defaultSocketPath(): string {
  if (process.env.ROASTD_SOCKET) return process.env.ROASTD_SOCKET;
  return process.platform === 'win32' ? '\\\\.\\pipe\\roastd' : '/run/roastd/roastd.sock';
}

/** One-line explanation of why connecting to the roastd socket failed. */
export function describeConnectError(err: unknown, path: string): string {
  const code = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  if (code === 'ENOENT' || code === 'ECONNREFUSED') return `roastd is not running (socket ${path})`;
  if (code === 'EACCES' || code === 'EPERM') {
    return `permission denied on ${path}: add your user to the roastd group (sudo usermod -aG roastd $USER, then log in again)`;
  }
  if (message.startsWith('PROTOCOL_VERSION')) return `roastd and this CLI are different versions: ${message}`;
  return `cannot reach roastd at ${path}: ${message}`;
}
