// src/scripts/seedFAQs.ts
import prisma from '../lib/database';

const faqs = [
  {
    question: 'How do I reset my password?',
    answer: 'You can reset your password by going to the login screen and tapping on "Forgot Password". Enter your email address and we\'ll send you instructions to reset your password.',
    category: 'Account',
    sortOrder: 1,
  },
  {
    question: 'How do I update my profile information?',
    answer: 'Go to Settings > Profile, then tap the edit button. You can update your name, bio, birthday, email, and phone number. Don\'t forget to save your changes!',
    category: 'Account',
    sortOrder: 2,
  },
  {
    question: 'Can I connect multiple social accounts?',
    answer: 'Yes! You can connect your Google, Apple, and Facebook accounts to your profile. This allows you to login with any of these accounts. Go to Settings > Profile to manage your connected accounts.',
    category: 'Account',
    sortOrder: 3,
  },
  {
    question: 'How do I cancel my subscription?',
    answer: 'To cancel your subscription, go to Settings > Subscriptions. Find your active subscription and tap on it, then select "Cancel Subscription". Note that you\'ll continue to have access until the end of your billing period.',
    category: 'Billing',
    sortOrder: 4,
  },
  {
    question: 'What payment methods do you accept?',
    answer: 'We accept all major credit and debit cards through Stripe, as well as in-app purchases through Apple App Store and Google Play Store.',
    category: 'Billing',
    sortOrder: 5,
  },
  {
    question: 'How do I change my payment method?',
    answer: 'Go to Settings > Payment Methods to manage your payment methods. You can add new cards, remove old ones, and set a default payment method.',
    category: 'Billing',
    sortOrder: 6,
  },
  {
    question: 'Is my data secure?',
    answer: 'Yes, we take security seriously. All data is encrypted in transit and at rest. We use industry-standard security measures to protect your information. For more details, please read our Privacy Policy.',
    category: 'Privacy',
    sortOrder: 7,
  },
  {
    question: 'How do I delete my account?',
    answer: 'You can delete your account by going to Settings and selecting "Delete Account". Please note that this action is permanent and cannot be undone. All your data will be permanently deleted.',
    category: 'Privacy',
    sortOrder: 8,
  },
  {
    question: 'How do I report a bug?',
    answer: 'To report a bug, go to Settings > Report a Bug. Please provide a detailed description of the issue, including steps to reproduce it, what you expected to happen, and what actually happened.',
    category: 'Support',
    sortOrder: 9,
  },
  {
    question: 'How long does it take to get a response from support?',
    answer: 'We aim to respond to all support requests within 24-48 hours during business days. For urgent issues, please include "URGENT" in your subject line.',
    category: 'Support',
    sortOrder: 10,
  },
];

/** Adds the default questions once. FAQs edited since then are never overwritten. */
export async function seedFAQs(): Promise<void> {
  if (await prisma.fAQ.count() > 0) {
    console.log('FAQs already exist, nothing to do');
    return;
  }

  await prisma.fAQ.createMany({ data: faqs });
  console.log('FAQs seeded');
}
