import { createAuthClient } from "better-auth/react";
import { anonymousClient } from "better-auth/client/plugins";

const baseURL =
  import.meta.env.VITE_API_URL ||
  (typeof window !== "undefined" ? window.location.origin : "http://localhost:8787");

export const authClient = createAuthClient({
  baseURL,
  plugins: [anonymousClient()],
});
