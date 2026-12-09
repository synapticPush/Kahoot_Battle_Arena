import { z } from 'zod';

export const UserRoleSchema = z.enum(['HOST', 'ADMIN']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserPublicSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  role: UserRoleSchema,
});
export type UserPublic = z.infer<typeof UserPublicSchema>;

export const RegisterRequestSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  email: z.string().trim().email('Valid email is required').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserDataSchema = z.object({
  user: UserPublicSchema,
  token: z.string().optional(),
});
export type AuthUserData = z.infer<typeof AuthUserDataSchema>;

export const LogoutDataSchema = z.object({
  loggedOut: z.literal(true),
});
export type LogoutData = z.infer<typeof LogoutDataSchema>;
