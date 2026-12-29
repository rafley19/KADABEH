'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Printer,
} from 'lucide-react';
import { apiFetch, apiUploadImage, ApiClientError } from '@/lib/utils/api-client';
import {
  DUMMY_RECEIPT_PREVIEW,
  ThermalReceiptPaper,
} from '@/components/pos/ThermalReceipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface ReceiptSettingsData {
  businessName: string;
  logoUrl: string;
  showLogo: boolean;
  address: string;
  phone: string;
  footerMessage: string;
  paperWidthMm: '58' | '80';
}

export default function OwnerReceiptSettingsPage() {
  const [branches, setBranches] = React.useState<
    Array<{ id: string; code: string; name: string }>
  >([]);
  const [selectedBranchId, setSelectedBranchId] = React.useState<string>('');
  const [selectedBranchName, setSelectedBranchName] =
    React.useState<string>('Cabang Utama');
  const [form, setForm] = React.useState<ReceiptSettingsData>({
    businessName: 'KANDANG AYAM BABEH',
    logoUrl: '',
    showLogo: false,
    address: '',
    phone: '',
    footerMessage:
      'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.',
    paperWidthMm: '58',
  });
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [uploadingLogo, setUploadingLogo] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);

  const loadSettings = React.useCallback(async (branchIdParam?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = branchIdParam
        ? `?branchId=${encodeURIComponent(branchIdParam)}`
        : '';
      const res = await apiFetch<{
        branches: Array<{ id: string; code: string; name: string }>;
        branchId: string | null;
        branchName: string;
        settings: ReceiptSettingsData;
      }>(`/api/internal/owner/receipt-settings${qs}`);
      setBranches(res.branches || []);
      if (res.branchId) setSelectedBranchId(res.branchId);
      setSelectedBranchName(res.branchName || 'Cabang Utama');
      if (res.settings) {
        setForm({
          businessName: res.settings.businessName || 'KANDANG AYAM BABEH',
          logoUrl: res.settings.logoUrl || '',
          showLogo: Boolean(res.settings.showLogo),
          address: res.settings.address || '',
          phone: res.settings.phone || '',
          footerMessage:
            res.settings.footerMessage ||
            'Terima kasih telah berbelanja. Simpan struk ini sebagai bukti transaksi.',
          paperWidthMm: res.settings.paperWidthMm === '80' ? '80' : '58',
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat pengaturan struk.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  React.useEffect(() => {
    const onBranchChanged = (ev: Event) => {
      const nextId = (ev as CustomEvent<{ branchId?: string }>).detail
        ?.branchId;
      if (nextId) {
        setSelectedBranchId(nextId);
        void loadSettings(nextId);
      }
    };
    window.addEventListener('owner-branch-changed', onBranchChanged);
    return () =>
      window.removeEventListener('owner-branch-changed', onBranchChanged);
  }, [loadSettings]);

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setErrorMsg(null);
    try {
      const res = await apiUploadImage(file, 'receipt-logos');
      setForm((prev) => ({ ...prev, logoUrl: res.url, showLogo: true }));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengunggah logo struk.'
      );
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/internal/owner/receipt-settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          branchId: selectedBranchId || undefined,
        }),
      });
      setSuccessMsg(
        'Pengaturan struk tersimpan dan otomatis diterapkan pada transaksi berikutnya.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan pengaturan struk.'
      );
    } finally {
      setSaving(false);
    }
  };

  const livePreviewReceipt = React.useMemo(
    () => ({
      ...DUMMY_RECEIPT_PREVIEW,
      branchName: selectedBranchName,
      branchAddress: form.address,
      branchPhone: form.phone,
      store: {
        ...form,
        logoUrl: form.logoUrl || (form.showLogo ? '/logo-kandang-babeh.png' : ''),
      },
    }),
    [form, selectedBranchName]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Printer Thermal 58 mm &amp; 80 mm
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
            Pengaturan{' '}
            <span className="font-bold">Struk</span>
          </h1>
          <p className="text-xs text-[#6B6B68] mt-1">
            Atur detail alamat, telepon, dan format struk masing-masing cabang.
          </p>
        </div>

        {branches.length > 0 && (
          <div className="min-w-[220px]">
            <label className="block text-[11px] font-medium text-[#6B6B68] mb-1">
              Cabang
            </label>
            <select
              value={selectedBranchId}
              onChange={async (e) => {
                const nextId = e.target.value;
                setSelectedBranchId(nextId);
                setSuccessMsg(null);
                try {
                  await apiFetch('/api/internal/owner/active-branch', {
                    method: 'PATCH',
                    body: JSON.stringify({ branchId: nextId }),
                  });
                  window.dispatchEvent(
                    new CustomEvent('owner-branch-changed', {
                      detail: { branchId: nextId },
                    })
                  );
                } catch {
                  // Non-blocking fallback
                }
                void loadSettings(nextId);
              }}
              className="h-10 w-full rounded-2xl border border-[#EAEAE8] bg-white px-3 text-sm font-medium text-[#111111]"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <Card className="p-10 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat pengaturan struk...
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle>Identitas &amp; Format Struk</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Nama Toko di Header Struk *
                  </label>
                  <Input
                    value={form.businessName}
                    onChange={(e) =>
                      setForm({ ...form, businessName: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Alamat Toko
                  </label>
                  <Input
                    value={form.address}
                    onChange={(e) =>
                      setForm({ ...form, address: e.target.value })
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Nomor Telepon / WhatsApp Toko
                  </label>
                  <Input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1">
                    Pesan Penutup (Footer Struk)
                  </label>
                  <Input
                    value={form.footerMessage}
                    onChange={(e) =>
                      setForm({ ...form, footerMessage: e.target.value })
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                    Ukuran Kertas Thermal Bawaan
                  </label>
                  <div className="flex gap-2">
                    {(['58', '80'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setForm({ ...form, paperWidthMm: w })}
                        className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                          form.paperWidthMm === w
                            ? 'bg-[#111111] text-white'
                            : 'bg-[#F5F5F4] text-[#6B6B68] border border-[#EAEAE8]'
                        }`}
                      >
                        Thermal {w} mm
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#EAEAE8] bg-[#FAFAF9] px-3.5 py-1.5 text-xs font-medium text-[#111111]">
                      <ImagePlus className="h-3.5 w-3.5" />
                      {uploadingLogo
                        ? 'Mengunggah Logo...'
                        : 'Upload Logo Struk (Opsional)'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingLogo}
                        onChange={handleUploadLogo}
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[#111111] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.showLogo}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            showLogo: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 accent-[#111111]"
                      />
                      Tampilkan Logo di Struk
                    </label>
                  </div>
                  {form.showLogo && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 py-2">
                      <div className="flex items-center gap-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={form.logoUrl || '/logo-kandang-babeh.png'}
                          alt="Logo Struk Aktif"
                          className="h-8 w-8 rounded-lg object-contain bg-white border border-[#EAEAE8] p-0.5"
                        />
                        <span className="text-[11px] text-[#6B6B68]">
                          {form.logoUrl && form.logoUrl !== '/logo-kandang-babeh.png'
                            ? 'Memakai logo custom yang diunggah'
                            : 'Memakai logo bawaan Kandang Ayam Babeh'}
                        </span>
                      </div>
                      {form.logoUrl &&
                        form.logoUrl !== '/logo-kandang-babeh.png' && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({ ...prev, logoUrl: '' }))
                            }
                            className="text-[11px] font-medium text-[#6B6B68] underline hover:text-[#111111]"
                          >
                            Pakai Logo Bawaan
                          </button>
                        )}
                    </div>
                  )}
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

                <div className="flex gap-2">
                  <Button type="submit" disabled={saving || uploadingLogo}>
                    {saving ? 'Menyimpan...' : 'Simpan Pengaturan Struk'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => window.print()}
                  >
                    <Printer className="h-4 w-4" />
                    Uji Cetak ({form.paperWidthMm}mm)
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#6B6B68] text-center">
              Live Preview Struk ({form.paperWidthMm} mm)
            </p>
            <ThermalReceiptPaper
              receipt={livePreviewReceipt}
              paperWidth={form.paperWidthMm}
              printable
            />
          </div>
        </div>
      )}
    </div>
  );
}
