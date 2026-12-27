const DEFAULT_RING_TIMEOUT_SECONDS = 30;

export function ringTimeoutMs() {
  const seconds = Number.parseInt(process.env.CALL_RING_TIMEOUT_SECONDS || '', 10);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_RING_TIMEOUT_SECONDS) * 1000;
}

export function ringExpiresAt(createdAt: Date) {
  return createdAt.getTime() + ringTimeoutMs();
}

export function ringCutoff(now = Date.now()) {
  return new Date(now - ringTimeoutMs());
}
