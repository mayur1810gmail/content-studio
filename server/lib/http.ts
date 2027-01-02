import type { NextFunction, Request, RequestHandler, Response } from "express";

/** An error whose message is safe to show the user. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Machine-readable reason the app reacts to (auth, reauth, totp, locked). */
    public code?: string,
  ) {
    super(message);
  }
}

/** Wraps a (possibly async) handler so thrown errors reach the error middleware. */
export const route =
  (fn: (req: Request, res: Response) => unknown): RequestHandler =>
  (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res))
      .catch(next);
  };

export function idParam(req: Request, name = "id"): number {
  const id = Number(req.params[name]);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, `Invalid ${name}.`);
  return id;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json(err.code ? { error: err.message, code: err.code } : { error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Check the server terminal." });
}
