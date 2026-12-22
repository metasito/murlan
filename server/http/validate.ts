import { z } from "zod";
import type { RequestHandler, Response } from "express";
import type { ParamsDictionary } from "express-serve-static-core";
import { fieldPayloads, payload, type ServerCode } from "../shared/payload.ts";
import { RouteParam, type SchemaRefusal } from "../../shared/httpSchemas.ts";

/** Read by server/http/mount.ts, which refuses a contract schema no layer of the chain validates. */
export const VALIDATES = Symbol("validates");

export type Validates = { [VALIDATES]: { in: "body" | "query"; schema: z.ZodType } };

/** Spelled out because tests/tooling/refusalCodesTested.test.ts reads a refusal's code only as a literal. */
const SCHEMA_REFUSAL_CODE = {
  USERNAME_TOO_SHORT: "USERNAME_TOO_SHORT",
  USERNAME_TOO_LONG: "USERNAME_TOO_LONG",
  USERNAME_INVALID_CHARS: "USERNAME_INVALID_CHARS",
  USERNAME_NOT_ALLOWED: "USERNAME_NOT_ALLOWED",
  EMAIL_INVALID: "EMAIL_INVALID",
  PASSWORD_TOO_SHORT: "PASSWORD_TOO_SHORT",
  PASSWORD_TOO_LONG: "PASSWORD_TOO_LONG",
  PASSWORD_TOO_COMMON: "PASSWORD_TOO_COMMON",
  PASSWORD_MATCHES_USERNAME: "PASSWORD_MATCHES_USERNAME",
} as const satisfies { [C in SchemaRefusal["code"]]: C };

/** Each field's first refusal that the schema names (`refusing()` in shared/httpSchemas.ts). */
function namedRefusals(error: z.ZodError) {
  const fields: Record<string, ReturnType<typeof payload>> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0]);
    const named = (issue as { params?: Partial<SchemaRefusal> }).params;
    if (named?.code && Object.hasOwn(SCHEMA_REFUSAL_CODE, named.code)) fields[field] ??= payload(SCHEMA_REFUSAL_CODE[named.code], named.params);
  }
  return fields;
}

export function validate<S extends z.ZodType>(
  schema: S
): RequestHandler<ParamsDictionary, unknown, z.infer<S>> & Validates {
  const handler: RequestHandler<ParamsDictionary, unknown, z.infer<S>> = (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const fields = namedRefusals(result.error);
      res.status(400).json({
        ...(Object.keys(fields).length > 0 ? fieldPayloads(fields) : payload("INVALID_PAYLOAD")),
        details: z.flattenError(result.error).fieldErrors,
      });
      return;
    }
    req.body = result.data;
    next();
  };
  return Object.assign(handler, { [VALIDATES]: { in: "body" as const, schema } });
}

/** A query the schema refuses answers 400 with `refusal`, the route's own code, and no field detail. */
export function validateQuery<S extends z.ZodType>(schema: S, refusal: ServerCode): RequestHandler & Validates {
  const handler: RequestHandler = (req, res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      res.status(400).json({ ...payload(refusal) });
      return;
    }
    // Express 5's `req.query` is a getter with no setter, so the parsed value is
    // defined over it on the request itself.
    Object.defineProperty(req, "query", { value: result.data, enumerable: true });
    next();
  };
  return Object.assign(handler, { [VALIDATES]: { in: "query" as const, schema } });
}

/** The parsed path segment, or null after having already sent a 400. */
export function readParam(res: Response, raw: unknown): string | null {
  const parsed = RouteParam.safeParse(raw);
  if (!parsed.success) {
    res.status(400).json({ ...payload("INVALID_PARAMETER") });
    return null;
  }
  return parsed.data;
}
