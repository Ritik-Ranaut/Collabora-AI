import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

// Ensure test secrets and isolated test database are configured BEFORE importing app/env.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI ||
  'mongodb://collabora:change-me-local-only@127.0.0.1:27018/collabora_auth_test?authSource=admin';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379/0';
process.env.AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
process.env.INTERNAL_SERVICE_TOKEN =
  process.env.INTERNAL_SERVICE_TOKEN || 'test-internal-service-token-at-least-24-chars';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-key-must-be-at-least-32-chars-01';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-must-be-at-least-32-chars-02';
process.env.BCRYPT_ROUNDS = '4'; // Fast hashing strictly for automated tests.
process.env.COOKIE_SECURE = 'false';
process.env.EMAIL_TRANSPORT = 'disabled';
process.env.AUTH_RATE_LIMIT_MAX = '200';
process.env.SENSITIVE_RATE_LIMIT_MAX = '200';

const { createApp } = await import('../src/app.js');
const { closeRedis } = await import('../src/config/redis.js');
const { ROLES } = await import('../src/constants/roles.js');
const { closeQueue } = await import('../src/jobs/queues.js');
const { User } = await import('../src/models/User.js');
const { Session } = await import('../src/models/Session.js');
const { setEmailSender } = await import('../src/services/emailService.js');

const sentEmails = [];
let server;
let baseUrl;

function extractRefreshCookie(response) {
  const cookies = response.headers.getSetCookie?.() || [];
  const match = cookies.find((cookie) => cookie.startsWith('collabora_refresh='));
  if (!match) return null;
  return match.split(';')[0];
}

function getCookieMeta(response) {
  const cookies = response.headers.getSetCookie?.() || [];
  return cookies.find((cookie) => cookie.startsWith('collabora_refresh=')) || '';
}

