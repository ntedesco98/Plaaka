import { ApiError } from '@plaaka/api-client';
import type { z } from '@plaaka/validation';

export interface FormErrors {
  form?: string;
  fields?: Record<string, string>;
}

export function fromZod(error: z.ZodError): FormErrors {
  const fields: Record<string, string> = {};
  for (const i of error.issues) fields[i.path.join('.') || 'form'] ??= i.message;
  return { fields };
}

export function fromApi(e: unknown): FormErrors {
  if (e instanceof ApiError) return Object.keys(e.fields).length ? { fields: e.fields } : { form: e.message };
  return { form: 'Something went wrong. Check your connection and try again.' };
}
