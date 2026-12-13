// Kept out of actions.ts: a "use server" file may only export async functions.
export interface FormState {
  ok: boolean;
  error: string | null;
  message?: string;
}

export const initialFormState: FormState = { ok: false, error: null };
