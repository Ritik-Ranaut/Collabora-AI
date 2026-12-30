import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

let smtpTransporter = null;
let customSender = null;

function getSmtpTransporter() {
  if (smtpTransporter) {
    return smtpTransporter;
  }

  const transportConfig = {
    host: env.email.smtp.host,
    port: env.email.smtp.port,
    secure: env.email.smtp.secure,
  };

  if (env.email.smtp.user) {
    transportConfig.auth = {
      user: env.email.smtp.user,
      pass: env.email.smtp.pass,
    };
  }

  smtpTransporter = nodemailer.createTransport(transportConfig);
  return smtpTransporter;
}

export function setEmailSender(sender) {
  customSender = sender;
}

export async function sendEmail({ to, subject, text, html, meta = {} }) {
  if (customSender) {
    await customSender({ to, subject, text, html, meta });
    return { delivered: true, transport: 'custom' };
  }

  if (env.email.transport === 'disabled') {
    logger.info('email disabled', { subject, recipientDomain: domainOf(to) });
    return { delivered: false, transport: 'disabled' };
  }

  if (env.email.transport === 'smtp' && env.email.smtp.host) {
    const transporter = getSmtpTransporter();
    await transporter.sendMail({
      from: env.email.from,
      to,
      subject,
      text,
      html,
    });
    logger.info('email sent', {
      transport: 'smtp',
      subject,
      recipientDomain: domainOf(to),
    });
    return { delivered: true, transport: 'smtp' };
  }

  if (env.isProduction) {
    logger.warn('SMTP is not configured in production; email skipped', {
      subject,
      recipientDomain: domainOf(to),
    });
    return { delivered: false, transport: 'unconfigured' };
  }

  // Non-production console delivery keeps reset/verification links out of HTTP responses.
  logger.info('email dispatched (dev console)', {
    to,
    subject,
    previewUrl: meta.actionUrl || null,
  });
  return { delivered: true, transport: 'console' };
}

function domainOf(email) {
  const parts = String(email || '').split('@');
  return parts[1] || 'unknown';
}

export async function sendVerificationEmail({ to, fullName, token }) {
  const verifyUrl = `${env.clientOrigin}/verify-email?token=${encodeURIComponent(token)}`;
  const subject = 'Verify your COLLABORA AI email';
  const text = [
    `Hello ${fullName},`,
    '',
    'Confirm your email address for COLLABORA AI by opening the link below:',
    verifyUrl,
    '',
    'This link expires in 24 hours. If you did not create this account, you can ignore this message.',
  ].join('\n');

  const html = `
    <p>Hello ${escapeHtml(fullName)},</p>
    <p>Confirm your email address for COLLABORA AI:</p>
    <p><a href="${verifyUrl}">Verify email address</a></p>
    <p>This link expires in 24 hours. If you did not create this account, you can ignore this message.</p>
  `;

  return sendEmail({ to, subject, text, html, meta: { actionUrl: verifyUrl, token } });
}

export async function sendPasswordResetEmail({ to, fullName, token }) {
  const resetUrl = `${env.clientOrigin}/reset-password?token=${encodeURIComponent(token)}`;
  const subject = 'Reset your COLLABORA AI password';
  const text = [
    `Hello ${fullName},`,
    '',
    'We received a request to reset your COLLABORA AI password. Open the link below to choose a new password:',
    resetUrl,
    '',
    'This link expires in 1 hour and can only be used once. If you did not request a reset, ignore this email.',
  ].join('\n');

  const html = `
    <p>Hello ${escapeHtml(fullName)},</p>
    <p>We received a request to reset your COLLABORA AI password.</p>
    <p><a href="${resetUrl}">Reset your password</a></p>
    <p>This link expires in 1 hour and can only be used once. If you did not request a reset, ignore this email.</p>
  `;

  return sendEmail({ to, subject, text, html, meta: { actionUrl: resetUrl, token } });
}

export async function sendWorkspaceInvitationEmail({
  to,
  workspaceName,
  inviterName,
  role,
  token,
}) {
  const acceptUrl = `${env.clientOrigin}/invitations/accept?token=${encodeURIComponent(token)}`;
  const subject = `Invitation to join ${workspaceName} on COLLABORA AI`;
  const text = [
    'Hello,',
    '',
    `${inviterName} invited you to join "${workspaceName}" on COLLABORA AI as a ${role}.`,
    'Open the link below after signing in with this email address:',
    acceptUrl,
    '',
    'This invitation expires in 7 days.',
  ].join('\n');

  const html = `
    <p>Hello,</p>
    <p><strong>${escapeHtml(inviterName)}</strong> invited you to join <strong>${escapeHtml(workspaceName)}</strong> on COLLABORA AI as a <em>${escapeHtml(role)}</em>.</p>
    <p><a href="${acceptUrl}">Accept invitation</a></p>
    <p>This invitation expires in 7 days.</p>
  `;

  return sendEmail({ to, subject, text, html, meta: { actionUrl: acceptUrl, token } });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
