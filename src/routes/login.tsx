import { createFileRoute, useRouter, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { LogIn, GraduationCap } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getSchoolAccess } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/login")({ component: LoginPage });

function LoginPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError) throw authError;
      const access = await getSchoolAccess();
      if (!access) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("School access has not been assigned. Contact your administrator.");
      }
      qc.clear();
      await router.invalidate();
      await router.navigate({ to: "/" });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Sign-in failed. Check your connection and try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6">
      <form onSubmit={signIn} className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-7 sm:p-9 shadow-sm">
        <GraduationCap className="h-10 w-10 text-primary" aria-hidden="true" />
        <header>
          <h1 className="text-2xl font-semibold">JNV Satara</h1>
          <p className="mt-1 text-muted-foreground">Staff sign in</p>
        </header>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={pending}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={pending}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive break-words">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="w-full">
          <LogIn className="mr-2 h-4 w-4" />
          {pending ? "Signing in..." : "Sign in"}
        </Button>
        <Link
          to="/reset-password"
          className="block text-center text-sm text-primary underline underline-offset-4"
        >
          Forgot password?
        </Link>
      </form>
    </main>
  );
}
