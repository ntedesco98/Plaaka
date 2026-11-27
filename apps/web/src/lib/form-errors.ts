import { ApiError } from '@plaaka/api-client';
import type { z } from '@plaaka/validation';
import type { FormErrors } from '@/components/forms/ErrorSummary';

export function fromZod(error: z.ZodError): FormErrors {
  const fields: Record<string, string> = {};
  for (const i of error.issues) {
    const k = i.path.join('.') || 'form';
    fields[k] ??= i.message;
  }
  return { fields };
}

export function fromApi(e: unknown): FormErrors {
  if (e instanceof ApiError) {
    if (Object.keys(e.fields).length) return { fields: e.fields };
    return { form: e.message };
  }
  return { form: 'Something went wrong. Check your connection and try again.' };
}
