'use client';

export function SubmitButton({ pending, children, pendingText }: { pending: boolean; children: string; pendingText: string }) {
  return (
    <button type="submit" className="button primary" aria-disabled={pending || undefined} disabled={pending}>
      {pending ? pendingText : children}
    </button>
  );
}
