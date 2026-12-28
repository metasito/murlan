import { useState } from "react";
import { ApiError, serverErrorMessage, serverFieldErrors, unanswered } from "@/lib/apiError";
import { t } from "@/lib/i18n";

type Errors<F extends string> = { form: string | null; fields: Partial<Record<F, string>> };

const TOO_MANY = 429;
const SERVER_DOWN = 500;

/**
 * What a form says went wrong: beside the field when the server names one this form has, and in
 * the form's own notice otherwise, never both. `names` are the request body's keys.
 */
export function useFormErrors<const F extends string>(names: readonly F[]) {
  const [errors, setErrors] = useState<Errors<F>>({ form: null, fields: {} });

  const say = (form: string | null) => setErrors({ form, fields: {} });
  /** Marks every one of `where`, with the sentence under the last. */
  const at = (where: readonly F[], text: string) => {
    const fields: Partial<Record<F, string>> = {};
    where.forEach((name, i) => (fields[name] = i === where.length - 1 ? text : ""));
    setErrors({ form: null, fields });
  };
  /** `where`: the fields a refusal is about when the server refuses what was typed and names none. */
  const refuse = (e: unknown, fallback: string, where?: readonly F[]) => {
    if (unanswered(e)) return say(t("auth.serverSilent"));
    const refused = serverFieldErrors(e);
    const fields: Partial<Record<F, string>> = {};
    for (const name of names) if (refused[name]) fields[name] = refused[name];
    if (Object.keys(fields).length > 0) setErrors({ form: null, fields });
    else if (where && e instanceof ApiError && e.status < SERVER_DOWN && e.status !== TOO_MANY) at(where, serverErrorMessage(e, fallback));
    else say(serverErrorMessage(e, fallback));
  };

  return { ...errors, /** The first field to look at again. */ first: names.find((name) => errors.fields[name] !== undefined), any: errors.form !== null || Object.keys(errors.fields).length > 0, bad: (name: F) => errors.fields[name] !== undefined, say, at, dismiss: () => say(null), refuse };
}
