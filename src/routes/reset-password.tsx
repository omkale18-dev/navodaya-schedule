import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Mail } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/reset-password")({ component: ResetPasswordPage });

function ResetPasswordPage() {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"loading" | "request" | "update" | "done">("loading");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [invalidLink] = useState(
    () =>
      typeof window !== "undefined" &&
      (new URLSearchParams(window.location.hash.slice(1)).has("error") ||
        new URLSearchParams(window.location.search).has("error")),
  );

  useEffect(() => {
    let active = true;
    async function checkSession() {
      if (invalidLink) {
        window.history.replaceState(null, "", window.location.pathname);
        setError("This reset link is invalid or expired. Request a new email below.");
        setMode("request");
        return;
      }
      try {
        // getSession waits for Supabase to consume the recovery URL before checking the user.
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!data.session) {
          if (active) setMode("request");
          return;
        }
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user)
          throw new Error("Your session expired. Request a new reset email.");
        if (active) {
          setEmail(userData.user.email ?? "");
          setMode("update");
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Unable to verify the reset link.");
          setMode("request");
        }
      }
    }
    void checkSession();
    return () => {
      active = false;
    };
  }, [invalidLink]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (mode === "update" && (password.length < 12 || password !== confirmation)) {
      setError(password.length < 12 ? "Use at least 12 characters." : "Passwords do not match.");
      return;
    }
    setPending(true);
    try {
      if (mode === "request") {
        const { error: sendError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (sendError) throw sendError;
        setSent(true);
      } else if (mode === "update") {
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) throw updateError;
        setPassword("");
        setConfirmation("");
        setMode("done");
        qc.clear();
        const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
        if (signOutError)
          setError("Password saved, but sign-out failed. Close this tab on a shared computer.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-7 sm:p-9 shadow-sm">
        <KeyRound className="h-10 w-10 text-primary" aria-hidden="true" />
        <header>
          <h1 className="text-2xl font-semibold">
            {mode === "update"
              ? "Set new password"
              : mode === "done"
                ? "Password updated"
                : "Reset password"}
          </h1>
          <p className="mt-1 text-muted-foreground">JNV Satara</p>
        </header>
        {mode === "loading" && <p role="status">Checking reset link...</p>}
        {mode === "request" && !sent && (
          <div className="space-y-2">
            <Label htmlFor="reset-email">Email</Label>
            <Input
              id="reset-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              disabled={pending}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        )}
        {mode === "update" && (
          <>
            <p className="text-sm text-muted-foreground break-all">{email}</p>
            <div className="space-y-2">
              <Label htmlFor="new-password">New password (12+ characters)</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={password}
                disabled={pending}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={12}
                value={confirmation}
                disabled={pending}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive break-words">
            {error}
          </p>
        )}
        {sent && (
          <p role="status" className="text-sm">
            If this email is eligible, a reset link will arrive shortly. Check your inbox and spam
            folder.
          </p>
        )}
        {mode === "done" && (
          <p role="status">Your new password has been saved. Sign in with your new password.</p>
        )}
        {((mode === "request" && !sent) || mode === "update") && (
          <Button type="submit" disabled={pending} className="w-full">
            {mode === "request" ? (
              <Mail className="mr-2 h-4 w-4" />
            ) : (
              <KeyRound className="mr-2 h-4 w-4" />
            )}
            {pending
              ? "Please wait..."
              : mode === "request"
                ? "Send reset email"
                : "Save new password"}
          </Button>
        )}
        <Link
          to="/login"
          className="block text-center text-sm text-primary underline underline-offset-4"
        >
          Back to sign in
        </Link>
      </form>
    </main>
  );
}
