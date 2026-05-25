import { createHmac, pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PublicUser, UserRole } from "./types";

type StoredUser = PublicUser & {
  passwordHash: string;
  salt: string;
};

type UserStore = {
  users: StoredUser[];
};

const DATA_DIR = path.join(process.cwd(), "data");
const USERS_PATH = process.env.USERS_FILE_PATH ?? path.join(DATA_DIR, "users.json");
const SESSION_COOKIE = "audio_brief_ai_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14;
const HASH_ITERATIONS = 120000;
const IS_PRODUCTION = process.env.NODE_ENV === "production";

function getSecret() {
  const secret = process.env.AUTH_SECRET;

  if (IS_PRODUCTION && !secret) {
    throw new Error("AUTH_SECRET must be set in production.");
  }

  return secret ?? "dev-only-change-me";
}

function getInitialAdminCredentials() {
  const username = process.env.ADMIN_USERNAME ?? "admin";
  const password = process.env.ADMIN_PASSWORD;

  if (IS_PRODUCTION && !password) {
    throw new Error("ADMIN_PASSWORD must be set before the first production start.");
  }

  return {
    username,
    password: password ?? "admin12345"
  };
}

function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  const hash = pbkdf2Sync(password, salt, HASH_ITERATIONS, 32, "sha256").toString("hex");

  return { hash, salt };
}

function verifyPassword(password: string, user: StoredUser) {
  const { hash } = hashPassword(password, user.salt);
  const expected = Buffer.from(user.passwordHash, "hex");
  const actual = Buffer.from(hash, "hex");

  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    active: user.active,
    createdAt: user.createdAt
  };
}

async function readStore(): Promise<UserStore> {
  await mkdir(DATA_DIR, { recursive: true });

  try {
    const raw = await readFile(USERS_PATH, "utf8");
    return JSON.parse(raw) as UserStore;
  } catch {
    const { username: adminUsername, password: adminPassword } = getInitialAdminCredentials();
    const { hash, salt } = hashPassword(adminPassword);
    const store: UserStore = {
      users: [
        {
          id: randomUUID(),
          username: adminUsername,
          role: "admin",
          active: true,
          createdAt: new Date().toISOString(),
          passwordHash: hash,
          salt
        }
      ]
    };

    await writeStore(store);
    return store;
  }
}

async function writeStore(store: UserStore) {
  await mkdir(DATA_DIR, { recursive: true });
  const tmpPath = `${USERS_PATH}.${randomUUID()}.tmp`;
  await writeFile(tmpPath, JSON.stringify(store, null, 2), "utf8");
  await rename(tmpPath, USERS_PATH);
}

function sign(payload: string) {
  return createHmac("sha256", getSecret()).update(payload).digest("hex");
}

function parseCookieHeader(cookieHeader: string | null) {
  const cookies = new Map<string, string>();

  for (const chunk of cookieHeader?.split(";") ?? []) {
    const [key, ...valueParts] = chunk.trim().split("=");
    if (!key) continue;
    cookies.set(key, decodeURIComponent(valueParts.join("=")));
  }

  return cookies;
}

export function createSessionCookie(user: PublicUser) {
  const payload = Buffer.from(
    JSON.stringify({
      userId: user.id,
      exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1000
    })
  ).toString("base64url");
  const token = `${payload}.${sign(payload)}`;

  const secure = IS_PRODUCTION ? "; Secure" : "";

  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function getCurrentUser(request: Request) {
  const token = parseCookieHeader(request.headers.get("cookie")).get(SESSION_COOKIE);
  if (!token) return null;

  const [payload, signature] = token.split(".");
  if (!payload || !signature || sign(payload) !== signature) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId: string;
      exp: number;
    };

    if (parsed.exp < Date.now()) return null;

    const store = await readStore();
    const user = store.users.find((candidate) => candidate.id === parsed.userId && candidate.active);

    return user ? toPublicUser(user) : null;
  } catch {
    return null;
  }
}

export async function login(username: string, password: string) {
  const store = await readStore();
  const normalizedUsername = username.trim().toLowerCase();
  const user = store.users.find((candidate) => candidate.username.toLowerCase() === normalizedUsername);

  if (!user || !user.active || !verifyPassword(password, user)) {
    return null;
  }

  return toPublicUser(user);
}

export async function listUsers() {
  const store = await readStore();

  return store.users.map(toPublicUser).sort((a, b) => a.username.localeCompare(b.username));
}

export async function createUser(args: { username: string; password: string; role: UserRole }) {
  const username = args.username.trim();
  const password = args.password.trim() || generatePassword();

  if (username.length < 3) {
    throw new Error("Логин должен быть не короче 3 символов.");
  }

  if (password.length < 8) {
    throw new Error("Пароль должен быть не короче 8 символов.");
  }

  const store = await readStore();

  if (store.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
    throw new Error("Такой пользователь уже есть.");
  }

  const { hash, salt } = hashPassword(password);
  const user: StoredUser = {
    id: randomUUID(),
    username,
    role: args.role,
    active: true,
    createdAt: new Date().toISOString(),
    passwordHash: hash,
    salt
  };

  store.users.push(user);
  await writeStore(store);

  return { user: toPublicUser(user), password };
}

export function generatePassword() {
  return randomBytes(12).toString("base64url").slice(0, 14);
}

export async function setUserActive(userId: string, active: boolean) {
  const store = await readStore();
  const user = store.users.find((candidate) => candidate.id === userId);

  if (!user) {
    throw new Error("Пользователь не найден.");
  }

  user.active = active;
  await writeStore(store);

  return toPublicUser(user);
}

export async function requireUser(request: Request) {
  const user = await getCurrentUser(request);

  if (!user) {
    throw new Error("UNAUTHORIZED");
  }

  return user;
}

export async function requireAdmin(request: Request) {
  const user = await requireUser(request);

  if (user.role !== "admin") {
    throw new Error("FORBIDDEN");
  }

  return user;
}
