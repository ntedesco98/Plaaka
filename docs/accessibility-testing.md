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

### Phase 2: card capture and portfolio

**Automated:**
- `packages/card-vision`: frame analysis and the guidance engine. Each situation maps to the right phrase ("Card detected", "Move closer", "Move back a little", "Move the camera left/right", "Glare on the card. Tilt it slightly", "Hold steady…", "Hold still"). Auto-capture happens only after several steady, well-framed samples, and phrases are not repeated every frame.
- `apps/mobile/src/__tests__/phase2.test.tsx`: the capture controller's full spoken sequence (detected → corrections → front captured, "now flip the card" → back captured), the manual shutter, and the completion form, portfolio and detail screens. Covers the screen-reader audit, announcements, and missing fields shown first.
- `apps/web/e2e/portfolio-walkthrough.mjs` (CI): upload → completion form → keyboard completion → identified → portfolio, with axe on every screen. Also verifies the stored images have no EXIF/GPS.

**Manual (VoiceOver and TalkBack, real device, real cards). Run before Phase 2 sign-off:**
1. My cards → "Add a card". Allow the camera. The camera preview is hidden from the screen reader; the panel reads "Front of the card, heading".
2. Point at a card on a table. You hear "Card detected", then corrections. Move until you hear "Hold still". The photo is taken automatically, then you hear "Front captured, now flip the card".
3. Flip the card. Repeat until you hear "Back captured", then "Uploading your card…".
4. On the card screen you hear "Identifying your card…", then either "Card identified: …" or "We need a few details to identify this card".
5. With VoiceOver **off**, the same phrases are spoken by text-to-speech. The "Spoken guidance" switch turns that off.
6. Glare: shine a lamp on a holo card. You should hear the glare phrase, and no auto-capture until it's gone.
7. "Take front photo" always works as a manual shutter. "Choose from photo library" asks for the front, then the back.
8. Completion form: missing fields come first with the hint "Needed to identify this card". "Is it one of these?" buttons fill the fields. Saving announces the result.
9. Portfolio: each card reads as its full description (e.g. "2018 Topps Chrome Shohei Ohtani #150 Refractor, PSA 10, asking $450"), plus ", Needs details" when incomplete. Filters announce the new result count.

### Phase 3: show calendar

**Automated:**
- `apps/web/e2e/shows-walkthrough.mjs` (CI, real API with DEMO data). **Keyboard only:** next week (announced, e.g. "Dec 6–12, 2026: 2 shows"), seven day headings, nearest-first order, switching to list view with arrow keys, opening a show, the map on request, and Back returning to the same week and view. axe passes on every screen in light and dark. Signed out, only major shows appear. Accessibility tree: `docs/accessibility/web-shows-walkthrough.md`.
- `apps/mobile/src/__tests__/phase3.test.tsx`: days are headings; each show is one button with a full spoken description; the week title is **adjustable** (VoiceOver/TalkBack swipe up/down changes the week and announces it); list view.

**Manual (real devices):**
1. **VoiceOver/TalkBack:** Card shows → swipe to "Week of Nov 29 – Dec 5, 2026, adjustable". Swipe up and you hear the new week and its show count. Use the rotor or headings to jump between days. Each show reads as name, status, hours, city, distance.
2. Double-tap a show. The detail screen reads the logo name, dates and hours "local to the show", venue, price, attendee count and the register state. "Open in Maps" opens the maps app.
3. **Web with NVDA and VoiceOver:** the headings list shows "Card shows", the week (h2), then seven days (h3). The view radio group reads "View, Calendar, radio, checked". The week buttons say which week they go to.
4. At 200% font size and 400% zoom, the seven-day grid becomes a single column without horizontal scrolling.

### Phase 4: registration and check-in

**Automated:**
- `apps/web/src/app/shows/shows.test.tsx`: the signed-out state offers "Sign in to register". In the register form, cards marked for trade are pre-checked, and the vendor table number is required and linked to its error. After registering, the heading "You’re registered" takes focus. axe passes.
- `apps/mobile/src/__tests__/phase4.test.tsx`: cards are switches named after the card. Registering announces "You’re registered for [Show]". Check-in announces "You’re checked in to [Show]…", rejections are announced and shown as an alert, and payment-required offers "Unlock show for $X". Presence announces "You’ve left the show zone. Messaging is paused." and "You’re back in the show zone. Messaging is on." once per change.

**Manual (real devices, at a test venue or with a simulated location in Xcode / the Android emulator):**
1. Register for a show. Each card switch reads its card name and on/off. Turn on "I have a table at this show" and leave the table number empty. "Enter your table number" should be announced.
2. Outside the zone, tap Check in. You should hear "You’re not at the show yet… about N meters from the show area."
3. Move inside. You should hear "You’re checked in to [Show]". Walk out and wait about 3 minutes. You should hear "You’ve left the show zone. Messaging is paused." Walk back in and you should hear the "back in the show zone" message.
4. Turn on a mock-location app (Android developer options). Check-in must be refused with a spoken reason.
5. **Web:** With a screen reader, the consent text is read before the "Save card" button. Stripe's card fields are labelled in its iframe.

### Phase 5: in-show search and messaging

**Automated (`apps/mobile/src/__tests__/phase5.test.tsx`):**
- Search announces "N listings found". Each merged listing is one button read as name, title, how many attendees have it, vendor count and lowest price. Filters are radios and switches with labels.
- On the owners screen, the vendor badge is read as "Vendor, table B12": it is text plus a star, never color alone. Photos have alt text. "Message [username]" opens the chat.
- In chat, incoming messages are announced as "[username]: [text]". Each message is one element read as "[sender], [time]: [text]". Out of the zone, a read-only alert is shown and Send and Propose a meetup are disabled. Meetup proposals include the safety tip in the spoken label. Form errors are announced.
- The a11y audit (labels, roles, 44 pt targets) passes on the search, owners and chat screens.

**Manual (real devices, two test accounts at a test venue):**
1. With VoiceOver/TalkBack, check in on both phones. On phone A, Search, type a name, then Search. You should hear "N listings found". Swipe through the results.
2. Open a listing and swipe to the vendor badge, the photos ("Front of …'s card: …") and "Message …". Double-tap Message.
3. Send a message from A. On B (chat open), you should hear "A: …".
4. On A, choose Propose a meetup. The safety tip is read before the fields, and an empty time gives "Enter a time like 3:30 PM".
5. Walk A out of the zone, or simulate it. Within about 3 minutes you should hear "You've left the show zone. Messaging is paused." The chat shows a read-only alert, and Send is dimmed and reads as disabled.
6. At 200% font size, message bubbles wrap without clipping, and the filters stack vertically.

### Later phases
- Phase 6: full audit with real devices and assistive-tech users.
