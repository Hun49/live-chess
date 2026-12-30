// Usage:
//   ADMIN_EMAIL=admin@livechess.com ADMIN_PASSWORD=... API_URL=https://live-chess.hun-wrk0966.workers.dev \
//   node apps/api/scripts/seed-admin.mjs
// Never commit real admin passwords in source code.

const apiUrl = (process.env.API_URL || "https://live-chess.hun-wrk0966.workers.dev").replace(
  /\/+$/,
  "",
);
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME || "Live Chess Admin";

if (!email || !password) {
  console.error("Missing ADMIN_EMAIL or ADMIN_PASSWORD environment variables.");
  process.exit(1);
}

const signUpRes = await fetch(`${apiUrl}/api/auth/sign-up/email`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Origin: apiUrl,
  },
  body: JSON.stringify({ email, password, name }),
});

let userId = "";
if (signUpRes.ok) {
  const data = await signUpRes.json();
  userId = data?.user?.id ?? "";
  console.log("Created admin user:", userId);
} else {
  const signInRes = await fetch(`${apiUrl}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: apiUrl },
    body: JSON.stringify({ email, password }),
  });
  if (!signInRes.ok) {
    console.error(
      "Could not sign up or sign in admin account:",
      signUpRes.status,
      signInRes.status,
    );
    process.exit(1);
  }
  const data = await signInRes.json();
  userId = data?.user?.id ?? "";
  console.log("Admin user already exists:", userId);
}

if (!userId) {
  console.error("Could not resolve user id.");
  process.exit(1);
}

console.log(
  `Grant admin role in D1:\n  CLOUDFLARE_ACCOUNT_ID=7be15ff3754d5ce069e4358d52514684 pnpm --filter api exec wrangler d1 execute live-chess-db --remote --command "INSERT INTO admin_grants (user_id, role, granted_at) VALUES ('${userId}', 'superadmin', $(date +%s)000) ON CONFLICT(user_id) DO UPDATE SET role = 'superadmin';"`,
);
