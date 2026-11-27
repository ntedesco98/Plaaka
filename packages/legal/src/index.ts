/**
 * Privacy Policy and Terms of Service: DRAFTS (build prompt §16).
 * Rendered by both the web app and the mobile app from this one source.
 * Bump the version whenever the text changes; the API records which Terms
 * version each user accepted.
 */
export interface LegalSection {
  id: string;
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalDocument {
  slug: 'privacy' | 'terms';
  title: string;
  version: string;
  lastUpdated: string;
  draftNotice: string;
  sections: LegalSection[];
}

export const DRAFT_NOTICE = 'DRAFT — requires review by a lawyer before launch.';
export const TERMS_VERSION = '2026-11-27-draft';
export const PRIVACY_VERSION = '2026-11-27-draft';
export const MINIMUM_AGE = 18;
export const SUPPORT_EMAIL_PLACEHOLDER = '[support email]';

export const privacyPolicy: LegalDocument = {
  slug: 'privacy',
  title: 'Privacy Policy',
  version: PRIVACY_VERSION,
  lastUpdated: 'November 27, 2026',
  draftNotice: DRAFT_NOTICE,
  sections: [
    {
      id: 'who',
      heading: 'Who we are',
      paragraphs: [
        'Plaaka ("we", "us") runs the Plaaka website and mobile apps, which let people at trading card shows in the United States and Canada see and message each other about cards. This policy explains what personal information we collect, why, how long we keep it, and your rights. Contact: ' +
          SUPPORT_EMAIL_PLACEHOLDER +
          '. [Legal entity name and address to be added.]',
      ],
    },
    {
      id: 'collect',
      heading: 'What we collect',
      paragraphs: ['We collect only what we need to run Plaaka:'],
      bullets: [
        'Account details: email address, username, a password (stored only as a one-way argon2id hash), and confirmation that you are 18 or older. We check your date of birth at sign-up and do not store it.',
        'Optional home location: a city, ZIP or postal code, or an approximate point (rounded to about 1 km) if you choose "Use my current location". We use it only to suggest nearby card shows. You can change or remove it at any time.',
        'Card portfolio: photos of the fronts and backs of your cards and the details identified from them. We remove all embedded photo metadata (EXIF), including GPS location, before storing images.',
        'Show activity: shows you register for, which cards you make visible at each show, and vendor table numbers you enter.',
        'Show check-in location: when you check in at a show in the mobile app, we verify on our servers that your device is inside the show area. We delete the raw location readings after verification and keep only the result (for example, "verified inside the show area on Saturday").',
        'Messages: messages are end-to-end encrypted. We store only encrypted content we cannot read, and delete it when the show ends.',
        'Payments: our payment processor (Stripe) or Apple or Google handles your card details. We never see or store full card numbers.',
        'Security data: IP address, device attestation results, and security logs, used to protect accounts and prevent fraud and scraping.',
      ],
    },
    {
      id: 'location',
      heading: 'Location data',
      paragraphs: [
        'Location is never shared with other users. Other attendees can see that you are at the same show, never where you are.',
        'Check-in uses your precise location only while the app is open at a show, to confirm you are inside the show area and, while you stay, to keep messaging unlocked. Raw readings are deleted right after each check. Verification results are kept for 30 days after the show for fraud prevention and payment disputes, then deleted.',
        'Your optional home location is kept until you change or remove it, or delete your account.',
      ],
    },
    {
      id: 'use',
      heading: 'How we use information',
      paragraphs: [],
      bullets: [
        'To provide Plaaka: your account, portfolio, show calendar, check-in, in-show search and messaging.',
        'To identify your cards: card images are sent from our servers to an AI service provider for recognition. Providers process images on our behalf and may not use them to train their models.',
        'To charge the show fee once per show, only after your entry is verified.',
        'To keep Plaaka safe: preventing fraud, spoofed locations, scraping and abuse, and enforcing our Terms.',
        'To send service emails: verification, password resets, receipts, and changes to shows you registered for.',
      ],
    },
    {
      id: 'sharing',
      heading: 'Who we share information with',
      paragraphs: [
        'We do not sell or rent personal information and we do not share it for cross-context behavioural advertising. We share information only with service providers who process it for us under contract (hosting, email delivery, payment processing, AI card recognition, mapping), when required by law, or to protect the safety of our users.',
        'Other attendees at a live show can see your username, vendor badge and table number (if you added them), and the cards you chose to make visible for that show, including your photos, grading details, condition notes and asking prices.',
      ],
    },
    {
      id: 'retention',
      heading: 'How long we keep information',
      paragraphs: [],
      bullets: [
        'Account and portfolio: until you delete them or your account.',
        'Messages: permanently deleted when the show they belong to ends.',
        'Raw check-in location readings: deleted immediately after verification.',
        'Payment records: kept as long as tax and accounting law requires (typically 7 years). These records are kept without your portfolio or messages.',
        'Security and audit logs: up to 1 year. After account deletion they are kept only with an anonymous account identifier.',
      ],
    },
    {
      id: 'deletion',
      heading: 'Deleting your account',
      paragraphs: [
        'You can delete your account at any time in Settings, in the app or on the website. Deletion immediately and permanently removes your account, portfolio, card images and messages. Records we must keep by law, such as payment records, are retained without your profile.',
      ],
    },
    {
      id: 'rights',
      heading: 'Your rights',
      paragraphs: [
        'Depending on where you live, you may have the right to access, correct, delete or port your personal information, and to opt out of its sale or sharing (which we do not do). Contact ' +
          SUPPORT_EMAIL_PLACEHOLDER +
          ' to exercise these rights. We will not discriminate against you for exercising them.',
      ],
      bullets: [
        'California (CCPA/CPRA) and other US state privacy laws: this policy describes the categories of personal information collected, their sources and purposes, and our retention periods. You may use an authorized agent.',
        'Canada (PIPEDA): you may access and correct your information, withdraw consent (which may limit the service), and complain to the Office of the Privacy Commissioner of Canada.',
        'Quebec (Law 25): our person in charge of the protection of personal information is [name/title to be designated], reachable at ' +
          SUPPORT_EMAIL_PLACEHOLDER +
          '. Location features are off until you turn them on. Some data is processed outside Quebec by our service providers, with protections assessed under Law 25.',
      ],
    },
    {
      id: 'security',
      heading: 'Security',
      paragraphs: [
        'We use HTTPS everywhere, encryption at rest where supported, end-to-end encrypted messaging, hashed passwords, and least-privilege access. No system is perfectly secure. We will notify you and regulators of breaches as the law requires.',
      ],
    },
    {
      id: 'age',
      heading: 'Age requirement',
      paragraphs: [`Plaaka is only for people ${MINIMUM_AGE} or older. We do not knowingly collect information from anyone younger.`],
    },
    {
      id: 'changes',
      heading: 'Changes to this policy',
      paragraphs: ['If we make material changes, we will notify you by email or in the app before they take effect.'],
    },
  ],
};

export const termsOfService: LegalDocument = {
  slug: 'terms',
  title: 'Terms of Service',
  version: TERMS_VERSION,
  lastUpdated: 'November 27, 2026',
  draftNotice: DRAFT_NOTICE,
  sections: [
    {
      id: 'agreement',
      heading: 'Agreement',
      paragraphs: [
        'By creating a Plaaka account you agree to these Terms and our Privacy Policy. Plaaka is available in the United States and Canada.',
      ],
    },
    {
      id: 'eligibility',
      heading: 'You must be 18 or older',
      paragraphs: [
        `You must be at least ${MINIMUM_AGE} years old to use Plaaka. By creating an account you confirm that you are. We may close accounts that do not meet this requirement.`,
      ],
    },
    {
      id: 'account',
      heading: 'Your account',
      paragraphs: [
        'Keep your password secure and your email address current. You are responsible for activity on your account. One person, one account.',
      ],
    },
    {
      id: 'how',
      heading: 'How Plaaka works',
      paragraphs: [
        'You can register for card shows for free. Other attendees can see your visible cards only while a show is live, and only after both you and they have been verified inside the show area. Before a show starts, attendees see only how many people are registered.',
        'When a show ends, it closes permanently in Plaaka: it cannot be re-entered, inventories are hidden again, and all chats for that show are permanently deleted.',
      ],
    },
    {
      id: 'payment',
      heading: 'Show fee and payment',
      paragraphs: [
        'Each show has a one-time fee, shown on the show’s page before you register, plus applicable taxes. It is charged in US dollars for shows in the United States and Canadian dollars for shows in Canada.',
      ],
      bullets: [
        'You are charged only after your entry into the show area is verified. If you never enter, you are never charged.',
        'You are charged at most once per show. That one charge covers every day of a multi-day show; you still need to verify your location each day.',
        'If you pre-purchase a pass on our website, the saved payment method is charged automatically when your entry is first verified. If the charge fails, access stays locked until payment succeeds.',
        'Passes bought through the App Store or Google Play are also subject to Apple’s or Google’s terms, and refunds for them are handled by Apple or Google.',
        'Because charges happen only on verified entry, cancelled or postponed shows need no refund. Other refund requests: ' +
          SUPPORT_EMAIL_PLACEHOLDER +
          '.',
      ],
    },
    {
      id: 'messages',
      heading: 'Messages',
      paragraphs: [
        'Messages are end-to-end encrypted, available only while you are verified at the show, and permanently deleted when the show ends. If you report a message, you choose which decrypted messages to send us.',
      ],
    },
    {
      id: 'meetups',
      heading: 'In-person meetups are at your own risk',
      paragraphs: [
        'Plaaka helps attendees find each other. We are not a party to any trade or sale, we do not verify cards, their authenticity, grading or condition, and we do not handle payments between users. You meet other users at your own risk.',
      ],
      bullets: [
        'Meet only in public areas of the show floor, never in parking lots or outside the venue.',
        'Inspect cards before handing over payment.',
        'Follow the show organizer’s rules.',
      ],
    },
    {
      id: 'vendors',
      heading: 'Vendors',
      paragraphs: [
        'If you mark yourself as a vendor, you are responsible for an accurate table number, following the show organizer’s rules and any vendor agreements, collecting and paying any taxes on your sales, and complying with consumer protection laws. Vendors pay the same show fee and follow the same rules as everyone else.',
      ],
    },
    {
      id: 'prohibited',
      heading: 'Prohibited behaviour',
      paragraphs: ['You may not:'],
      bullets: [
        'List counterfeit, stolen, or misrepresented cards, or upload images you do not have the right to use.',
        'Harass, threaten, scam, or defraud anyone.',
        'Spoof your location, tamper with the apps, or bypass check-in or payment.',
        'Scrape, crawl, copy or bulk-download data from Plaaka, or reverse engineer our services.',
        'Use Plaaka if you are under 18 or have been banned.',
      ],
    },
    {
      id: 'content',
      heading: 'Your content and our right to remove it',
      paragraphs: [
        'You keep ownership of your photos and listings. You give us a licence to store, process and display them to operate Plaaka. We may remove content or suspend or ban accounts that break these Terms, with or without notice.',
      ],
    },
    {
      id: 'shows',
      heading: 'Show information',
      paragraphs: [
        'Show listings are collected from public sources and may be wrong or change. Always confirm with the organizer. To request a correction or removal, use the link on the show’s page.',
      ],
    },
    {
      id: 'disclaimers',
      heading: 'Disclaimers and limits of liability',
      paragraphs: [
        'Plaaka is provided "as is". To the extent the law allows, we are not liable for indirect or consequential damages, or for losses arising from transactions or meetups between users. Our total liability is limited to the fees you paid us in the 12 months before the claim. Nothing here limits rights you have under consumer protection laws that cannot be waived, including in Quebec.',
      ],
    },
    {
      id: 'termination',
      heading: 'Ending your account',
      paragraphs: ['You can delete your account at any time in Settings. We may suspend or end accounts that violate these Terms.'],
    },
    {
      id: 'law',
      heading: 'Governing law and changes',
      paragraphs: [
        '[Governing law and dispute resolution to be determined by counsel. Canadian and Quebec consumers keep the protections of their local laws.] If we make material changes to these Terms, we will notify you before they take effect.',
      ],
    },
  ],
};

export const legalDocuments = { privacy: privacyPolicy, terms: termsOfService } as const;
