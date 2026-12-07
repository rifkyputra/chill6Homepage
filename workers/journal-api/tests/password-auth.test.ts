import { afterAll, beforeAll, expect, test } from 'vitest';
import { runtime, type Runtime } from './helpers/runtime';

let r: Runtime;
const password = 'isolated-password-test-only-2026';
function cookie(response: Response): string {
  return response.headers.get('set-cookie')?.match(/(?:^|,\s*)(better-auth\.session_token=[^;]*)/)?.[1] ?? '';
}
beforeAll(async () => { r = await runtime(); });
afterAll(async () => { await r?.close(); });

test('real username signup, password verification, persisted session and logout work without email verification', async () => {
  const headers = {'CF-Connecting-IP':'192.0.2.81'};
  const signup = await r.request('/api/auth/sign-up/username',undefined,'POST',{username:'Alice_Journal',password},headers);
  expect(signup.status).toBe(200);
  const signedCookie = cookie(signup);
  expect(signup.headers.get('set-cookie')).toMatch(/HttpOnly/i);
  expect(signup.headers.get('set-cookie')).toMatch(/SameSite=Lax/i);
  const me = await r.request('/v1/me',signedCookie);
  expect(me.status).toBe(200);
  const profile = await me.json() as {user:{id:string;username:string}};
  expect(profile.user.username).toBe('alice_journal');
  const stored = await r.db.prepare('SELECT emailVerified FROM user WHERE id=?').bind(profile.user.id).first();
  expect(stored).toEqual({emailVerified:0});
  const credential = await r.db.prepare("SELECT password FROM account WHERE userId=? AND providerId='credential'").bind(profile.user.id).first<{password:string}>();
  expect(credential?.password).not.toBe(password);
  expect((await r.request('/api/auth/sign-out',signedCookie,'POST',{},headers)).status).toBe(200);
  expect((await r.request('/v1/me',signedCookie)).status).toBe(401);
  expect((await r.request('/api/auth/sign-in/username',undefined,'POST',{username:'ALICE_JOURNAL',password:'incorrect-password'},headers)).status).toBe(401);
  const login = await r.request('/api/auth/sign-in/username',undefined,'POST',{username:'ALICE_JOURNAL',password},headers);
  expect(login.status).toBe(200);
  expect((await r.request('/v1/me',cookie(login))).status).toBe(200);
});

test('case variants cannot create duplicate usernames or steal an existing account', async () => {
  const headers = {'CF-Connecting-IP':'192.0.2.82'};
  expect((await r.request('/api/auth/sign-up/username',undefined,'POST',{username:'unique_reader',password},headers)).status).toBe(200);
  const duplicate = await r.request('/api/auth/sign-up/username',undefined,'POST',{username:'UNIQUE_READER',password:'different-isolated-password'},headers);
  expect([400,422]).toContain(duplicate.status);
  expect(await r.db.prepare('SELECT COUNT(*) AS count FROM user WHERE username=?').bind('unique_reader').first()).toEqual({count:1});
});

test('signup rejects weak passwords, invalid usernames and caller-supplied email authority', async () => {
  for (const body of [{username:'short_password',password:'12345678901'},{username:'a@b',password},{username:'safe_reader',password,email:'claimed@example.test'}]) {
    expect((await r.request('/api/auth/sign-up/username',undefined,'POST',body,{'CF-Connecting-IP':'192.0.2.83'})).status).toBe(400);
  }
});

test('Google and email auth paths are not alternate registration or recovery backdoors', async () => {
  for (const path of ['sign-in/social','sign-in/email','sign-up/email','request-password-reset','change-email','update-user']) {
    expect((await r.request(`/api/auth/${path}`,undefined,'POST',{email:'claimed@example.test',password})).status).toBe(404);
  }
});

test('password change revokes other sessions and the old password stops working', async () => {
  const headers = {'CF-Connecting-IP':'192.0.2.84'};
  const signup = await r.request('/api/auth/sign-up/username',undefined,'POST',{username:'changing_reader',password},headers);
  expect(signup.status).toBe(200);
  const current = cookie(signup);
  const second = await r.request('/api/auth/sign-in/username',undefined,'POST',{username:'changing_reader',password},headers);
  expect(second.status).toBe(200);
  const changed = await r.request('/api/auth/change-password',current,'POST',{currentPassword:password,newPassword:'replacement-isolated-password',revokeOtherSessions:true},headers);
  expect(changed.status).toBe(200);
  expect((await r.request('/v1/me',cookie(second))).status).toBe(401);
  expect((await r.request('/api/auth/sign-in/username',undefined,'POST',{username:'changing_reader',password},headers)).status).toBe(401);
  expect((await r.request('/api/auth/sign-in/username',undefined,'POST',{username:'changing_reader',password:'replacement-isolated-password'},headers)).status).toBe(200);
});

test('auth mutations reject foreign and missing origins before account creation', async () => {
  for (const origin of ['https://untrusted.example', '']) {
    const response = await r.request('/api/auth/sign-up/username',undefined,'POST',{username:'origin_guard',password},{Origin:origin});
    expect(response.status).toBe(403);
  }
});

test('password guessing is limited across independently constructed auth handlers', async () => {
  const headers = {'CF-Connecting-IP':'192.0.2.85'};
  for (let attempt=0; attempt<3; attempt++) {
    expect((await r.request('/api/auth/sign-in/username',undefined,'POST',{username:'unknown_reader',password},headers)).status).toBe(401);
  }
  expect((await r.request('/api/auth/sign-in/username',undefined,'POST',{username:'unknown_reader',password},headers)).status).toBe(429);
});

test('username signup preserves the underlying database-backed registration limit', async () => {
  const headers = {'CF-Connecting-IP':'192.0.2.86'};
  for (let attempt=0; attempt<3; attempt++) {
    expect((await r.request('/api/auth/sign-up/username',undefined,'POST',{username:`limited_reader_${attempt}`,password},headers)).status).toBe(200);
  }
  expect((await r.request('/api/auth/sign-up/username',undefined,'POST',{username:'limited_reader_3',password},headers)).status).toBe(429);
});
