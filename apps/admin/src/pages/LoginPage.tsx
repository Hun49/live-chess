import { authSignInSchema } from "@repo/shared";
import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { adminApi } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

export function LoginPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: { email: "", password: "" },
    onSubmit: async ({ value }) => {
      setError(null);
      const parsed = authSignInSchema.safeParse(value);
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Enter valid credentials.");
        return;
      }
      const res = await authClient.signIn.email(parsed.data);
      if (res.error) {
        setError(res.error.message || "Invalid email or password.");
        return;
      }
      try {
        await adminApi.me();
        await navigate({ to: "/" });
      } catch {
        await authClient.signOut();
        setError("This account does not have admin access.");
      }
    },
  });

  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg-2 px-4">
      <div className="panel w-full max-w-sm p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-ink">
            <ShieldCheck size={20} />
          </span>
          <div>
            <h1 className="text-base font-bold tracking-tight text-ink">Live Chess Admin</h1>
            <p className="text-xs text-muted">Telemetry, accounts &amp; PWA operations</p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="space-y-3"
        >
          <form.Field name="email">
            {(field) => (
              <div className="space-y-1">
                <label htmlFor="admin-email" className="text-[11px] font-semibold text-muted">
                  Admin email
                </label>
                <input
                  id="admin-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  className="input"
                  placeholder="admin@livechess.com"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  required
                />
              </div>
            )}
          </form.Field>
          <form.Field name="password">
            {(field) => (
              <div className="space-y-1">
                <label htmlFor="admin-password" className="text-[11px] font-semibold text-muted">
                  Password
                </label>
                <input
                  id="admin-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  className="input"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  required
                />
              </div>
            )}
          </form.Field>
          {error && (
            <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(submitting) => (
              <button type="submit" className="btn-primary w-full" disabled={submitting}>
                {submitting ? <Loader2 size={14} className="animate-spin" /> : null}
                Sign in to console
              </button>
            )}
          </form.Subscribe>
        </form>
      </div>
    </main>
  );
}
