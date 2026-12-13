// Kept out of actions.ts: a "use server" file may only export async functions.
export interface AuthState {
  error: string | null;
  fieldErrors: Record<string, string>;
  /** Echoed back so the form keeps what was typed (React resets form fields after an action). */
  values: { name?: string; email?: string };
}

export const initialAuthState: AuthState = { error: null, fieldErrors: {}, values: {} };
