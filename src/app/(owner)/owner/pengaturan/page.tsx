'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Send,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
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
  const [phone, setPhone] = React.useState('');
  const [newOwnerPin, setNewOwnerPin] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  // Verified Email & Phone change (2-step OTP)
  const [newContactEmail, setNewContactEmail] = React.useState('');
  const [newContactPhone, setNewContactPhone] = React.useState('');
  const [verifyChannel, setVerifyChannel] = React.useState<'email' | 'phone'>(
    'email'
  );
  const [currentPasswordForVerify, setCurrentPasswordForVerify] =
    React.useState('');
  const [requestingOtp, setRequestingOtp] = React.useState(false);
  const [pendingVerify, setPendingVerify] = React.useState<{
    channel: 'email' | 'phone';
    targetMasked: string;
    expiresAt: string;
    deliveryMode: 'email_sent' | 'standalone';
    verificationCode?: string;
  } | null>(null);
  const [otpInput, setOtpInput] = React.useState('');
  const [confirmingOtp, setConfirmingOtp] = React.useState(false);
  const [contactError, setContactError] = React.useState<string | null>(null);
  const [contactSuccess, setContactSuccess] = React.useState<string | null>(
    null
  );

  // Secondary Owner accounts sharing Owner PIN
  const [ownerAccounts, setOwnerAccounts] = React.useState<
    Array<{
      id: string;
      fullName: string;
      email: string | null;
      isActive: boolean;
      createdAt: string;
    }>
  >([]);
  const [newOwnerName, setNewOwnerName] = React.useState('');
  const [newOwnerEmail, setNewOwnerEmail] = React.useState('');
  const [newOwnerPwd, setNewOwnerPwd] = React.useState('');
  const [creatingOwner, setCreatingOwner] = React.useState(false);
  const [ownerCreateError, setOwnerCreateError] = React.useState<string | null>(
    null
  );
  const [ownerCreateSuccess, setOwnerCreateSuccess] = React.useState<
    string | null
  >(null);
  const [deletingOwnerId, setDeletingOwnerId] = React.useState<string | null>(
    null
  );
  const [confirmDeleteOwnerId, setConfirmDeleteOwnerId] = React.useState<
    string | null
  >(null);

  const handleDeleteOwnerAccount = async (accId: string) => {
    if (deletingOwnerId) return;
    setDeletingOwnerId(accId);
    setOwnerCreateError(null);
    setOwnerCreateSuccess(null);
    try {
      await apiFetch(`/api/internal/owner/accounts/${accId}`, {
        method: 'DELETE',
      });
      setConfirmDeleteOwnerId(null);
      setOwnerCreateSuccess('Akun Owner berhasil dihapus.');
      await loadAccounts();
    } catch (err) {
      setOwnerCreateError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menghapus akun Owner.'
      );
    } finally {
      setDeletingOwnerId(null);
    }
  };

  const loadAccounts = React.useCallback(async () => {
    try {
      const res = await apiFetch<{
        accounts: Array<{
          id: string;
          fullName: string;
          email: string | null;
          isActive: boolean;
          createdAt: string;
        }>;
      }>('/api/internal/owner/accounts');
      setOwnerAccounts(res.accounts || []);
    } catch {
      // Non-blocking fallback
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{
          profile: { fullName: string; email: string | null; phone?: string };
        }>('/api/internal/owner/settings/security');
        if (!active) return;
        setFullName(res.profile.fullName || '');
        setEmail(res.profile.email || '');
        setPhone(res.profile.phone || '');
      } catch {
        // Non-blocking fallback
      }
    })();
    void loadAccounts();
    return () => {
      active = false;
    };
  }, [loadAccounts]);

  const handleCreateOwnerAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingOwner) return;
    setOwnerCreateError(null);
    setOwnerCreateSuccess(null);

    if (!newOwnerName.trim() || !newOwnerEmail.trim() || newOwnerPwd.length < 8) {
      setOwnerCreateError(
        'Nama, Email, dan Password (minimal 8 karakter) wajib diisi.'
      );
      return;
    }

    setCreatingOwner(true);
    try {
      const res = await apiFetch<{
        account: { fullName: string; email: string };
      }>('/api/internal/owner/accounts', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newOwnerName.trim(),
          email: newOwnerEmail.trim(),
          password: newOwnerPwd,
        }),
      });
      setNewOwnerName('');
      setNewOwnerEmail('');
      setNewOwnerPwd('');
      setOwnerCreateSuccess(
        `Akun Owner "${res.account.fullName}" (${res.account.email}) berhasil dibuat dan otomatis memakai PIN Owner yang sama.`
      );
      await loadAccounts();
    } catch (err) {
      setOwnerCreateError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menambahkan akun Owner baru.'
      );
    } finally {
      setCreatingOwner(false);
    }
  };

  const handleRequestContactOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requestingOtp) return;
    setContactError(null);
    setContactSuccess(null);

    if (!newContactEmail.trim() && !newContactPhone.trim()) {
      setContactError(
        'Masukkan Email baru dan/atau Nomor HP baru terlebih dahulu.'
      );
      return;
    }
    if (!currentPasswordForVerify) {
      setContactError('Masukkan Password Owner saat ini untuk keamanan.');
      return;
    }

    setRequestingOtp(true);
    try {
      const res = await apiFetch<{
        channel: 'email' | 'phone';
        targetMasked: string;
        expiresAt: string;
        deliveryMode: 'email_sent' | 'standalone';
        verificationCode?: string;
      }>('/api/internal/owner/settings/contact-verification', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: currentPasswordForVerify,
          newEmail: newContactEmail.trim() || undefined,
          newPhone: newContactPhone.trim() || undefined,
          channel: verifyChannel,
        }),
      });
      setPendingVerify(res);
      setOtpInput('');
      setCurrentPasswordForVerify('');
    } catch (err) {
      setContactError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menerbitkan kode verifikasi.'
      );
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleConfirmContactOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmingOtp) return;
    setContactError(null);
    setContactSuccess(null);

    const cleanedOtp = otpInput.replace(/\D/g, '').slice(0, 6);
    if (cleanedOtp.length !== 6) {
      setContactError('Masukkan 6 digit angka kode verifikasi.');
      return;
    }

    setConfirmingOtp(true);
    try {
      const res = await apiFetch<{
        updated: boolean;
        email: string;
        phone: string;
      }>('/api/internal/owner/settings/contact-verification', {
        method: 'PUT',
        body: JSON.stringify({ otpCode: cleanedOtp }),
      });
      setEmail(res.email || '');
      setPhone(res.phone || '');
      setNewContactEmail('');
      setNewContactPhone('');
      setOtpInput('');
      setPendingVerify(null);
      setContactSuccess(
        'Verifikasi berhasil! Email dan/atau Nomor HP Owner sudah diperbarui.'
      );
      await loadAccounts();
    } catch (err) {
      setContactError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memverifikasi kode OTP.'
      );
    } finally {
      setConfirmingOtp(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (
      !fullName.trim() &&
      !newOwnerPin.trim() &&
      !newPassword.trim()
    ) {
      setErrorMsg('Isi perubahan nama, PIN, atau password Owner terlebih dahulu.');
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/internal/owner/settings/security', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim() || undefined,
          newOwnerPin: newOwnerPin.trim() || undefined,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      setNewOwnerPin('');
      setNewPassword('');
      setSuccessMsg(
        'Nama, PIN, dan/atau password Owner berhasil diperbarui.'
      );
      await loadAccounts();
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
          <span className="font-bold">Aplikasi</span>
        </h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            Akun Owner (Nama, PIN &amp; Password)
          </CardTitle>
          <CardDescription>
            Ubah nama Owner, PIN akses, atau password langsung di sini. Untuk
            mengganti Email atau Nomor HP, gunakan bagian verifikasi di bawah.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 py-3 text-xs">
              <div>
                <p className="text-[#6B6B68] flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5" />
                  Email Terdaftar Saat Ini
                </p>
                <p className="font-semibold text-[#111111] mt-0.5 truncate">
                  {email || '-'}
                </p>
              </div>
              <div>
                <p className="text-[#6B6B68] flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5" />
                  Nomor HP Terdaftar Saat Ini
                </p>
                <p className="font-semibold text-[#111111] mt-0.5 truncate tabular-nums">
                  {phone || '-'}
                </p>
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
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4" />
            Ganti Email &amp; Nomor HP Owner (Dengan Verifikasi)
          </CardTitle>
          <CardDescription>
            Perubahan Email login dan/atau Nomor HP Owner dilindungi verifikasi
            2 tahap (Password Owner + kode OTP 6 digit via Email atau Nomor HP).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!pendingVerify ? (
            <form onSubmit={handleRequestContactOtp} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    <Mail className="inline h-3.5 w-3.5 mr-1" />
                    Email Baru (opsional jika hanya ganti HP)
                  </label>
                  <Input
                    type="email"
                    value={newContactEmail}
                    onChange={(e) => setNewContactEmail(e.target.value)}
                    placeholder={email || 'emailbaru@gmail.com'}
                    disabled={requestingOtp}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    <Phone className="inline h-3.5 w-3.5 mr-1" />
                    Nomor HP Baru (opsional jika hanya ganti Email)
                  </label>
                  <Input
                    type="tel"
                    inputMode="tel"
                    value={newContactPhone}
                    onChange={(e) => setNewContactPhone(e.target.value)}
                    placeholder={phone || '0812xxxxxxxx'}
                    className="tabular-nums"
                    disabled={requestingOtp}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Metode Verifikasi
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={requestingOtp}
                    onClick={() => setVerifyChannel('email')}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors ${
                      verifyChannel === 'email'
                        ? 'border-[#111111] bg-[#111111] text-white'
                        : 'border-[#EAEAE8] bg-[#FAFAF9] text-[#6B6B68] hover:text-[#111111]'
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Verifikasi via Email
                  </button>
                  <button
                    type="button"
                    disabled={requestingOtp}
                    onClick={() => setVerifyChannel('phone')}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors ${
                      verifyChannel === 'phone'
                        ? 'border-[#111111] bg-[#111111] text-white'
                        : 'border-[#EAEAE8] bg-[#FAFAF9] text-[#6B6B68] hover:text-[#111111]'
                    }`}
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Verifikasi via Nomor HP
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  <Lock className="inline h-3.5 w-3.5 mr-1" />
                  Password Owner Saat Ini *
                </label>
                <Input
                  type="password"
                  value={currentPasswordForVerify}
                  onChange={(e) => setCurrentPasswordForVerify(e.target.value)}
                  placeholder="Masukkan password login Owner saat ini"
                  required
                  disabled={requestingOtp}
                />
              </div>

              {contactError && (
                <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{contactError}</span>
                </div>
              )}

              {contactSuccess && (
                <div className="flex items-start gap-2 rounded-2xl border border-[#DCFCE7] bg-[#ECFDF3] px-3.5 py-2.5 text-xs text-[#166534]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{contactSuccess}</span>
                </div>
              )}

              <Button type="submit" disabled={requestingOtp}>
                <Send className="h-4 w-4" />
                {requestingOtp
                  ? 'Mengirim Kode...'
                  : 'Kirim Kode Verifikasi'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleConfirmContactOtp} className="space-y-4">
              <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4 space-y-2 text-xs">
                <p className="font-semibold text-[#111111]">
                  Tahap 2 — Masukkan Kode Verifikasi (Berlaku 10 Menit)
                </p>
                {pendingVerify.deliveryMode === 'email_sent' ? (
                  <p className="text-[#6B6B68]">
                    Kode verifikasi 6 digit telah dikirim ke{' '}
                    <strong>{pendingVerify.targetMasked}</strong>. Periksa
                    kotak masuk atau folder spam email Anda.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[#6B6B68]">
                      Verifikasi tujuan ({pendingVerify.channel === 'email' ? 'Email' : 'Nomor HP'}):{' '}
                      <strong>{pendingVerify.targetMasked}</strong>. Karena
                      aplikasi berjalan mandiri tanpa gateway SMS/Email
                      eksternal, gunakan kode OTP sekali pakai berikut:
                    </p>
                    {pendingVerify.verificationCode && (
                      <div className="inline-flex items-center gap-2 rounded-xl border border-[#111111]/15 bg-white px-3.5 py-2">
                        <span className="text-[11px] text-[#6B6B68]">
                          Kode Verifikasi:
                        </span>
                        <span className="text-base font-bold tracking-[0.25em] text-[#111111] tabular-nums">
                          {pendingVerify.verificationCode}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Kode Verifikasi 6 Digit *
                </label>
                <Input
                  inputMode="numeric"
                  value={otpInput}
                  onChange={(e) =>
                    setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder="Contoh: 123456"
                  className="text-base font-bold tracking-[0.2em] tabular-nums"
                  required
                  disabled={confirmingOtp}
                />
              </div>

              {contactError && (
                <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{contactError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={confirmingOtp}>
                  <CheckCircle2 className="h-4 w-4" />
                  {confirmingOtp
                    ? 'Memverifikasi...'
                    : 'Verifikasi & Simpan Perubahan'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={confirmingOtp}
                  onClick={() => {
                    setPendingVerify(null);
                    setOtpInput('');
                    setContactError(null);
                  }}
                >
                  Batal / Ulangi
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4" />
            Akun Owner Tambahan (PIN Owner Bersama)
          </CardTitle>
          <CardDescription>
            Tambahkan akun Owner lain dengan email &amp; password masing-masing.
            Semua akun Owner berbagi PIN Owner yang sama di gerbang masuk
            pertama dan memiliki akses penuh ke seluruh cabang.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {ownerAccounts.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#6B6B68]">
                Daftar Akun Owner Terdaftar ({ownerAccounts.length})
              </p>
              <div className="divide-y divide-[#EAEAE8] rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3.5">
                {ownerAccounts.map((acc) => {
                  const isCurrentLogin =
                    Boolean(email) &&
                    acc.email?.toLowerCase() === email.trim().toLowerCase();
                  const isConfirm = confirmDeleteOwnerId === acc.id;
                  const isBusy = deletingOwnerId === acc.id;

                  return (
                    <div
                      key={acc.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#111111] truncate">
                          {acc.fullName}
                        </p>
                        <p className="text-[#6B6B68] truncate">
                          {acc.email || '-'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge variant={acc.isActive ? 'success' : 'secondary'}>
                          {acc.isActive ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                        {!isCurrentLogin && (
                          isConfirm ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => void handleDeleteOwnerAccount(acc.id)}
                                className="h-7 px-2 text-[11px] bg-[#991B1B] hover:bg-[#7F1D1D] text-white"
                              >
                                {isBusy ? 'Menghapus...' : 'Ya, Hapus'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteOwnerId(null)}
                                className="h-7 px-2 text-[11px]"
                              >
                                Batal
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmDeleteOwnerId(acc.id)}
                              className="h-7 px-2 text-[11px] text-[#991B1B] border-[#FECACA] hover:bg-[#FEF2F2]"
                            >
                              <Trash2 className="h-3 w-3" />
                              Hapus
                            </Button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleCreateOwnerAccount} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Nama Owner Baru *
                </label>
                <Input
                  value={newOwnerName}
                  onChange={(e) => setNewOwnerName(e.target.value)}
                  placeholder="Contoh: Owner 2 / Partner"
                  required
                  disabled={creatingOwner}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                  Email Login Owner Baru *
                </label>
                <Input
                  type="email"
                  value={newOwnerEmail}
                  onChange={(e) => setNewOwnerEmail(e.target.value)}
                  placeholder="owner2@gmail.com"
                  required
                  disabled={creatingOwner}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                Password Login (minimal 8 karakter) *
              </label>
              <Input
                type="password"
                value={newOwnerPwd}
                onChange={(e) => setNewOwnerPwd(e.target.value)}
                placeholder="Minimal 8 karakter"
                required
                disabled={creatingOwner}
              />
            </div>

            {ownerCreateError && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{ownerCreateError}</span>
              </div>
            )}

            {ownerCreateSuccess && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#DCFCE7] bg-[#ECFDF3] px-3.5 py-2.5 text-xs text-[#166534]">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{ownerCreateSuccess}</span>
              </div>
            )}

            <Button type="submit" variant="outline" disabled={creatingOwner}>
              <UserPlus className="h-4 w-4" />
              {creatingOwner ? 'Menambahkan...' : 'Tambah Akun Owner'}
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
