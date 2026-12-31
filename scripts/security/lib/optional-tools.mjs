import { spawnSync } from 'node:child_process';

export function hasBinary(name) {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(cmd, [name], { stdio: 'ignore', timeout: 5000 });
  return res.status === 0;
}

export function runCommand(bin, args = [], opts = {}) {
  const timeout = opts.timeout ?? 60_000;
  const maxBuffer = opts.maxBuffer ?? 16 * 1024 * 1024;
  try {
    const res = spawnSync(bin, args, {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      encoding: 'utf8',
      timeout,
      maxBuffer
    });
    return {
      available: true,
      exitCode: res.status ?? (res.error ? -1 : 0),
      stdout: res.stdout ?? '',
      stderr: res.stderr ?? '',
      error: res.error ? res.error.message : null,
      timedOut: res.error?.code === 'ETIMEDOUT'
    };
  } catch (err) {
    return {
      available: false,
      exitCode: -1,
      stdout: '',
      stderr: '',
      error: err instanceof Error ? err.message : String(err),
      timedOut: false
    };
  }
}

export function runOptionalCommand(bin, args = [], opts = {}) {
  if (!hasBinary(bin)) {
    return {
      available: false,
      status: 'skipped',
      reason: `${bin} not installed on PATH`,
      exitCode: null,
      stdout: '',
      stderr: ''
    };
  }
  const res = runCommand(bin, args, opts);
  return {
    available: res.available,
    status: res.timedOut ? 'timeout' : 'ran',
    reason: res.error || undefined,
    exitCode: res.exitCode,
    stdout: res.stdout,
    stderr: res.stderr
  };
}
