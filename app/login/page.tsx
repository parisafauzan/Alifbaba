"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/components/providers/auth-provider";
import { getSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2, Lock, ArrowLeft, User, ShieldCheck } from "lucide-react";

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/learn";
  const oidcError = searchParams.get("oidc_error");
  const { signIn, session, profile } = useAuth();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (oidcError) {
      toast.error(`Login OIDC dibatalkan atau gagal (${oidcError})`);
    }
  }, [oidcError]);

  // If already logged in, redirect based on role
  if (session && profile) {
    if (profile.role === "superadmin") {
      router.replace("/admin");
    } else if (profile.role === "teacher") {
      router.replace("/dashboard");
    } else {
      router.replace(redirectTo);
    }
    return null;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!username || !password) {
      toast.error("Mohon isi username dan password");
      return;
    }

    setIsLoading(true);

    try {
      const result = await signIn(username, password);

      if (!result.success) {
        toast.error(result.error || "Login gagal");
        setIsLoading(false);
        return;
      }

      toast.success(`Selamat datang, ${username}! 👋`);

      const currentSession = getSession();
      const role = currentSession?.role || "student";
      let targetUrl = "/learn";
      if (role === "superadmin") {
        targetUrl = "/admin";
      } else if (role === "teacher") {
        targetUrl = "/dashboard";
      }

      setTimeout(() => {
        window.location.href = targetUrl;
      }, 100);
    } catch (err) {
      console.error("Unexpected error:", err);
      toast.error("Terjadi kesalahan. Coba lagi nanti.");
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50 via-white to-amber-50 flex flex-col">
      {/* Header */}
      <header className="p-4 sm:p-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-neutral-600 hover:text-neutral-900 transition"
        >
          <ArrowLeft className="h-5 w-5" />
          <span className="text-sm font-medium">Kembali</span>
        </Link>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-[400px]">
          {/* Logo & Title */}
          <div className="text-center mb-8">
            <div className="flex items-center justify-center gap-3 mb-4">
              <div className="w-14 h-14 sm:w-16 sm:h-16 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-lg">
                <span className="text-white text-3xl sm:text-4xl font-bold">
                  ا
                </span>
              </div>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-800 mb-2">
              Masuk ke AlifBaBa
            </h1>
            <p className="text-sm sm:text-base text-neutral-600">
              Lanjutkan perjalanan belajarmu! 📚
            </p>
          </div>

          {/* Login Form */}
          <form onSubmit={handleLogin} className="space-y-4">
            {/* Username Field */}
            <div className="space-y-2">
              <label
                htmlFor="username"
                className="block text-sm font-medium text-neutral-700"
              >
                Username
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <User className="h-5 w-5 text-neutral-400" />
                </div>
                <input
                  id="username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username"
                  className="w-full pl-10 pr-4 py-3 sm:py-3.5 border-2 border-neutral-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 transition text-base"
                  disabled={isLoading}
                  autoComplete="username"
                />
              </div>
            </div>

            {/* Password Field */}
            <div className="space-y-2">
              <label
                htmlFor="password"
                className="block text-sm font-medium text-neutral-700"
              >
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-neutral-400" />
                </div>
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                  className="w-full pl-10 pr-12 py-3 sm:py-3.5 border-2 border-neutral-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 transition text-base"
                  disabled={isLoading}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-400 hover:text-neutral-600"
                >
                  {showPassword ? (
                    <EyeOff className="h-5 w-5" />
                  ) : (
                    <Eye className="h-5 w-5" />
                  )}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <Button
              type="submit"
              variant={username.trim() && password.trim() ? "primary" : "secondary"}
              size="lg"
              className="w-full text-base sm:text-lg h-12 sm:h-14 mt-2"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                  Memproses...
                </>
              ) : (
                "Masuk"
              )}
            </Button>
          </form>

          {/* Divider */}
          <div className="my-6 flex items-center gap-4">
            <div className="flex-1 h-px bg-neutral-200" />
            <span className="text-sm text-neutral-500">atau</span>
            <div className="flex-1 h-px bg-neutral-200" />
          </div>

          {/* OAuth 2.0 + OpenID Connect SSO Option */}
          <div className="mb-6">
            <a
              href={`/api/auth/oidc/login?redirect=${encodeURIComponent(redirectTo)}`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-emerald-200 bg-emerald-50/60 hover:bg-emerald-100/70 text-emerald-800 font-semibold text-sm transition"
            >
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Masuk dengan OAuth 2.0 / OIDC SSO
            </a>
          </div>

          {/* Register Link */}
          <div className="text-center">
            <p className="text-neutral-600">
              Belum punya akun?{" "}
              <Link
                href="/register"
                className="text-emerald-600 hover:text-emerald-700 font-bold"
              >
                Daftar sekarang
              </Link>
            </p>
          </div>

          {/* Additional Info */}
          <div className="mt-6 p-4 bg-neutral-50 rounded-xl border border-neutral-200">
            <p className="text-xs text-neutral-500 text-center">
              Hubungi pengajar atau admin jika kamu lupa password atau mengalami
              masalah saat login.
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="py-4 text-center">
        <p className="text-xs text-neutral-500">
          © 2024 AlifBaBa. Aplikasi belajar Islam untuk anak-anak.
        </p>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