async function api(path, { method = 'GET', body, token, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const json = await response.json().catch(() => null);
  return { status: response.status, json, response };
}

function lastEmailFor(address, subjectIncludes) {
  for (let i = sentEmails.length - 1; i >= 0; i -= 1) {
    const email = sentEmails[i];
    if (email.to === address && email.subject.includes(subjectIncludes)) {
      return email;
    }
  }
  return null;
}

describe('COLLABORA AI authentication & user management', () => {
  before(async () => {
    setEmailSender(async (payload) => {
      sentEmails.push(payload);
    });

    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.db.dropDatabase();
    await Promise.all([User.syncIndexes(), Session.syncIndexes()]);

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeQueue().catch(() => {});
    await closeRedis().catch(() => {});
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('registers a user, hashes password, enforces member role, and sets HttpOnly cookie', async () => {
    const res = await api('/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Avery Chen',
        email: 'Avery@Example.org',
        password: 'StrongPassword1',
        role: ROLES.PLATFORM_ADMIN, // must be ignored on public registration
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json.success, true);
    assert.equal(res.json.data.user.email, 'avery@example.org');
    assert.equal(res.json.data.user.role, ROLES.WORKSPACE_MEMBER);
    assert.equal(res.json.data.user.passwordHash, undefined);
    assert.equal(res.json.data.refreshToken, undefined);
    assert.ok(res.json.data.accessToken);

    const cookieHeader = getCookieMeta(res.response);
    assert.match(cookieHeader, /HttpOnly/i);
    assert.match(cookieHeader, /SameSite=Lax/i);
    assert.match(cookieHeader, /Path=\/api\/v1\/auth/i);

    const dbUser = await User.findOne({ email: 'avery@example.org' }).select(
      '+passwordHash',
    );
    assert.ok(dbUser.passwordHash.startsWith('$2'));
    assert.notEqual(dbUser.passwordHash, 'StrongPassword1');

    const verifyMail = lastEmailFor('avery@example.org', 'Verify');
    assert.ok(verifyMail?.meta?.token);
  });

  it('rejects duplicate emails and invalid registration inputs', async () => {
    const dup = await api('/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Duplicate User',
        email: 'avery@example.org',
        password: 'StrongPassword1',
      },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'EMAIL_TAKEN');

    const invalid = await api('/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'A',
        email: 'not-an-email',
        password: 'weak',
      },
    });
    assert.equal(invalid.status, 422);
    assert.equal(invalid.json.error.code, 'VALIDATION_ERROR');
  });

  it('verifies email once and rejects reused verification tokens', async () => {
    const verifyMail = lastEmailFor('avery@example.org', 'Verify');
    const first = await api('/api/v1/auth/verify-email', {
      method: 'POST',
      body: { token: verifyMail.meta.token },
    });
    assert.equal(first.status, 200);
    assert.equal(first.json.data.verified, true);
    assert.equal(first.json.data.user.isEmailVerified, true);

    const reuse = await api('/api/v1/auth/verify-email', {
      method: 'POST',
      body: { token: verifyMail.meta.token },
    });
    assert.equal(reuse.status, 400);
    assert.equal(reuse.json.error.code, 'INVALID_TOKEN');
  });

  it('rejects invalid login credentials and succeeds with valid ones', async () => {
    const badPassword = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'WrongPassword9' },
    });
    assert.equal(badPassword.status, 401);
    assert.equal(badPassword.json.error.code, 'INVALID_CREDENTIALS');

    const unknownUser = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'ghost@example.org', password: 'WrongPassword9' },
    });
    assert.equal(unknownUser.status, 401);
    assert.equal(unknownUser.json.error.code, 'INVALID_CREDENTIALS');

    const ok = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'StrongPassword1' },
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.data.accessToken);
    assert.ok(extractRefreshCookie(ok.response));
  });

  it('protects routes against missing, invalid, and expired JWT access tokens', async () => {
    const missing = await api('/api/v1/users/me');
    assert.equal(missing.status, 401);

    const bad = await api('/api/v1/users/me', { token: 'not.a.jwt' });
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error.code, 'INVALID_TOKEN');

    const loginRes = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'StrongPassword1' },
    });
    const expired = jwt.sign(
      {
        sub: loginRes.json.data.user.id,
        role: loginRes.json.data.user.role,
        sid: loginRes.json.data.sessionId,
        typ: 'access',
      },
      process.env.JWT_ACCESS_SECRET,
      {
        algorithm: 'HS256',
        expiresIn: -10,
        issuer: 'collabora-ai',
        audience: 'collabora-api',
      },
    );

    const expRes = await api('/api/v1/users/me', { token: expired });
    assert.equal(expRes.status, 401);
    assert.equal(expRes.json.error.code, 'TOKEN_EXPIRED');
  });

  it('rotates refresh tokens and revokes the session on reuse', async () => {
    const loginRes = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'StrongPassword1' },
    });
    const cookie1 = extractRefreshCookie(loginRes.response);

    const refreshRes = await api('/api/v1/auth/refresh', {
      method: 'POST',
      cookie: cookie1,
    });
    assert.equal(refreshRes.status, 200);
    const cookie2 = extractRefreshCookie(refreshRes.response);
    assert.ok(cookie2);
    assert.notEqual(cookie2, cookie1);

    // Replaying the old rotated refresh cookie must trigger reuse detection & revoke session.
    const replay = await api('/api/v1/auth/refresh', {
      method: 'POST',
      cookie: cookie1,
    });
    assert.equal(replay.status, 401);
    assert.equal(replay.json.error.code, 'TOKEN_REUSE_DETECTED');

    // Even the newer cookie from the compromised session is now revoked.
    const afterRevoke = await api('/api/v1/auth/refresh', {
      method: 'POST',
      cookie: cookie2,
    });
    assert.equal(afterRevoke.status, 401);
    assert.equal(afterRevoke.json.error.code, 'SESSION_REVOKED');
  });

  it('updates profile & preferences while rejecting protected field injection', async () => {
    const loginRes = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'StrongPassword1' },
    });
    const token = loginRes.json.data.accessToken;

    const patchProfile = await api('/api/v1/users/me', {
      method: 'PATCH',
      token,
      body: {
        fullName: 'Avery L. Chen',
        bio: 'Systems thinker working on climate resilience.',
        professionalRole: 'Systems Architect',
        skills: ['Systems Modeling', 'Data Analysis', 'systems modeling'],
        interests: ['Climate', 'Public Policy'],
        avatarUrl: 'https://example.org/avery.png',
      },
    });
    assert.equal(patchProfile.status, 200);
    assert.equal(patchProfile.json.data.user.fullName, 'Avery L. Chen');
    assert.deepEqual(patchProfile.json.data.user.skills, [
      'Systems Modeling',
      'Data Analysis',
    ]);

    const injectRole = await api('/api/v1/users/me', {
      method: 'PATCH',
      token,
      body: { role: ROLES.PLATFORM_ADMIN },
    });
    assert.equal(injectRole.status, 422);

    const patchPrefs = await api('/api/v1/users/me/preferences', {
      method: 'PATCH',
      token,
      body: { theme: 'dark', emailNotifications: false, timezone: 'Asia/Kolkata' },
    });
    assert.equal(patchPrefs.status, 200);
    assert.equal(patchPrefs.json.data.user.preferences.theme, 'dark');
    assert.equal(patchPrefs.json.data.user.preferences.emailNotifications, false);
  });

  it('manages multiple sessions, changes password, and logs out cleanly', async () => {
    const s1 = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'StrongPassword1' },
    });
    const s2 = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'StrongPassword1' },
    });

    const listRes = await api('/api/v1/users/me/sessions', {
      token: s2.json.data.accessToken,
    });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.json.data.sessions.length >= 2);

    const pwRes = await api('/api/v1/users/me/password', {
      method: 'PATCH',
      token: s2.json.data.accessToken,
      body: {
        currentPassword: 'StrongPassword1',
        newPassword: 'UpdatedPassword2',
      },
    });
    assert.equal(pwRes.status, 200);
    assert.ok(pwRes.json.data.accessToken);
    assert.ok(pwRes.json.data.revokedSessions >= 1);

    // Current session stays valid with rotated access token.
    const stillValid = await api('/api/v1/auth/me', {
      token: pwRes.json.data.accessToken,
    });
    assert.equal(stillValid.status, 200);

    // Old session s1 is revoked.
    const oldSession = await api('/api/v1/auth/me', {
      token: s1.json.data.accessToken,
    });
    assert.equal(oldSession.status, 401);

    // Logout revokes current session.
    const logoutRes = await api('/api/v1/auth/logout', {
      method: 'POST',
      token: pwRes.json.data.accessToken,
      cookie: extractRefreshCookie(pwRes.response),
    });
    assert.equal(logoutRes.status, 200);
    assert.equal(logoutRes.json.data.loggedOut, true);

    const afterLogout = await api('/api/v1/auth/me', {
      token: pwRes.json.data.accessToken,
    });
    assert.equal(afterLogout.status, 401);
  });

  it('supports forgot password and single-use reset password', async () => {
    // Unknown email returns the same generic success response.
    const unknown = await api('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'nobody@example.org' },
    });
    assert.equal(unknown.status, 200);

    const known = await api('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'avery@example.org' },
    });
    assert.equal(known.status, 200);
    assert.equal(known.json.data.message, unknown.json.data.message);
    assert.equal(known.json.data.token, undefined);

    const resetMail = lastEmailFor('avery@example.org', 'Reset');
    assert.ok(resetMail?.meta?.token);

    const resetRes = await api('/api/v1/auth/reset-password', {
      method: 'POST',
      body: {
        token: resetMail.meta.token,
        password: 'FinalPassword3',
      },
    });
    assert.equal(resetRes.status, 200);

    const reuse = await api('/api/v1/auth/reset-password', {
      method: 'POST',
      body: {
        token: resetMail.meta.token,
        password: 'AnotherPassword4',
      },
    });
    assert.equal(reuse.status, 400);

    const oldLogin = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'UpdatedPassword2' },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'avery@example.org', password: 'FinalPassword3' },
    });
    assert.equal(newLogin.status, 200);
  });

  it('enforces role-based permissions for member, workspace admin, and platform admin', async () => {
    // Register second user (member) and third user (will be promoted directly in DB for admin test).
    const memberRes = await api('/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Morgan Member',
        email: 'morgan@example.org',
        password: 'MemberPassword1',
      },
    });
    const adminRes = await api('/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Riley Admin',
        email: 'riley@example.org',
        password: 'AdminPassword1',
      },
    });
    const wsAdminRes = await api('/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Jordan Lead',
        email: 'jordan@example.org',
        password: 'LeadPassword1',
      },
    });

    await User.updateOne(
      { _id: adminRes.json.data.user.id },
      { $set: { role: ROLES.PLATFORM_ADMIN } },
    );
    await User.updateOne(
      { _id: wsAdminRes.json.data.user.id },
      { $set: { role: ROLES.WORKSPACE_ADMIN } },
    );

    const memberToken = memberRes.json.data.accessToken;
    const wsAdminToken = wsAdminRes.json.data.accessToken;
    const adminToken = adminRes.json.data.accessToken;

    // Member cannot view directory or mutate roles/statuses.
    assert.equal((await api('/api/v1/users', { token: memberToken })).status, 403);
    assert.equal(
      (
        await api(`/api/v1/users/${memberRes.json.data.user.id}/role`, {
          method: 'PATCH',
          token: memberToken,
          body: { role: ROLES.PLATFORM_ADMIN },
        })
      ).status,
      403,
    );

    // Workspace Admin can read directory, cannot assign roles or suspend users.
    const wsDir = await api('/api/v1/users', { token: wsAdminToken });
    assert.equal(wsDir.status, 200);
    assert.ok(wsDir.json.data.users.length >= 4);

    assert.equal(
      (
        await api(`/api/v1/users/${memberRes.json.data.user.id}/role`, {
          method: 'PATCH',
          token: wsAdminToken,
          body: { role: ROLES.WORKSPACE_ADMIN },
        })
      ).status,
      403,
    );

    // Platform Admin can change roles and suspend users (revoking their active session).
    const promote = await api(`/api/v1/users/${memberRes.json.data.user.id}/role`, {
      method: 'PATCH',
      token: adminToken,
      body: { role: ROLES.WORKSPACE_ADMIN },
    });
    assert.equal(promote.status, 200);
    assert.equal(promote.json.data.user.role, ROLES.WORKSPACE_ADMIN);

    const suspend = await api(`/api/v1/users/${memberRes.json.data.user.id}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'suspended' },
    });
    assert.equal(suspend.status, 200);
    assert.equal(suspend.json.data.user.status, 'suspended');

    // Suspended member's existing token and login are both rejected.
    assert.equal((await api('/api/v1/auth/me', { token: memberToken })).status, 403);
    const suspendedLogin = await api('/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'morgan@example.org', password: 'MemberPassword1' },
    });
    assert.equal(suspendedLogin.status, 403);
    assert.equal(suspendedLogin.json.error.code, 'ACCOUNT_SUSPENDED');

    // Platform Admin cannot demote or suspend self.
    assert.equal(
      (
        await api(`/api/v1/users/${adminRes.json.data.user.id}/role`, {
          method: 'PATCH',
          token: adminToken,
          body: { role: ROLES.WORKSPACE_MEMBER },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await api(`/api/v1/users/${adminRes.json.data.user.id}/status`, {
          method: 'PATCH',
          token: adminToken,
          body: { status: 'suspended' },
        })
      ).status,
      400,
    );
  });
});
