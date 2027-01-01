let offered = true

/** The desktop never works directly on its own computer; only a server in its container offers itself. */
export function withdrawLocalHost(): void {
  offered = false
}

export function offersLocalHost(): boolean {
  return offered
}
