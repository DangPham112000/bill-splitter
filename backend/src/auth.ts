import { createClerkClient, verifyToken } from '@clerk/backend';
import type { Request, Response } from 'express';
import { GraphQLError } from 'graphql';
import { deviceIdFromCookie, deviceIdFromHeader } from './device.js';

/**
 * What resolvers see in `context`. Sign-in is optional: members join splitters anonymously,
 * so `clerkId` is null for most requests. Only actions such as creating a splitter need it.
 */
export interface Context {
  /** Clerk user id of the signed-in user (shared across the ecosystem apps), or null. */
  clerkId: string | null;
  /** The verified Clerk session token, forwarded when calling other ecosystem apps; null if anonymous. */
  sessionToken: string | null;
  /** The browser's deviceId from the X-Device-Id header (DAN-30), or null. Not proof of registration. */
  deviceId: string | null;
  /** The deviceId in the httpOnly cookie, used to restore a device whose localStorage was cleared. */
  cookieDeviceId: string | null;
  /**
   * True when the session token was issued to another ecosystem app (its "azp" origin is not this
   * app's), i.e. a server-to-server call. Such calls cannot manage API keys (DAN-125).
   */
  fromOtherApp?: boolean;
  /** That other app's origin, e.g. https://journei.dantepham.site. */
  appOrigin?: string;
  /** For setting the device cookie. */
  res: Response;
}

// Origins allowed to use a session token (the token's "azp" claim), comma-separated.
// In production every ecosystem origin (Doppler shared/prd), as in the other apps.
const getAuthorizedParties = () =>
  process.env.CLERK_AUTHORIZED_PARTIES?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

let warnedMissingKey = false;

/** Whether a session token's "azp" is this app: APP_URL's origin, or a local dev server. */
const isOwnOrigin = (azp: string) =>
  azp === new URL(process.env.APP_URL || 'https://bills.dantepham.site').origin ||
  /^http:\/\/localhost(:\d+)?$/.test(azp);

/**
 * Resolve the Clerk user id from an "Authorization: Bearer <Clerk session token>" header.
 * Returns null when there is no header, no secret key, or the token is invalid, so the request
 * carries on as an anonymous one instead of failing.
 */
export async function getClerkIdFromAuthHeader(header: string | undefined): Promise<string | null> {
  return (await verifySessionHeader(header))?.sub ?? null;
}

async function verifySessionHeader(
  header: string | undefined,
): Promise<{ sub: string; azp?: string } | null> {
  if (!header?.startsWith('Bearer ')) return null;

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey) {
    if (!warnedMissingKey) {
      console.warn('CLERK_SECRET_KEY is not set; every request is treated as signed out');
      warnedMissingKey = true;
    }
    return null;
  }

  try {
    const payload = await verifyToken(header.slice('Bearer '.length).trim(), {
      secretKey,
      authorizedParties: getAuthorizedParties(),
    });
    return { sub: payload.sub, azp: typeof payload.azp === 'string' ? payload.azp : undefined };
  } catch (error) {
    console.warn('Invalid Clerk session token:', (error as Error).message);
    return null;
  }
}

let oauthClient: ReturnType<typeof createClerkClient> | null | undefined;

/**
 * The Clerk user id behind a Clerk OAuth access token, which connectors such as claude.ai get by
 * signing the user in (DAN-125, /mcp only). Null when the token is invalid, expired or revoked.
 */
export async function getClerkIdFromOAuthToken(token: string): Promise<string | null> {
  if (oauthClient === undefined) {
    const secretKey = process.env.CLERK_SECRET_KEY;
    oauthClient = secretKey ? createClerkClient({ secretKey }) : null;
  }
  if (!oauthClient) return null;
  try {
    const accessToken = await oauthClient.idPOAuthAccessToken.verify(token);
    if (accessToken.revoked || accessToken.expired) return null;
    return accessToken.subject;
  } catch {
    return null;
  }
}

/** Throw an UNAUTHENTICATED error unless the request is signed in; returns the Clerk user id. */
export function requireClerkId(context: Context): string {
  if (!context.clerkId) {
    throw new GraphQLError('Sign in to do this', { extensions: { code: 'UNAUTHENTICATED' } });
  }
  return context.clerkId;
}

/** Build the GraphQL context from the request's Authorization and X-Device-Id headers. */
export async function contextFromRequest(req: Request, res: Response): Promise<Context> {
  const header = req.headers.authorization;
  const session = await verifySessionHeader(header);
  const clerkId = session?.sub ?? null;
  const appOrigin = session?.azp && !isOwnOrigin(session.azp) ? session.azp : undefined;
  return {
    clerkId,
    fromOtherApp: Boolean(appOrigin),
    appOrigin,
    sessionToken: clerkId && header ? header.slice('Bearer '.length).trim() : null,
    deviceId: deviceIdFromHeader(req),
    cookieDeviceId: deviceIdFromCookie(req),
    res,
  };
}

/** The signed-in user's session token, for calls to other ecosystem apps. */
export function requireSessionToken(context: Context): string {
  requireClerkId(context);
  return context.sessionToken!;
}
