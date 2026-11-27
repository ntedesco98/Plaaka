# Accessibility testing

Target: **WCAG 2.2 AA**, with special attention to blind and low-vision users (build prompt §12).

## Automated (runs in CI)

| Check | Where |
|---|---|
| Colour contrast of every token pairing, light **and** dark (text ≥ 4.5:1, controls and focus ≥ 3:1) | `packages/tokens/src/tokens.test.ts` |
| axe-core WCAG 2.0/2.1/2.2 A+AA rules on rendered web components | `apps/web/src/app/web.test.tsx` |
| Roles, names, states, 44pt touch targets and spoken announcements on mobile | `apps/mobile/src/__tests__/components.test.tsx` |
| `eslint-plugin-jsx-a11y` (strict) on web | `eslint.config.mjs` |

Every new screen adds tests in the same style. Phase 6 adds a full audit.

## Conventions

- Web: real `<button>`, `<a>`, `<input>` and `<label>` elements. Radio groups use `<fieldset>` and `<legend>`. One `<h1>` per page. Skip link to `#main`. `:focus-visible` ring in `--color-focus-ring`. rem units so browser zoom and font size work. Never disable pinch-zoom.
- Mobile: every touchable has `accessibilityRole`, `accessibilityLabel` and `accessibilityState`. Headings use `accessibilityRole="header"`. Minimum 44×44pt. No fixed heights on text (Dynamic Type). Important state changes go through `announce()` in `src/lib/announce.ts`.
- Selected or active state is never shown by colour alone (e.g., the theme switcher shows a ✓ as well as a fill).
- Reduce Motion: web CSS collapses animation under `prefers-reduced-motion`. Mobile animations must check `AccessibilityInfo.isReduceMotionEnabled()`.
- Decorative logos are hidden from assistive tech (`label={null}`). Meaningful ones are named "Plaaka".

## Manual screen-reader script

Run before each phase sign-off. Record device, OS version, screen reader and result.

### iOS — VoiceOver (Settings › Accessibility › VoiceOver)
1. Launch the app. The first focus lands on the header logo, read as "Plaaka, image".
2. Swipe right through the home screen. Expected order: the heading "See every card at the show.", the description, the heading "Appearance", then the radios "System, selected, radio button, 1 of 3", "Light ...", "Dark ...".
3. Double-tap "Dark". VoiceOver announces "Dark theme" and the screen switches to the dark palette.
4. Set Larger Text to the largest accessibility size and relaunch. No text is clipped or overlapping, and the radios wrap.
5. Turn on Reduce Motion. Nothing animates beyond a cross-fade.

### Android — TalkBack
Same steps as iOS. Radios read as "Selected/Not selected, System, radio button". Check font scale 200% under Settings › Display.

### Web — NVDA + Firefox, VoiceOver + Safari, and keyboard only
1. Press Tab once. "Skip to main content" appears and works.
2. Tab to the Theme group. NVDA reads "Theme grouping, System radio button checked 1 of 3". Arrow keys change the selection and the page theme.
3. Every focusable element shows a visible focus ring in light and dark mode.
4. Zoom to 400% at 1280px wide: no horizontal scrolling, and the content reflows.
5. Headings list (NVDA+F7): one h1, then h2s in order.

### Phase 1: sign-up walkthrough

**Web (automated in CI):** `apps/web/e2e/signup-walkthrough.mjs` drives sign-up → email confirmation → sign-in → theme → account deletion **with the keyboard only**, against the real API. It asserts focus placement and live-region announcements at each step, runs axe-core in real Chromium (so colour contrast is included) on every page in light and dark mode, and writes the screen-reader tree to `docs/accessibility/web-signup-walkthrough.md`.

**Mobile (automated):** `apps/mobile/src/__tests__/phase1.test.tsx` audits every control on every sign-up, sign-in and settings step (role, accessible name, 44pt target), and checks the spoken announcements.

**Mobile (manual, VoiceOver and TalkBack). Run on a real device before Phase 1 sign-off:**
1. Home → "Create your free account, button". Double-tap.
2. Swipe through step 1. Expected reading order: "Step 1 of 2", "Create your Plaaka account, heading", "Email, text field", "Username, text field" plus its hint, "Password, secure text field" plus its hint, "Show password, button", "Date of birth", "Birth month / Birth day / Birth year, text field", the "I’m 18 or older … checkbox, not checked", the two "Read the …" buttons, then "Continue, button".
3. Double-tap Continue with everything empty. You hear "There’s a problem. …" listing each error. Each invalid field now reads "Email, error: Enter a valid email address…".
4. Enter a birth year that makes you 17. You hear "You must be 18 or older to use Plaaka", and no account is created.
5. Fill in valid details and continue. Focus moves to "Where do you usually go to card shows?, heading" and you hear "Step 2 of 2: add your location, optional".
6. "Use my current location" triggers the system permission prompt. Allow it, and you hear "Location added. We only keep an approximate area." Deny it, and you hear the alternative.
7. "Skip for now". Focus moves to "Check your email, heading" and you hear "Account created…".
8. Open the email link (on the web), then sign in on the phone: you hear "Signed in as …".
9. Settings → Appearance: the radios read "System, radio button, selected, 1 of 3". Choosing Dark announces "Dark theme saved", and the choice is still there after signing out and back in.
10. Settings → Delete account → "Delete my account…" announces "Confirm account deletion. Enter your password." Confirming announces "Your account has been deleted".
11. Repeat at the largest Dynamic Type / 200% font size. Nothing is clipped, and the birth-date fields wrap.

### Later phases
- Phase 2: spoken camera guidance ("card detected", "move closer", "hold still", "front captured, now flip the card").
- Phase 3: calendar operated entirely by screen reader, plus the list-view alternative.
- Phase 4/5: announcements "You're checked in to [Show]", "You've left the show zone — messaging is paused", payment results, and search result counts.
