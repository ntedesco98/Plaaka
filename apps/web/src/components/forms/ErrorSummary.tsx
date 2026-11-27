'use client';

import { useEffect, useRef } from 'react';

export interface FormErrors {
  /** Message not tied to a field, e.g. "Email or password is incorrect". */
  form?: string;
  fields?: Record<string, string>;
}

const LABELS: Record<string, string> = {};

/**
 * GOV.UK-style error summary: receives focus when errors appear so screen
 * readers announce them, and links to each invalid field.
 */
export function ErrorSummary({ errors, labels = LABELS }: { errors: FormErrors; labels?: Record<string, string> }) {
  const ref = useRef<HTMLDivElement>(null);
  const fieldEntries = Object.entries(errors.fields ?? {});
  const has = !!errors.form || fieldEntries.length > 0;
  useEffect(() => {
    if (has) ref.current?.focus();
  }, [errors, has]);
  if (!has) return null;
  return (
    <div ref={ref} className="error-summary" role="alert" tabIndex={-1} aria-labelledby="error-summary-title">
      <h2 id="error-summary-title">There’s a problem</h2>
      <ul>
        {errors.form ? <li>{errors.form}</li> : null}
        {fieldEntries.map(([k, msg]) => (
          <li key={k}>
            <a href={`#field-${k}`}>{labels[k] ? `${labels[k]}: ${msg}` : msg}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}
