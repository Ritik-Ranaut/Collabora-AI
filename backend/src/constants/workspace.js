export const WORKSPACE_ROLES = Object.freeze({
  ADMIN: 'admin',
  MEMBER: 'member',
  VIEWER: 'viewer',
});

export const WORKSPACE_ROLE_LIST = Object.freeze(Object.values(WORKSPACE_ROLES));

export const WORKSPACE_DOMAINS = Object.freeze([
  'climate',
  'healthcare',
  'urban-planning',
  'education',
  'policy',
  'technology',
  'economics',
  'community',
  'other',
]);

export const WORKSPACE_STATUS = Object.freeze({
  ACTIVE: 'active',
  ARCHIVED: 'archived',
});

export const INVITATION_STATUS = Object.freeze({
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  REVOKED: 'revoked',
});

export const PROBLEM_STATUS = Object.freeze({
  DRAFT: 'draft',
  OPEN: 'open',
  INVESTIGATING: 'investigating',
  SOLUTION_REVIEW: 'solution_review',
  RESOLVED: 'resolved',
  ARCHIVED: 'archived',
});

export const PROBLEM_STATUS_LIST = Object.freeze(Object.values(PROBLEM_STATUS));

export const PROBLEM_PRIORITY = Object.freeze({
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
});

export const PROBLEM_PRIORITY_LIST = Object.freeze(Object.values(PROBLEM_PRIORITY));

export const EVIDENCE_KIND = Object.freeze({
  FILE: 'file',
  URL: 'url',
  NOTE: 'note',
});

export const EVIDENCE_KIND_LIST = Object.freeze(Object.values(EVIDENCE_KIND));

export const CREDIBILITY_STATUS = Object.freeze({
  UNVERIFIED: 'unverified',
  VERIFIED: 'verified',
  DISPUTED: 'disputed',
});

export const CREDIBILITY_STATUS_LIST = Object.freeze(Object.values(CREDIBILITY_STATUS));
