"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Shield, Lock, CheckCircle2, User, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

function ConsentContent() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get("client_id") || "alifbaba-web-client";
  const redirectUri = searchParams.get("redirect_uri") || "";
  const scope = searchParams.get("scope") || "openid profile email role";
  const state = searchParams.get("state") || "";
  const nonce = searchParams.get("nonce") || "";
  const codeChallenge = searchParams.get("code_challenge") || "";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const scopes = scope.split(" ").filter(Boolean);

  const submitDecision = async (
    decision: "approve" | "deny",
    mode: "credentials" | "demo_actor" = "credentials",
    demoUsername?: string
  ) => {
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/oauth/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId,
          redirectUri,
          scope,
          state,
          nonce,
          codeChallenge,
          decision,
          mode,
          username,
          password,
          demoUsername,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Gagal memproses otorisasi OIDC");
        setIsSubmitting(false);
        return;
      }

      window.location.href = data.redirectTo;
    } catch {
      toast.error("Terjadi kesalahan jaringan saat otorisasi OIDC");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-emerald-50 flex items-center justify-center p-4">
      <Card className="w-full max-w-lg shadow-lg border-2">
        <CardHeader className="border-b bg-slate-50/70">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center text-white">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-lg">AlifBaBa OAuth 2.0 & OIDC Provider</CardTitle>
                <p className="text-xs text-neutral-500">
                  Authorization Code Flow + PKCE (S256)
                </p>
              </div>
            </div>
            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
              OIDC 1.0
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="p-6 space-y-5">
          {/* Client & Scope Info */}
          <div className="p-3.5 rounded-xl bg-slate-50 border space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-neutral-500">Client ID:</span>
              <span className="font-mono font-semibold text-neutral-800">{clientId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-500">PKCE Challenge (S256):</span>
              <span className="font-mono text-neutral-700 truncate max-w-[210px]">
                {codeChallenge || "-"}
              </span>
            </div>
            <div className="pt-1 border-t">
              <span className="text-neutral-500 block mb-1.5">Scopes Diminta:</span>
              <div className="flex flex-wrap gap-1.5">
                {scopes.map((s) => (
                  <Badge key={s} variant="secondary" className="font-mono text-[11px]">
                    <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-600" />
                    {s}
                  </Badge>
                ))}
              </div>
            </div>
          </div>

          {/* Standard Credential Login at IdP */}
          <div className="space-y-3">
            <p className="text-sm font-semibold text-neutral-800 flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-emerald-600" />
              Masuk dengan Akun AlifBaBa
            </p>
            <div className="space-y-2">
              <div className="relative">
                <User className="h-4 w-4 text-neutral-400 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="Username (contoh: siswa1, guru1, admin)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  disabled={isSubmitting}
                />
              </div>
              <div className="relative">
                <Lock className="h-4 w-4 text-neutral-400 absolute left-3 top-3" />
                <input
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                type="button"
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={isSubmitting || !username || !password}
                onClick={() => submitDecision("approve", "credentials")}
              >
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                Izinkan & Masuk (Authorize)
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => submitDecision("deny")}
              >
                Tolak
              </Button>
            </div>
          </div>

          {/* Quick Local Demo Actors */}
          <div className="pt-4 border-t space-y-2">
            <p className="text-xs font-medium text-neutral-500">
              Quick Demo SSO Lokal (Pilih Aktor untuk Uji OIDC + RBAC/ABAC):
            </p>
            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={() => submitDecision("approve", "demo_actor", "siswa1")}
                className="text-xs"
              >
                Siswa (siswa1)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={() => submitDecision("approve", "demo_actor", "guru1")}
                className="text-xs"
              >
                Pengajar (guru1)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={() => submitDecision("approve", "demo_actor", "admin")}
                className="text-xs"
              >
                Admin (admin)
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function OAuthConsentPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
        </div>
      }
    >
      <ConsentContent />
    </Suspense>
  );
}
