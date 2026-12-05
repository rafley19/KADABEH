'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export default function OwnerSettingsPage() {
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [newOwnerPin, setNewOwnerPin] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{
          profile: { fullName: string; email: string | null };
        }>('/api/internal/owner/settings/security');
        if (!active) return;
        setFullName(res.profile.fullName || '');
        setEmail(res.profile.email || '');
      } catch {
        // Non-blocking fallback
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (
      !fullName.trim() &&
      !email.trim() &&
      !newOwnerPin.trim() &&
      !newPassword.trim()
    ) {
      setErrorMsg('Isi perubahan akun Owner terlebih dahulu.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/internal/owner/settings/security', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim() || undefined,
          email: email.trim() || undefined,
          newOwnerPin: newOwnerPin.trim() || undefined,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      setNewOwnerPin('');
      setNewPassword('');
      setSuccessMsg(
        'Profil, email, PIN, dan/atau password Owner berhasil diperbarui.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memperbarui akun Owner.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
          Sistem &amp; Keamanan Akun
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
          Pengaturan{' '}
          <span className="font-serif italic font-normal">Aplikasi</span>
        </h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            Akun Owner (Nama, Email, PIN &amp; Password)
          </CardTitle>
          <CardDescription>
            Ubah email login, nama Owner, PIN akses, atau password langsung di
            sini. Perubahan langsung aktif pada login berikutnya.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  <User className="inline h-3.5 w-3.5 mr-1" />
                  Nama Owner
                </label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nama Anda"
                  disabled={saving}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  <Mail className="inline h-3.5 w-3.5 mr-1" />
                  Email Login Owner
                </label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="emailanda@gmail.com"
                  disabled={saving}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                <KeyRound className="inline h-3.5 w-3.5 mr-1" />
                PIN Owner Baru (4–12 digit angka, opsional)
              </label>
              <Input
                type="password"
                inputMode="numeric"
                value={newOwnerPin}
                onChange={(e) =>
                  setNewOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 12))
                }
                placeholder="Kosongkan jika tidak ingin mengubah PIN"
                className="tabular-nums"
                disabled={saving}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                <Lock className="inline h-3.5 w-3.5 mr-1" />
                Password Login Owner Baru (minimal 8 karakter, opsional)
              </label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Kosongkan jika tidak ingin mengubah password"
                disabled={saving}
              />
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#DCFCE7] bg-[#ECFDF3] px-3.5 py-2.5 text-xs text-[#166534]">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan Owner'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Standar Sistem Aktif</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-[#6B6B68] space-y-1.5">
          <p>• Zona Waktu: <strong>Asia/Jakarta (WIB)</strong></p>
          <p>• Mata Uang: <strong>Rupiah (IDR)</strong> dengan aritmetika desimal presisi</p>
          <p>• Batas Revisi Transaksi Karyawan: <strong>24 Jam</strong> sejak transaksi dibuat</p>
          <p>• Mode Operasional: <strong>Aplikasi Mandiri</strong> (tanpa Omnichannel / WhatsApp API / Payment Gateway)</p>
        </CardContent>
      </Card>
    </div>
  );
}
