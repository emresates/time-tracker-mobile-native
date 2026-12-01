import { z } from 'zod';

// Mirrors backend DataAnnotations (DTOs/Accounts.cs). Messages are translation keys.
const email = z.string().trim().min(1, 'validation.required').max(254, 'validation.tooLong').email('validation.email');
const newPassword = z.string().min(12, 'validation.passwordLength').max(128, 'validation.tooLong');

export const signInSchema = z.object({
  email,
  password: z.string().min(1, 'validation.required').max(128, 'validation.tooLong'),
});

export const signUpSchema = z.object({
  displayName: z.string().trim().min(1, 'validation.required').max(100, 'validation.tooLong'),
  username: z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,40}$/, 'validation.username'),
  email,
  password: newPassword,
});

export const emailSchema = z.object({ email });

export const tokenSchema = z.object({
  token: z.string().trim().min(43, 'validation.token').max(64, 'validation.token'),
});

export const resetPasswordSchema = tokenSchema.extend({ password: newPassword });
/** Same shape as the reset form so one screen can serve both flows. */
export const verifyEmailSchema = tokenSchema.extend({ password: z.string().optional() });

export const changePasswordSchema = z.object({
  password: z.string().min(1, 'validation.required'),
  newPassword,
});

export type SignInValues = z.infer<typeof signInSchema>;
export type SignUpValues = z.infer<typeof signUpSchema>;
