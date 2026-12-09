import { betterAuth } from "better-auth";

export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  /** The same bucket as PHOTOS. Basemap tiles live under tiles/. */
  TILES: R2Bucket;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** The rows from before accounts belong to this Google account. */
  OWNER_EMAIL?: string;
  /** Google AI Studio key for the menu translations. */
  GEMINI_API_KEY?: string;
}

/** Give the marks that have no user to the owner, when the owner signs in. A row whose place
    the owner has marked already stays unclaimed: UNIQUE (user_id, id) does not stop two
    NULL rows with the same place, for example after a merge of places. */
async function claimOwnerRows(env: Env, userId: string) {
  if (!env.OWNER_EMAIL) return;
  await env.DB.prepare(
    `UPDATE OR IGNORE marks SET user_id = ?1
     WHERE user_id IS NULL
       AND EXISTS (SELECT 1 FROM "user"
                   WHERE id = ?1 AND emailVerified = 1 AND lower(email) = lower(?2))`,
  )
    .bind(userId, env.OWNER_EMAIL.trim())
    .run();
}

function createAuth(env: Env) {
  return betterAuth({
    database: env.DB,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
        // Keep the name and profile photo current, so the avatar follows the Google account.
        overrideUserInfoOnSignIn: true,
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 90,
      updateAge: 60 * 60 * 24,
      // Read the session from a signed cookie for 5 minutes instead of querying D1 each time.
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    databaseHooks: {
      session: {
        create: {
          after: async (session) => {
            await claimOwnerRows(env, session.userId);
          },
        },
      },
    },
  });
}

type Auth = ReturnType<typeof createAuth>;

// The D1 binding exists only inside a request, so build the instance from the first
// request's env and reuse it while the env object stays the same.
const cache = new WeakMap<Env, Auth>();

export function auth(env: Env): Auth {
  let instance = cache.get(env);
  if (!instance) {
    instance = createAuth(env);
    cache.set(env, instance);
  }
  return instance;
}

/** The signed-in user's id, or null. */
export async function userId(request: Request, env: Env): Promise<string | null> {
  const session = await auth(env).api.getSession({ headers: request.headers });
  return session?.user.id ?? null;
}
