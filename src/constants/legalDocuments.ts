export type LegalDocumentType = 'privacy' | 'terms';

type LegalDocumentSection = {
  heading: string;
  paragraphs: string[];
};

type LegalDocument = {
  title: string;
  updatedAt: string;
  sections: LegalDocumentSection[];
};

export const LEGAL_DOCUMENTS: Record<LegalDocumentType, LegalDocument> = {
  privacy: {
    title: 'Privacy Policy',
    updatedAt: 'March 3, 2026',
    sections: [
      {
        heading: 'What We Collect',
        paragraphs: [
          'We collect account data (such as email and auth identifiers), app content you create (tasks, reminders, reflections, and AI interactions), subscription entitlement metadata, and limited technical data needed for security and reliability.',
          'We do not sell your personal information.',
        ],
      },
      {
        heading: 'How We Use Data',
        paragraphs: [
          'We use your data to run core app features, sync your account data, process subscriptions, provide AI features, prevent abuse, and respond to support or safety reports.',
          'We only process data for the purposes described in this policy and required legal obligations.',
        ],
      },
      {
        heading: 'Sharing and Processors',
        paragraphs: [
          'We share data only with service providers needed to operate the app, such as infrastructure, authentication, subscription processing, and AI processing providers.',
          'These providers process data under contractual safeguards and only for service operation.',
        ],
      },
      {
        heading: 'Retention and Deletion',
        paragraphs: [
          'We retain account and cloud data while your account is active and only as long as needed for app operation, security, or legal requirements.',
          'You can permanently delete your account and associated cloud data in-app from Settings.',
        ],
      },
      {
        heading: 'Your Choices',
        paragraphs: [
          'You can update account settings, disable optional features, and request account deletion in-app.',
          'For privacy questions or requests, contact us at chooicemovement@gmail.com or visit the Support page.',
        ],
      },
      {
        heading: 'Security',
        paragraphs: [
          'We use authentication controls, encrypted transport, access restrictions, rate limits, and monitoring to protect data.',
          'No system can guarantee absolute security, but we work continuously to reduce risk.',
        ],
      },
      {
        heading: 'Children',
        paragraphs: [
          'The app is not directed to children under 13 (or the equivalent minimum digital consent age in your region).',
        ],
      },
      {
        heading: 'Changes to This Policy',
        paragraphs: [
          'We may update this policy. If we make material changes, we will update the date shown above and publish the revised version.',
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of Service',
    updatedAt: 'March 3, 2026',
    sections: [
      {
        heading: 'Acceptance of Terms',
        paragraphs: [
          'By using the app, you agree to these Terms. If you do not agree, do not use the app.',
        ],
      },
      {
        heading: 'Account and Eligibility',
        paragraphs: [
          'You are responsible for maintaining the confidentiality of your account and credentials.',
          'You must provide accurate information and comply with applicable laws when using the app.',
        ],
      },
      {
        heading: 'Subscriptions and Billing',
        paragraphs: [
          'Paid features are billed through the platform app store and managed by that store billing system.',
          'Renewals, cancellations, refunds, and trial terms are controlled by your platform billing rules.',
        ],
      },
      {
        heading: 'Acceptable Use',
        paragraphs: [
          'You agree not to misuse the app, attempt unauthorized access, interfere with service operation, or submit unlawful or harmful content.',
          'We may limit or suspend access for abuse, fraud, or security risk.',
        ],
      },
      {
        heading: 'AI Features',
        paragraphs: [
          'AI output may be inaccurate or incomplete and should be reviewed before you rely on it.',
          'You are responsible for decisions made using AI responses.',
        ],
      },
      {
        heading: 'Termination',
        paragraphs: [
          'You may stop using the app at any time. You can delete your account in-app from Settings.',
          'We may suspend or terminate access for Terms violations, abuse, or security reasons.',
        ],
      },
      {
        heading: 'Disclaimers and Liability',
        paragraphs: [
          'The app is provided on an "as is" and "as available" basis to the extent permitted by law.',
          'To the maximum extent permitted by law, we are not liable for indirect, incidental, special, or consequential damages arising from use of the app.',
        ],
      },
      {
        heading: 'Changes to Terms',
        paragraphs: [
          'We may update these Terms. Continued use after updates means you accept the revised Terms.',
        ],
      },
      {
        heading: 'Contact',
        paragraphs: [
          'For legal or support questions, contact us at chooicemovement@gmail.com or visit the Support page in Settings.',
        ],
      },
    ],
  },
};
