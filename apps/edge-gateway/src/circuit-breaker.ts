export interface CircuitBreakerOptions {
  failureThreshold: number;
  cooldownMs: number;
}

export type CircuitState = "closed" | "open" | "half-open";

/**
 * Injected per-gateway instance (never request-scoped module mutable state).
 */
export class CircuitBreaker {
  readonly #failureThreshold: number;
  readonly #cooldownMs: number;
  #failures = 0;
  #openedAtMs: number | null = null;
  #state: CircuitState = "closed";

  constructor(options: CircuitBreakerOptions) {
    this.#failureThreshold = Math.max(1, options.failureThreshold);
    this.#cooldownMs = Math.max(100, options.cooldownMs);
  }

  get state(): CircuitState {
    if (this.#state === "open" && this.#openedAtMs !== null) {
      if (Date.now() - this.#openedAtMs >= this.#cooldownMs) {
        this.#state = "half-open";
      }
    }
    return this.#state;
  }

  canExecute(): boolean {
    return this.state !== "open";
  }

  recordSuccess(): void {
    this.#failures = 0;
    this.#openedAtMs = null;
    this.#state = "closed";
  }

  recordFailure(): void {
    this.#failures += 1;
    if (this.#state === "half-open" || this.#failures >= this.#failureThreshold) {
      this.#state = "open";
      this.#openedAtMs = Date.now();
    }
  }
}
