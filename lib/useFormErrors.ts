import { useState } from "react";
import { serverErrorMessage, serverFieldErrors } from "@/lib/apiError";

type Errors<F extends string> = { form: string | null; fields: Partial<Record<F, string>> };

/**
 * What a form says went wrong: beside the field when the server names one this form has, and in
 * the form's own notice otherwise, never both. `names` are the request body's keys.
 */
export function useFormErrors<const F extends string>(names: readonly F[]) {
  const [errors, setErrors] = useState<Errors<F>>({ form: null, fields: {} });

  const say = (form: string | null) => setErrors({ form, fields: {} });
  const refuse = (e: unknown, fallback: string) => {
    const refused = serverFieldErrors(e);
    const fields: Partial<Record<F, string>> = {};
    for (const name of names) if (refused[name]) fields[name] = refused[name];
    if (Object.keys(fields).length > 0) setErrors({ form: null, fields });
    else say(serverErrorMessage(e, fallback));
  };

  return { ...errors, say, dismiss: () => say(null), refuse };
}
