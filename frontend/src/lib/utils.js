import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatDate(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return String(value);
  }
}

export function formatDateTime(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(value);
  }
}

export function formatRelativeTime(value) {
  if (!value) return '';
  const deltaMs = Date.now() - new Date(value).getTime();
  const seconds = Math.floor(deltaMs / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(value);
}

export function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export const DOMAIN_LABELS = Object.freeze({
  climate: 'Climate',
  healthcare: 'Healthcare',
  'urban-planning': 'Urban Planning',
  education: 'Education',
  policy: 'Public Policy',
  technology: 'Technology',
  economics: 'Economics',
  community: 'Community',
  other: 'General',
});

export const PROBLEM_STATUS_LABELS = Object.freeze({
  draft: 'Draft',
  open: 'Open',
  investigating: 'Investigating',
  solution_review: 'Solution Review',
  resolved: 'Resolved',
  archived: 'Archived',
});

export const PRIORITY_LABELS = Object.freeze({
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
});

export const CREDIBILITY_LABELS = Object.freeze({
  unverified: 'Unverified',
  verified: 'Verified',
  disputed: 'Disputed',
});

export function humanizeAction(action = '') {
  return String(action).replace(/\./g, ' · ').replace(/_/g, ' ');
}
