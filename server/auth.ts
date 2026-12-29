import { betterAuth } from 'better-auth';
import { anonymous } from 'better-auth/plugins';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, sqlite } from './db';

function loadSecret(): string {
  if (process.env.BETTER_AUTH_SECRET) return process.env.BETTER_AUTH_SECRET;
  const secretPath = path.join(DATA_DIR, '.auth-secret');
  if (fs.existsSync(secretPath)) return fs.readFileSync(secretPath, 'utf8').trim();
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, secret, { mode: 0o600 });
  return secret;
}

const GUEST_NAMES = [
  'Rising Rook',
  'Bold Bishop',
  'Swift Knight',
  'Quiet Queen',
  'Steady Pawn',
  'Sharp Knight',
  'Clever Bishop',
  'Brave Rook',
];

const baseURL = process.env.BETTER_AUTH_URL ?? 'http://localhost:8787';
const port = Number(process.env.PORT ?? 8787);

function lanOrigins(serverPort: number): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list ?? []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        out.push(`http://${iface.address}:${serverPort}`);
      }
    }
  }
  return out;
}

const trustedOrigins = Array.from(
  new Set([
    baseURL,
    'http://localhost:8787',
    'http://127.0.0.1:8787',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
    ...lanOrigins(port),
    ...(process.env.TRUSTED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) ?? []),
  ]),
);

export const auth = betterAuth({
  database: sqlite,
  baseURL,
  secret: loadSecret(),
  trustedOrigins,
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
  },
  plugins: [
    anonymous({
      generateName: () => GUEST_NAMES[Math.floor(Math.random() * GUEST_NAMES.length)],
      onLinkAccount: async ({ anonymousUser, newUser }) => {
        // Keep the anonymous player's history when they upgrade to a real account.
        const oldId = (anonymousUser as any).user?.id ?? (anonymousUser as any).id;
        const newId = (newUser as any).user?.id ?? (newUser as any).id;
        if (oldId && newId && oldId !== newId) {
          sqlite.prepare('UPDATE games SET user_id = ? WHERE user_id = ?').run(newId, oldId);
        }
      },
    }),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
