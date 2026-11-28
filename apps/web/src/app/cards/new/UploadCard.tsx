'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi } from '@/lib/form-errors';

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * Web upload of a card's front and back photos. On phones, the file inputs offer the camera
 * directly. Guided capture with spoken directions is in the mobile app.
 */
export function UploadCard() {
  const router = useRouter();
  const [files, setFiles] = useState<{ front?: File; back?: File }>({});
  const [previews, setPreviews] = useState<{ front?: string; back?: string }>({});
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  useEffect(() => () => Object.values(previews).forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  function choose(side: 'front' | 'back') {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      if (!f) return;
      setFiles((cur) => ({ ...cur, [side]: f }));
      setPreviews((cur) => ({ ...cur, [side]: URL.createObjectURL(f) }));
      announce(`${side === 'front' ? 'Front' : 'Back'} photo selected`);
    };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: Record<string, string> = {};
    for (const side of ['front', 'back'] as const) {
      const f = files[side];
      if (!f) fields[side] = `Choose a photo of the ${side} of the card`;
      else if (f.size > MAX_BYTES) fields[side] = 'Photos must be 15 MB or smaller';
    }
    if (Object.keys(fields).length) return setErrors({ fields });
    setPending(true);
    setErrors({});
    const form = new FormData();
    form.append('front', files.front!);
    form.append('back', files.back!);
    try {
      const card = await api.uploadCard(form);
      announce('Uploaded. Identifying your card.');
      router.push(`/cards/${card.id}`);
    } catch (err) {
      setErrors(fromApi(err));
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="stack" aria-labelledby="upload-heading">
      <h1 id="upload-heading">Add a card</h1>
      <p>Upload a clear photo of the front and the back. We’ll identify the card and remove location data from your photos.</p>
      <p className="hint">Tip: lay the card on a plain, dark surface in even light, and avoid glare.</p>
      <ErrorSummary errors={errors} labels={{ front: 'Front photo', back: 'Back photo' }} />
      <div className="upload-grid">
        {(['front', 'back'] as const).map((side) => (
          <div key={side} className="field">
            <label htmlFor={`field-${side}`}>{side === 'front' ? 'Front of the card' : 'Back of the card'}</label>
            {errors.fields?.[side] ? (
              <p id={`${side}-error`} className="field-error">
                <span aria-hidden="true">⚠ </span>
                {errors.fields[side]}
              </p>
            ) : null}
            <input
              id={`field-${side}`}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              onChange={choose(side)}
              aria-invalid={errors.fields?.[side] ? true : undefined}
              aria-describedby={errors.fields?.[side] ? `${side}-error` : undefined}
            />
            {previews[side] ? <img className="preview" src={previews[side]} alt={`Selected ${side} of the card`} /> : null}
          </div>
        ))}
      </div>
      <SubmitButton pending={pending} pendingText="Uploading…">
        Upload and identify
      </SubmitButton>
    </form>
  );
}
