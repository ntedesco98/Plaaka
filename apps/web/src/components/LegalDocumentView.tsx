import type { LegalDocument } from '@plaaka/legal';

export function LegalDocumentView({ doc }: { doc: LegalDocument }) {
  return (
    <article className="legal stack" aria-labelledby="legal-title">
      <p className="draft-banner" role="note">
        <strong>{doc.draftNotice}</strong>
      </p>
      <h1 id="legal-title">{doc.title}</h1>
      <p className="hint">Last updated {doc.lastUpdated} · Version {doc.version}</p>
      <nav aria-label="Sections">
        <ol>
          {doc.sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`}>{s.heading}</a>
            </li>
          ))}
        </ol>
      </nav>
      {doc.sections.map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`}>
          <h2 id={`${s.id}-h`}>{s.heading}</h2>
          {s.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          {s.bullets ? (
            <ul>
              {s.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </article>
  );
}
