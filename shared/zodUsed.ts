// Named one by one so the web bundle drops the rest of `zod/mini`: `* as z` of the package keeps all of it.
export {
  array, boolean, config, custom, discriminatedUnion, enum, int, length, literal, looseObject, minimum, minLength,
  nonnegative, nullable, number, object, optional, record, refine, string, superRefine, union,
} from "zod/mini";
export type { infer, input } from "zod/mini";
