import type { Email } from './mailer.js';

const footer = '\n\n— Plaaka\nIf you didn’t expect this email, you can ignore it.';

export const templates = {
  verifyEmail: (to: string, link: string): Email => ({
    to,
    subject: 'Confirm your Plaaka email',
    text: `Welcome to Plaaka! Confirm your email address to finish creating your account:\n\n${link}\n\nThis link expires in 24 hours.${footer}`,
  }),
  alreadyRegistered: (to: string, resetLink: string): Email => ({
    to,
    subject: 'You already have a Plaaka account',
    text: `Someone (hopefully you) tried to create a Plaaka account with this email address, but you already have one.\n\nForgot your password? Reset it here:\n\n${resetLink}${footer}`,
  }),
  resetPassword: (to: string, link: string): Email => ({
    to,
    subject: 'Reset your Plaaka password',
    text: `Use this link to choose a new password:\n\n${link}\n\nThis link expires in 30 minutes and can be used once.${footer}`,
  }),
  passwordChanged: (to: string): Email => ({
    to,
    subject: 'Your Plaaka password was changed',
    text: `Your password was just changed and you’ve been signed out on all devices. If this wasn’t you, reset your password right away.${footer}`,
  }),
  showChanged: (to: string, showName: string, changes: string[], link: string): Email => ({
    to,
    subject: `Update: ${showName}`,
    text: `A card show you registered for has changed:\n\n${changes.map((c) => `• ${c}`).join('\n')}\n\nDetails: ${link}${footer}`,
  }),
  accountDeleted: (to: string): Email => ({
    to,
    subject: 'Your Plaaka account has been deleted',
    text: `Your Plaaka account, portfolio, card images and messages have been permanently deleted. We’re sorry to see you go.${footer}`,
  }),
};
