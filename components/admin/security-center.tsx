"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  Lock,
  KeyRound,
  FileSearch,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { RBAC_ROLE_PERMISSIONS, type SystemRole } from "@/lib/security/rbac";

interface AuditEntry {
  id: string;
  timestamp: string;
  actor_id: string;
  actor_username: string;
  actor_role: string;
  auth_method: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  decision: "ALLOW" | "DENY";
  policy_id: string;
  status: "SUCCESS" | "FAILURE" | "BLOCKED";
  ip_address: string;
  prev_hash: string;
  entry_hash: string;
}

interface VerificationState {
  valid: boolean;
  totalEntries: number;
  brokenAtIndex: number | null;
  message: string;
}

interface CryptoTestResult {
  algorithm: string;
  plaintext: string;
  ciphertext: string;
  decryptedVerification: string;
  scryptPasswordHash: string;
  sha256Digest: string;
}

export function SecurityCenter() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [verification, setVerification] = useState<VerificationState | null>(null);
  const [loadingAudit, setLoadingAudit] = useState(true);
  const [filterDecision, setFilterDecision] = useState<"ALL" | "ALLOW" | "DENY">("ALL");

  // Live crypto demo state
  const [samplePlaintext, setSamplePlaintext] = useState("siswa1@alifbaba.local");
  const [samplePassword, setSamplePassword] = useState("siswa123");
  const [cryptoResult, setCryptoResult] = useState<CryptoTestResult | null>(null);
  const [testingCrypto, setTestingCrypto] = useState(false);

  const fetchAuditLogs = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const res = await fetch("/api/audit?limit=150", { cache: "no-store" });
      if (!res.ok) throw new Error("Gagal mengambil audit log");
      const data = await res.json();
      setLogs(data.logs || []);
      setVerification(data.verification || null);
    } catch (err) {
      console.error(err);
      toast.error("Gagal memuat Audit Trail");
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    fetchAuditLogs();
  }, [fetchAuditLogs]);

  const handleTestCrypto = async () => {
    setTestingCrypto(true);
    try {
      const res = await fetch("/api/security/demo-crypto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plaintext: samplePlaintext,
          passwordSample: samplePassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menguji enkripsi");
      setCryptoResult(data);
      toast.success("Enkripsi AES-256-GCM & Hash scrypt berhasil diuji!");
      fetchAuditLogs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menguji kriptografi");
    } finally {
      setTestingCrypto(false);
    }
  };

  const filteredLogs = logs.filter((log) =>
    filterDecision === "ALL" ? true : log.decision === filterDecision
  );

  const roles: SystemRole[] = ["guest", "student", "teacher", "superadmin"];

  return (
    <div className="space-y-6">
      {/* Integrity Banner */}
      <div
        className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          verification?.valid
            ? "bg-emerald-50 border-emerald-200 text-emerald-900"
            : "bg-amber-50 border-amber-200 text-amber-900"
        }`}
      >
        <div className="flex items-start gap-3">
          {verification?.valid ? (
            <ShieldCheck className="h-6 w-6 text-emerald-600 mt-0.5 flex-shrink-0" />
          ) : (
            <ShieldAlert className="h-6 w-6 text-amber-600 mt-0.5 flex-shrink-0" />
          )}
          <div>
            <p className="font-bold text-sm">
              Audit Trail Integrity Check (SHA-256 Hash Chain)
            </p>
            <p className="text-xs opacity-90">
              {verification?.message || "Memeriksa rantai hash audit log..."}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={fetchAuditLogs}
          disabled={loadingAudit}
          className="bg-white"
        >
          <RefreshCw className={`h-4 w-4 mr-1.5 ${loadingAudit ? "animate-spin" : ""}`} />
          Verifikasi Ulang
        </Button>
      </div>

      {/* Live Audit Trail Table */}
      <Card>
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <FileSearch className="h-5 w-5 text-emerald-600" />
            Live Audit Trail ({filteredLogs.length} event)
          </CardTitle>
          <div className="flex items-center gap-1.5">
            {(["ALL", "ALLOW", "DENY"] as const).map((mode) => (
              <Button
                key={mode}
                size="sm"
                variant={filterDecision === mode ? "default" : "outline"}
                onClick={() => setFilterDecision(mode)}
                className="text-xs h-7 px-2.5"
              >
                {mode}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {loadingAudit ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            </div>
          ) : filteredLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              Belum ada aktivitas tercatat pada filter ini.
            </p>
          ) : (
            <div className="border rounded-lg overflow-x-auto max-h-[380px]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Waktu</TableHead>
                    <TableHead className="text-xs">Aktor (Role / Auth)</TableHead>
                    <TableHead className="text-xs">Aksi</TableHead>
                    <TableHead className="text-xs">Policy (RBAC/ABAC)</TableHead>
                    <TableHead className="text-xs">Keputusan</TableHead>
                    <TableHead className="text-xs">Entry Hash (SHA-256)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.slice(0, 50).map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="text-xs whitespace-nowrap">
                        {new Date(entry.timestamp).toLocaleString("id-ID")}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-semibold">{entry.actor_username}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {entry.actor_role} · {entry.auth_method}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-mono">
                        {entry.action}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-muted-foreground">
                        {entry.policy_id}
                      </TableCell>
                      <TableCell className="text-xs">
                        {entry.decision === "ALLOW" ? (
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            ALLOW
                          </Badge>
                        ) : (
                          <Badge variant="destructive">
                            <XCircle className="h-3 w-3 mr-1" />
                            DENY
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-[11px] font-mono text-muted-foreground">
                        {entry.entry_hash.slice(0, 14)}…
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Encryption + OIDC Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Lock className="h-5 w-5 text-emerald-600" />
              Uji Enkripsi (AES-256-GCM & scrypt)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Data Sensitif / PII (diuji dengan AES-256-GCM)
              </label>
              <Input
                value={samplePlaintext}
                onChange={(e) => setSamplePlaintext(e.target.value)}
                placeholder="Contoh: siswa1@alifbaba.local"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Sample Password (diuji dengan scrypt + random salt)
              </label>
              <Input
                value={samplePassword}
                onChange={(e) => setSamplePassword(e.target.value)}
                placeholder="Contoh: siswa123"
              />
            </div>
            <Button
              onClick={handleTestCrypto}
              disabled={testingCrypto}
              size="sm"
              className="w-full"
            >
              {testingCrypto ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4 mr-1.5" />
              )}
              Jalankan Enkripsi & Hashing Server
            </Button>

            {cryptoResult && (
              <div className="p-3 rounded-lg bg-slate-50 border text-[11px] font-mono space-y-1.5 break-all">
                <div>
                  <span className="font-bold text-slate-700">AES-256-GCM Ciphertext: </span>
                  {cryptoResult.ciphertext}
                </div>
                <div>
                  <span className="font-bold text-emerald-700">Decrypted Verify: </span>
                  {cryptoResult.decryptedVerification}
                </div>
                <div>
                  <span className="font-bold text-slate-700">scrypt Hash: </span>
                  {cryptoResult.scryptPasswordHash}
                </div>
                <div>
                  <span className="font-bold text-slate-700">SHA-256 Digest: </span>
                  {cryptoResult.sha256Digest}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* RBAC & OIDC Summary */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              Ringkasan RBAC, ABAC & OIDC Endpoints
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Matriks RBAC Seluruh Aktor:
              </p>
              <div className="space-y-1.5">
                {roles.map((role) => (
                  <div
                    key={role}
                    className="p-2 rounded-lg border bg-slate-50/70 text-xs flex flex-col gap-1"
                  >
                    <span className="font-bold uppercase text-emerald-700">{role}</span>
                    <span className="text-[11px] text-muted-foreground font-mono">
                      {RBAC_ROLE_PERMISSIONS[role].join(", ")}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t space-y-1.5">
              <p className="text-xs font-semibold text-slate-700">
                Endpoint OAuth 2.0 & OpenID Connect Lokal:
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                <a
                  href="/.well-known/openid-configuration"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-mono"
                >
                  /.well-known/openid-configuration
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="/api/oauth/jwks"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-mono"
                >
                  /api/oauth/jwks
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
