import { publicConfig } from '@/config';

/**
 * Show check-in, in-show search and messaging are native-only, because browser
 * geolocation is too easy to spoof (build prompt §2). Web screens for those
 * features render this notice instead.
 */
export function MobileOnlyNotice({ feature }: { feature: string }) {
  return (
    <section className="notice" aria-labelledby="mobile-only-heading">
      <h2 id="mobile-only-heading">{feature}: only in the Plaaka app</h2>
      <p>
        To protect everyone at the show, we verify your location with your phone&apos;s secure location services.
        Browsers can&apos;t do that reliably, so this part of Plaaka is only in the iPhone and Android apps.
      </p>
      <ul className="store-links">
        <li>
          {publicConfig.appStoreUrl ? (
            <a href={publicConfig.appStoreUrl}>Download on the App Store</a>
          ) : (
            <span>App Store link coming soon</span>
          )}
        </li>
        <li>
          {publicConfig.playStoreUrl ? (
            <a href={publicConfig.playStoreUrl}>Get it on Google Play</a>
          ) : (
            <span>Google Play link coming soon</span>
          )}
        </li>
      </ul>
    </section>
  );
}
