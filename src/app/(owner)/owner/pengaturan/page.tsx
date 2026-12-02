'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Lock, ShieldCheck } from 'lucide-react';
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
  const [newOwnerPin, setNewOwnerPin] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!newOwnerPin.trim() && !newPassword.trim()) {
      setErrorMsg('Isi PIN Owner baru atau Password baru terlebih dahulu.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/internal/owner/settings/security', {
        method: 'POST',
        body: JSON.stringify({
          newOwnerPin: newOwnerPin.trim() || undefined,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      setNewOwnerPin('');
      setNewPassword('');
      setSuccessMsg('Pengaturan keamanan Owner berhasil diperbarui.');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memperbarui keamanan Owner.'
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
            Keamanan PIN &amp; Password Owner
          </CardTitle>
          <CardDescription>
            Disimpan dalam bentuk hash aman (`bcryptjs`). Perubahan langsung
            berlaku pada login berikutnya.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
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
              {saving ? 'Menyimpan...' : 'Simpan Keamanan Owner'}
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
