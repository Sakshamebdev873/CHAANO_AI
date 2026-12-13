import { z } from "zod";

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")).pipe(z.string().max(254));

/** 8+ chars; capped at 128 so hashing stays cheap for hostile input. */
const password = z.string().min(8, "Use at least 8 characters.").max(128, "Use 128 characters or fewer.");

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80),
  email,
  password,
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(128),
});

export type SignupInput = z.output<typeof signupSchema>;
export type LoginInput = z.output<typeof loginSchema>;

/** What the API returns for a user. Never includes the password hash. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
}
