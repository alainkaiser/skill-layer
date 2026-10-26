export class ResolveError extends Error {
  readonly status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = 'ResolveError'
    this.status = status
  }
}
