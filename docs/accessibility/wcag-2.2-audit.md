# WCAG 2.2 AA audit (Phase 6)

Date: 2026-11-28. Scope: the web app (every page) and the native app (every screen), signed out and signed in, light and dark.

## How it was tested

| Layer | Tool | Result |
|---|---|---|
| Web, every page | `apps/web/e2e/site-audit.mjs`: axe-core WCAG 2.0/2.1/2.2 A+AA (contrast included), plus custom checks for 1.4.10, 2.4.7, 2.4.11, 2.5.8, 3.2.6, 3.3.8, 1.3.5, 2.4.2, 3.1.1. 32 page variants × 2 themes = **64 page states** | ✅ 64/64 pass (`docs/accessibility/web-audit.md`) |
| Web flows | Keyboard-only walkthroughs with axe at each step: sign-up (36 checks), show calendar (17), portfolio (16) | ✅ all pass |
| Web components | jsdom + axe unit tests (48 web tests) | ✅ |
| Native screens | RNTL + the a11y audit helper (labels, roles, states, 44 pt targets) on every screen: 46 mobile tests | ✅ |
| Design tokens | Contrast tests for every text/background pair in both themes (45 tests) | ✅ |
| Real assistive tech | Manual scripts in `docs/accessibility-testing.md` (VoiceOver, TalkBack, NVDA, VoiceOver for Mac) | ⏳ **Needs real devices and, ideally, blind testers before launch** |

## Problems found and fixed in this audit

| SC | Problem | Fix |
|---|---|---|
| 1.4.10 Reflow | At 320 CSS px the header (theme switcher) overflowed to 354 px, so every page scrolled sideways. | The theme switcher wraps, and the legend stacks on narrow screens. |
| 2.5.8 Target Size (new in 2.2) | Section links in the Privacy and Terms contents were under 24 px tall. | 28 px minimum height. |
| 3.2.6 Consistent Help (new in 2.2) | There was no help mechanism. | "Help & contact" in the footer of every web page, and in Settings in the app. |
| 2.2.2 / CLS (related to 1.3.2 and 2.4.3) | The page jumped when the session loaded: header links appeared late (CLS 0.25 on every page). | Space is reserved for the header links and the calendar's location bar. CLS is 0.000 on most pages and under 0.1 on the calendar. |

## WCAG 2.2 new success criteria (AA)

| SC | Status | Notes |
|---|---|---|
| 2.4.11 Focus Not Obscured (Minimum) | ✅ | No sticky headers. The audit checks that the focused element is the top element at its centre. |
| 2.5.7 Dragging Movements | ✅ | No drag interactions. The week is changed with buttons, or with swipe up/down on an adjustable control on mobile. |
| 2.5.8 Target Size (Minimum) | ✅ | 24 px on the web (44 px touch targets for most controls), 44 pt in the app. |
| 3.2.6 Consistent Help | ✅ | Fixed in this audit. |
| 3.3.7 Redundant Entry | ✅ | Registration reuses portfolio data. The checkout pre-selects the show the app sent. Nothing is asked twice in a flow. |
| 3.3.8 Accessible Authentication (Minimum) | ✅ | Email and password with paste and password managers allowed (`autocomplete`), show-password toggle, no CAPTCHA or puzzle. App Attest and Play Integrity are invisible to the user. |

## Other criteria worth noting

| SC | Notes |
|---|---|
| 1.1.1 | Card photos have generated descriptions. Show logos are labelled. Decorative placeholders are hidden. |
| 1.3.1 / 4.1.2 | Day headings, radiogroups, adjustable week control, switches named after the card, live regions. |
| 1.4.1 | The vendor badge, status and errors always include text or an icon, never color alone. |
| 1.4.3 / 1.4.11 | Token contrast tests in both themes. axe found no contrast issues on any page. |
| 1.4.4 / 1.4.12 | 200% zoom and text spacing: layouts are fluid. Dynamic Type is supported in the app (manual check pending on devices). |
| 2.2.1 | No time limits for users. Handoff links expire in 2 minutes, but the app simply makes a new one. |
| 2.3.3 / Reduce Motion | Motion is limited to cross-fades and disabled under `prefers-reduced-motion`. |
| 4.1.3 | Announcements: check-in, zone changes, payments, search result counts, sent and received messages. |

## Open before launch

1. **Manual testing with VoiceOver and TalkBack on real devices**, following the per-phase scripts. Automated tests cover structure and labels, not the full experience.
2. Usability sessions with blind and low-vision card collectors (recommended: 3–5 people).
3. Re-run `site-audit.mjs` against production after deploy. CI runs it on every push.
