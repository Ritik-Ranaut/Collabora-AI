export const ROLES = Object.freeze({
  PLATFORM_ADMIN: 'platform_admin',
  WORKSPACE_ADMIN: 'workspace_admin',
  WORKSPACE_MEMBER: 'workspace_member',
});

export const ROLE_LABELS = Object.freeze({
  [ROLES.PLATFORM_ADMIN]: 'Platform Admin',
  [ROLES.WORKSPACE_ADMIN]: 'Workspace Admin',
  [ROLES.WORKSPACE_MEMBER]: 'Workspace Member',
});

export function isAdminRole(role) {
  return role === ROLES.PLATFORM_ADMIN || role === ROLES.WORKSPACE_ADMIN;
}

export function isPlatformAdmin(role) {
  return role === ROLES.PLATFORM_ADMIN;
}
