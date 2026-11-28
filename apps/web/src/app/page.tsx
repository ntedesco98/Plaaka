import Link from 'next/link';
import { Logo } from '@/components/Logo';
import { MobileOnlyNotice } from '@/components/MobileOnlyNotice';

export default function HomePage() {
  return (
    <div className="stack">
      <section className="hero" aria-labelledby="hero-heading">
        <Logo variant="mark" height={72} label={null} />
        <h1 id="hero-heading">See every card at the show.</h1>
        <p className="lede">
          Thousands of cards walk into every card show in binders and cases. Plaaka lets verified attendees search
          them — only at the show, only while it&apos;s on — and message the owner to meet up on the floor.
        </p>
      </section>
      <p className="actions">
        <Link href="/signup" className="button primary">
          Create your free account
        </Link>
        <Link href="/shows" className="button secondary">
          Find card shows
        </Link>
      </p>
      <section aria-labelledby="how-heading">
        <h2 id="how-heading">How it works</h2>
        <ol className="steps">
          <li>Photograph your cards. We identify them for you.</li>
          <li>Find card shows across the USA and Canada and register for free.</li>
          <li>At the show, check in with the app. You&apos;re charged once, only when you arrive.</li>
          <li>Search everyone&apos;s cards, then send an encrypted message to meet up.</li>
        </ol>
      </section>
      <MobileOnlyNotice feature="Show check-in, search and messaging" />
    </div>
  );
}
