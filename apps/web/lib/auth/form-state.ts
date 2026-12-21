/** Serializable result returned by auth Server Actions to `useActionState`. */
export type FormState =
  | { status: "idle" }
  | {
      status: "error";
      /** i18n key of a form-level message. */
      message?: string;
      messageVars?: Record<string, string | number>;
      /** field → i18n key */
      fieldErrors?: Record<string, string>;
      /** Echo of non-secret values so the form keeps them after a failed submit. */
      values?: Record<string, string>;
    }
  | { status: "success"; message: string; messageVars?: Record<string, string | number> };

export const IDLE: FormState = { status: "idle" };
