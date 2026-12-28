'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Landmark,
  Loader2,
  Minus,
  Package,
  Plus,
  Printer,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/utils/api-client';
import {
  computeOrderLinePricing,
  formatRupiah,
  formatThousandsId,
  parseThousandsDigits,
} from '@/lib/money';
import type { CashierProductView, ProductSaleOption } from '@/server/services/catalog.service';
import type { ReceiptSnapshotData } from '@/server/services/order.service';
import {
  DUMMY_RECEIPT_PREVIEW,
  ReceiptPrintModal,
} from '@/components/pos/ThermalReceipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
}

interface DiscountOption {
  id: string;
  name: string;
  code: string;
  discountType: 'fixed' | 'percentage';
  value: string;
  targetProductId: string | null;
  targetProductName: string | null;
  targetUnitCode: string | null;
  minQtyBase: string | null;
  maxUses: number | null;
  usedCount: number;
}

interface BranchOption {
  id: string;
  code: string;
  name: string;
  address: string;
}

interface ReceiptStorePreview {
  businessName: string;
  logoUrl: string;
  showLogo: boolean;
  address: string;
  phone: string;
}

interface CartItem {
  key: string; // productId:unitId
  productId: string;
  productName: string;
  categoryName: string;
  sku: string;
  unitId: string;
  unitCode: string;
  allowDecimal: boolean;
  isDefaultSaleUnit: boolean;
  toBaseMultiplier: string;
  unitPriceIdr: string;
  qtyInput: string;
  discountCode?: string;
}

function formatQty(val: string): string {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function PosTerminal({
  picName,
  branchName,
  isOwnerPanel = false,
}: {
  picName: string;
  branchName: string;
  isOwnerPanel?: boolean;
}) {
  const [products, setProducts] = React.useState<CashierProductView[]>([]);
  const [categories, setCategories] = React.useState<CategoryItem[]>([]);
  const [availableDiscounts, setAvailableDiscounts] = React.useState<
    DiscountOption[]
  >([]);
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [branchId, setBranchId] = React.useState<string | null>(null);
  const [activeBranchName, setActiveBranchName] =
    React.useState<string>(branchName);
  const [receiptStore, setReceiptStore] =
    React.useState<ReceiptStorePreview | null>(null);
  const [retailMarkupPercent, setRetailMarkupPercent] =
    React.useState<number>(10);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  // Filters
  const [search, setSearch] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState('all');

  // Per-product selected unit on card
  const [unitChoice, setUnitChoice] = React.useState<Record<string, string>>({});

  // Cart & Checkout state
  const [cart, setCart] = React.useState<CartItem[]>([]);
  const [idempotencyKey, setIdempotencyKey] = React.useState<string>(() =>
    createIdempotencyKey()
  );
  const [paymentMethod, setPaymentMethod] = React.useState<
    'cash' | 'qris' | 'bank_transfer'
  >('cash');
  const [cashReceived, setCashReceived] = React.useState('');
  const [notes, setNotes] = React.useState('');

  // Checkout submission & Receipt Modal
  const [submitting, setSubmitting] = React.useState(false);
  const [checkoutError, setCheckoutError] = React.useState<string | null>(null);
  const [receiptModal, setReceiptModal] = React.useState<{
    data: ReceiptSnapshotData;
    isReprint: boolean;
  } | null>(null);
  const [completedPopup, setCompletedPopup] = React.useState<{
    orderNumber: string;
    totalIdr: string;
    paymentMethod: 'cash' | 'bank_transfer' | 'qris';
    changeIdr: string;
  } | null>(null);

  const loadCatalog = React.useCallback(
    async (explicitBranchId?: string | null) => {
      setLoading(true);
      setLoadError(null);
      try {
        const qs = explicitBranchId
          ? `?branchId=${encodeURIComponent(explicitBranchId)}`
          : '';
        const [res, discRes] = await Promise.all([
          apiFetch<{
            branchId: string;
            branchName?: string;
            branches?: BranchOption[];
            receiptStore?: ReceiptStorePreview;
            retailMarkupPercent?: number;
            products: CashierProductView[];
            categories: CategoryItem[];
          }>(`/api/internal/cashier/products${qs}`),
          apiFetch<{ discounts: DiscountOption[] }>(
            '/api/internal/cashier/discounts'
          ).catch(() => ({ discounts: [] })),
        ]);
        setBranchId(res.branchId);
        if (res.branchName) setActiveBranchName(res.branchName);
        if (res.branches && res.branches.length > 0) setBranches(res.branches);
        if (res.receiptStore) setReceiptStore(res.receiptStore);
        if (typeof res.retailMarkupPercent === 'number') {
          setRetailMarkupPercent(res.retailMarkupPercent);
        }
        setProducts(res.products || []);
        setCategories(res.categories || []);
        setAvailableDiscounts(discRes.discounts || []);
      } catch (err) {
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : 'Gagal memuat katalog produk kasir.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  React.useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  React.useEffect(() => {
    if (!isOwnerPanel) return;
    const onBranchChanged = (ev: Event) => {
      const nextId = (ev as CustomEvent<{ branchId?: string }>).detail
        ?.branchId;
      if (nextId) {
        setCart([]);
        void loadCatalog(nextId);
      }
    };
    window.addEventListener('owner-branch-changed', onBranchChanged);
    return () =>
      window.removeEventListener('owner-branch-changed', onBranchChanged);
  }, [isOwnerPanel, loadCatalog]);

  const getSelectedOption = (prod: CashierProductView): ProductSaleOption | null => {
    if (!prod.saleOptions.length) return null;
    const chosenId = unitChoice[prod.id];
    return (
      prod.saleOptions.find((o) => o.unitId === chosenId) ?? prod.saleOptions[0]
    );
  };

  const addToCart = (prod: CashierProductView) => {
    const opt = getSelectedOption(prod);
    if (!opt) return;
    setCheckoutError(null);

    const key = `${prod.id}:${opt.unitId}`;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const next = [...prev];
        const currentQty = new Decimal(next[idx].qtyInput || 0);
        next[idx] = {
          ...next[idx],
          qtyInput: currentQty.plus(1).toString(),
        };
        return next;
      }
      return [
        ...prev,
        {
          key,
          productId: prod.id,
          productName: prod.name,
          categoryName: prod.categoryName,
          sku: prod.sku,
          unitId: opt.unitId,
          unitCode: opt.unitCode,
          allowDecimal: opt.allowDecimal,
          isDefaultSaleUnit: opt.isDefaultSaleUnit,
          toBaseMultiplier: opt.toBaseMultiplier,
          unitPriceIdr: opt.salePriceIdr,
          qtyInput: '1',
        },
      ];
    });
  };

  const updateCartQty = (key: string, nextValue: string) => {
    setCheckoutError(null);
    const normalized = nextValue.replace(',', '.');
    if (normalized !== '' && !/^\d*\.?\d{0,4}$/.test(normalized)) return;
    setCart((prev) =>
      prev.map((item) =>
        item.key === key ? { ...item, qtyInput: normalized } : item
      )
    );
  };

  const stepCartQty = (key: string, delta: number) => {
    setCheckoutError(null);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.key !== key) return item;
          const step = item.allowDecimal && Math.abs(delta) < 1 ? delta : delta;
          const nextVal = new Decimal(item.qtyInput || 0).plus(step);
          if (nextVal.lte(0)) return null;
          return {
            ...item,
            qtyInput: nextVal.toDecimalPlaces(3).toString(),
          };
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const removeCartItem = (key: string) => {
    setCart((prev) => prev.filter((item) => item.key !== key));
  };

  const updateCartItemDiscount = (key: string, nextCode: string) => {
    setCheckoutError(null);
    setCart((prev) =>
      prev.map((item) =>
        item.key === key ? { ...item, discountCode: nextCode } : item
      )
    );
  };

  const clearCart = () => {
    setCart([]);
    setCashReceived('');
    setNotes('');
    setCheckoutError(null);
    setIdempotencyKey(createIdempotencyKey());
  };

  const computeCartItemDiscount = React.useCallback(
    (item: CartItem, lineSubtotal: Decimal): Decimal => {
      const code = (item.discountCode || '').trim().toUpperCase();
      if (!code || lineSubtotal.lte(0)) return new Decimal(0);
      const disc = availableDiscounts.find(
        (d) => d.code.toUpperCase() === code
      );
      if (!disc) return new Decimal(0);
      if (disc.targetProductId && disc.targetProductId !== item.productId) {
        return new Decimal(0);
      }
      const qtyBase = new Decimal(item.qtyInput || 0).times(
        new Decimal(item.toBaseMultiplier || 1)
      );
      if (disc.minQtyBase && qtyBase.lt(new Decimal(disc.minQtyBase))) {
        return new Decimal(0);
      }
      const amt =
        disc.discountType === 'percentage'
          ? lineSubtotal
              .times(new Decimal(disc.value || 0))
              .div(100)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          : new Decimal(disc.value || 0);
      return amt.gt(lineSubtotal) ? lineSubtotal : amt;
    },
    [availableDiscounts]
  );

  const subtotalDec = React.useMemo(() => {
    return cart.reduce((acc, item) => {
      const { lineSubtotal } = computeOrderLinePricing({
        qtyInput: item.qtyInput || 0,
        unitPriceIdr: item.unitPriceIdr || 0,
        unitCode: item.unitCode,
        isDefaultSaleUnit: item.isDefaultSaleUnit,
        markupPercent: retailMarkupPercent,
        categoryName: item.categoryName,
        productName: item.productName,
      });
      return acc.plus(lineSubtotal);
    }, new Decimal(0));
  }, [cart, retailMarkupPercent]);

  const { discountAmountDec, appliedDiscountCodes } = React.useMemo(() => {
    let totalDisc = new Decimal(0);
    const codes: string[] = [];
    for (const item of cart) {
      const { lineSubtotal } = computeOrderLinePricing({
        qtyInput: item.qtyInput || 0,
        unitPriceIdr: item.unitPriceIdr || 0,
        unitCode: item.unitCode,
        isDefaultSaleUnit: item.isDefaultSaleUnit,
        markupPercent: retailMarkupPercent,
        categoryName: item.categoryName,
        productName: item.productName,
      });
      const discAmt = computeCartItemDiscount(item, lineSubtotal);
      if (discAmt.gt(0) && item.discountCode) {
        totalDisc = totalDisc.plus(discAmt);
        if (!codes.includes(item.discountCode)) {
          codes.push(item.discountCode);
        }
      }
    }
    return {
      discountAmountDec: totalDisc.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
      appliedDiscountCodes: codes,
    };
  }, [cart, computeCartItemDiscount, retailMarkupPercent]);

  const finalTotalDec = React.useMemo(() => {
    const total = subtotalDec.minus(discountAmountDec);
    return total.lt(0) ? new Decimal(0) : total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }, [subtotalDec, discountAmountDec]);

  const cashReceivedDec = React.useMemo(() => {
    const clean = cashReceived.replace(/[^\d]/g, '');
    return new Decimal(clean || 0);
  }, [cashReceived]);

  const changeDec = React.useMemo(() => {
    return cashReceivedDec.minus(finalTotalDec);
  }, [cashReceivedDec, finalTotalDec]);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setCheckoutError(null);

    if (cart.length === 0) {
      setCheckoutError('Tambahkan minimal 1 produk ke keranjang.');
      return;
    }

    for (const item of cart) {
      const q = Number(item.qtyInput);
      if (!Number.isFinite(q) || q <= 0) {
        setCheckoutError(`Jumlah untuk "${item.productName}" belum valid.`);
        return;
      }
      if (!item.allowDecimal && !Number.isInteger(q)) {
        setCheckoutError(
          `Satuan ${item.unitCode} pada "${item.productName}" tidak menerima angka desimal.`
        );
        return;
      }
    }

    if (paymentMethod === 'cash') {
      if (cashReceivedDec.lt(finalTotalDec)) {
        setCheckoutError(
          'Nominal uang tunai yang diterima masih kurang dari total belanja.'
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const receipt = await apiFetch<ReceiptSnapshotData>(
        '/api/internal/cashier/orders',
        {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey,
            branchId,
            items: cart.map((c) => ({
              productId: c.productId,
              unitId: c.unitId,
              qtyInput: c.qtyInput,
              discountCode: c.discountCode?.trim() || undefined,
            })),
            paymentMethod,
            amountReceivedIdr:
              paymentMethod === 'cash'
                ? cashReceivedDec.toFixed(2)
                : finalTotalDec.toFixed(2),
            notes: notes.trim() || undefined,
          }),
        }
      );

      clearCart();
      setReceiptModal({ data: receipt, isReprint: false });
      void loadCatalog(branchId);
    } catch (err) {
      setCheckoutError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memproses transaksi. Silakan coba lagi.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'all' && p.categoryId !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  const nowWibPreview = React.useMemo(() => {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());
  }, []);

  return (
    <div className="space-y-4">
      {/* Subtle Top Editorial Greeting */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111111]">
            KATALOG{' '}
            <span className="font-bold">Kasir</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#6B6B68] mt-0.5">
            Halo, <strong className="text-[#111111]">{picName}</strong> •{' '}
            <strong className="text-[#111111]">{activeBranchName}</strong>.
            Pilih item untuk mulai transaksi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwnerPanel && branches.length > 0 && (
            <select
              value={branchId || ''}
              onChange={async (e) => {
                const nextId = e.target.value;
                if (!nextId) return;
                setCart([]);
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
                  // Non-blocking
                }
                void loadCatalog(nextId);
              }}
              aria-label="Pilih cabang operasional Kasir"
              className="h-9 rounded-full border border-[#EAEAE8] bg-white px-3 text-xs font-semibold text-[#111111]"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  Cabang: {b.name}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setReceiptModal({ data: DUMMY_RECEIPT_PREVIEW, isReprint: false })
            }
          >
            <Printer className="h-3.5 w-3.5" />
            Uji Struk 58/80mm
          </Button>
        </div>
      </div>

      {/* Main 2-Panel Editorial Layout (Inspired by HIDDENFOLK Reference) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL: Catalog Grid (7/12 on desktop) */}
        <section className="lg:col-span-7 xl:col-span-8 rounded-3xl border border-[#EAEAE8] bg-white p-5 shadow-[0_2px_10px_rgba(17,17,17,0.03)] space-y-4">
          {/* Search + Category Pills */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative sm:w-64 shrink-0">
              <Search className="h-4 w-4 text-[#9A9A95] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari ayam, telur, SKU..."
                className="pl-10 h-10 rounded-full"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 flex-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                  selectedCategory === 'all'
                    ? 'bg-[#111111] text-white'
                    : 'bg-[#F5F5F4] text-[#6B6B68] hover:text-[#111111]'
                }`}
              >
                Semua Menu
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-[#111111] text-white'
                      : 'bg-[#F5F5F4] text-[#6B6B68] hover:text-[#111111]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          {loadError && (
            <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
          )}

          {loading ? (
            <div className="py-20 flex items-center justify-center gap-2 text-sm text-[#6B6B68]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat produk siap jual...
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F5F4] border border-[#EAEAE8]">
                <Package className="h-5 w-5 text-[#6B6B68]" />
              </div>
              <p className="text-sm font-semibold text-[#111111]">
                Belum ada produk di katalog kasir
              </p>
              <p className="text-xs text-[#6B6B68] max-w-sm mx-auto">
                {isOwnerPanel
                  ? 'Tambahkan produk terlebih dahulu di menu Produk agar muncul di sini.'
                  : 'Minta Owner menambahkan produk dan stok awal di menu Produk.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredProducts.map((prod) => {
                const activeOpt = getSelectedOption(prod);
                const outOfStock = prod.stockStatus === 'habis';
                const inCartItem = activeOpt
                  ? cart.find((c) => c.key === `${prod.id}:${activeOpt.unitId}`)
                  : undefined;
                const isConvertedUnit =
                  activeOpt &&
                  activeOpt.unitId !== prod.baseUnitId &&
                  Number(activeOpt.toBaseMultiplier) > 0;

                return (
                  <div
                    key={prod.id}
                    className={`group rounded-3xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                      inCartItem
                        ? 'border-[#111111] bg-[#FAFAF9] shadow-[0_6px_20px_rgba(17,17,17,0.08)]'
                        : 'border-[#EAEAE8] bg-white shadow-[0_2px_12px_rgba(17,17,17,0.03)] hover:border-[#D4D4D0] hover:shadow-[0_6px_20px_rgba(17,17,17,0.06)]'
                    } ${outOfStock ? 'opacity-60' : ''}`}
                  >
                    <div className="space-y-3">
                      {/* Full uncropped product image showcase */}
                      <div className="relative h-36 w-full rounded-2xl bg-[#FAFAF9] border border-[#F0F0ED] p-3 flex items-center justify-center">
                        {prod.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={prod.photoUrl}
                            alt={prod.name}
                            className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <span className="font-semibold text-2xl text-[#9A9A95] select-none">
                            {prod.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}

                        <span
                          className={`absolute top-2 right-2 rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums whitespace-nowrap ${
                            outOfStock
                              ? 'bg-[#FEF2F2] text-[#991B1B]'
                              : prod.stockStatus === 'menipis'
                                ? 'bg-[#FFFBEB] text-[#92400E]'
                                : 'bg-white/95 text-[#111111] border border-[#EAEAE8]'
                          }`}
                        >
                          {formatQty(prod.qtyOnHandBase)} {prod.baseUnitCode}
                        </span>

                        {inCartItem && (
                          <span className="absolute top-2 left-2 rounded-full bg-[#111111] text-white px-2 py-0.5 text-[10px] font-bold tabular-nums whitespace-nowrap">
                            {formatQty(inCartItem.qtyInput)} {inCartItem.unitCode}
                          </span>
                        )}
                      </div>

                      <div className="text-center space-y-1 px-1">
                        <p className="text-sm font-bold text-[#111111] leading-snug line-clamp-2">
                          {prod.name}
                        </p>
                        <p className="text-[11px] text-[#8A8A85] line-clamp-1 tabular-nums">
                          {isConvertedUnit
                            ? prod.baseUnitCode === 'kg' &&
                              activeOpt.unitCode === 'butir'
                              ? `1 kg = ${(() => {
                                  const m = Number(activeOpt.toBaseMultiplier);
                                  if (!Number.isFinite(m) || m <= 0) return '-';
                                  const inv = 1 / m;
                                  return Math.abs(inv - Math.round(inv)) < 0.02
                                    ? String(Math.round(inv))
                                    : Number(inv.toFixed(2)).toString();
                                })()} butir`
                              : activeOpt.unitCode === 'butir'
                                ? '1 butir = 1 butir'
                                : `1 ${activeOpt.unitCode} = ${formatQty(activeOpt.toBaseMultiplier)} ${prod.baseUnitCode}`
                            : prod.description || prod.categoryName}
                        </p>
                      </div>

                      {/* Optional Unit Switcher if multiple units exist */}
                      {prod.saleOptions.length > 1 && (
                        <div className="flex items-center justify-center gap-1 flex-wrap">
                          {prod.saleOptions.map((opt) => (
                            <button
                              key={opt.unitId}
                              type="button"
                              onClick={() =>
                                setUnitChoice((prev) => ({
                                  ...prev,
                                  [prod.id]: opt.unitId,
                                }))
                              }
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition-colors ${
                                activeOpt?.unitId === opt.unitId
                                  ? 'bg-[#111111] text-white'
                                  : 'bg-[#F5F5F4] text-[#6B6B68] hover:bg-[#EAEAE8]'
                              }`}
                            >
                              {opt.unitCode}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Signature Price + "+" Chip */}
                    <button
                      type="button"
                      disabled={outOfStock || !activeOpt}
                      onClick={() => addToCart(prod)}
                      className="w-full flex items-center justify-between rounded-full border border-[#EAEAE8] bg-[#FAFAF9] pl-3.5 pr-1.5 py-1.5 text-xs font-bold text-[#111111] transition-colors hover:bg-[#111111] hover:text-white hover:border-[#111111] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <span className="tabular-nums truncate">
                        {activeOpt ? formatRupiah(activeOpt.salePriceIdr) : '-'}
                        <span className="text-[10px] font-medium opacity-75">
                          /{activeOpt?.unitCode}
                        </span>
                      </span>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[#111111] shadow-sm">
                        <Plus className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT PANEL: Live Thermal Receipt Preview + Invoice Checkout Card (5/12 on desktop) */}
        <aside className="lg:col-span-5 xl:col-span-4 space-y-4 lg:sticky lg:top-24">
          {/* Live Receipt Paper Preview */}
          <div className="rounded-3xl border border-[#EAEAE8] bg-white p-5 shadow-[0_2px_10px_rgba(17,17,17,0.03)] space-y-3">
            <div className="text-center pb-3 border-b border-dashed border-[#EAEAE8]">
              {receiptStore?.showLogo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={receiptStore.logoUrl || '/logo-kandang-babeh.png'}
                  alt={receiptStore.businessName || 'KANDANG AYAM BABEH'}
                  className="mx-auto mb-1.5 h-10 w-auto object-contain grayscale"
                />
              )}
              <p className="text-sm font-bold tracking-wide text-[#111111] uppercase">
                {receiptStore?.businessName || 'KANDANG AYAM BABEH'}
              </p>
              <p className="font-semibold text-xs text-[#6B6B68]">
                {activeBranchName}
              </p>
              {receiptStore?.address && (
                <p className="text-[10px] text-[#9A9A95] mt-0.5">
                  {receiptStore.address}
                </p>
              )}
              {receiptStore?.phone && (
                <p className="text-[10px] text-[#9A9A95] tabular-nums">
                  Telp: {receiptStore.phone}
                </p>
              )}
              <p className="text-[10px] text-[#9A9A95] tabular-nums mt-1">
                {nowWibPreview} WIB • PIC: {picName}
              </p>
            </div>

            {cart.length === 0 ? (
              <div className="py-8 text-center space-y-1.5">
                <ShoppingBag className="h-6 w-6 text-[#D4D4D0] mx-auto" />
                <p className="text-xs font-medium text-[#6B6B68]">
                  Keranjang masih kosong
                </p>
                <p className="text-[11px] text-[#9A9A95]">
                  Ketuk tombol <strong>+</strong> pada produk di kiri untuk
                  mulai mencatat pesanan.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {cart.map((item) => {
                  const { lineSubtotal, isRetailMarkupApplied } =
                    computeOrderLinePricing({
                      qtyInput: item.qtyInput || 0,
                      unitPriceIdr: item.unitPriceIdr || 0,
                      unitCode: item.unitCode,
                      isDefaultSaleUnit: item.isDefaultSaleUnit,
                      markupPercent: retailMarkupPercent,
                      categoryName: item.categoryName,
                      productName: item.productName,
                    });
                  const itemEligibleDiscounts = availableDiscounts.filter(
                    (d) =>
                      !d.targetProductId || d.targetProductId === item.productId
                  );
                  const itemDiscountDec = computeCartItemDiscount(
                    item,
                    lineSubtotal
                  );
                  const qtyBase = new Decimal(item.qtyInput || 0).times(
                    new Decimal(item.toBaseMultiplier || 1)
                  );
                  const isFractionalKgItem =
                    item.allowDecimal &&
                    item.unitCode.toLowerCase() === 'kg';

                  return (
                    <div
                      key={item.key}
                      className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-2.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#111111] truncate">
                            {item.productName}
                          </p>
                          <p className="text-[11px] text-[#6B6B68] tabular-nums">
                            {formatRupiah(item.unitPriceIdr)} / {item.unitCode}
                            {isRetailMarkupApplied && (
                              <span className="ml-1.5 inline-block rounded-full bg-[#FEF3C7] text-[#92400E] px-1.5 py-0.5 text-[9px] font-semibold">
                                Eceran +{retailMarkupPercent}% (&lt;1{' '}
                                {item.unitCode})
                              </span>
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeCartItem(item.key)}
                          aria-label={`Hapus ${item.productName}`}
                          className="text-[#9A9A95] hover:text-[#991B1B] p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              stepCartQty(
                                item.key,
                                item.allowDecimal ? -0.5 : -1
                              )
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-[#EAEAE8] bg-white text-[#111111] hover:bg-[#F5F5F4]"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            type="text"
                            inputMode={item.allowDecimal ? 'decimal' : 'numeric'}
                            value={item.qtyInput}
                            onChange={(e) =>
                              updateCartQty(item.key, e.target.value)
                            }
                            aria-label={`Jumlah ${item.productName}`}
                            className="h-7 w-16 rounded-full border border-[#EAEAE8] bg-white text-center text-xs font-semibold text-[#111111] tabular-nums focus:border-[#111111] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              stepCartQty(item.key, item.allowDecimal ? 0.5 : 1)
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-[#EAEAE8] bg-white text-[#111111] hover:bg-[#F5F5F4]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <span className="text-[11px] text-[#6B6B68] ml-1">
                            {item.unitCode}
                          </span>
                        </div>

                        <span className="text-xs font-bold text-[#111111] tabular-nums">
                          {formatRupiah(lineSubtotal.toFixed(2))}
                        </span>
                      </div>

                      {isFractionalKgItem && (
                        <div className="flex items-center gap-1 pt-0.5">
                          <span className="text-[10px] text-[#6B6B68] mr-1">
                            Pilih cepat:
                          </span>
                          {['0.25', '0.5', '1'].map((qPreset) => (
                            <button
                              key={qPreset}
                              type="button"
                              onClick={() => updateCartQty(item.key, qPreset)}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium tabular-nums border transition-colors ${
                                item.qtyInput === qPreset
                                  ? 'bg-[#111111] text-white border-[#111111]'
                                  : 'bg-white text-[#6B6B68] border-[#EAEAE8] hover:text-[#111111]'
                              }`}
                            >
                              {qPreset} kg
                            </button>
                          ))}
                        </div>
                      )}

                      {itemEligibleDiscounts.length > 0 && (
                        <div className="pt-1 space-y-1">
                          <select
                            value={item.discountCode || ''}
                            onChange={(e) =>
                              updateCartItemDiscount(item.key, e.target.value)
                            }
                            aria-label={`Pilih diskon untuk ${item.productName}`}
                            className="h-8 w-full rounded-xl border border-[#EAEAE8] bg-white px-2.5 text-[11px] text-[#111111] focus:border-[#111111] focus:outline-none"
                          >
                            <option value="">Tanpa diskon item</option>
                            {itemEligibleDiscounts.map((d) => {
                              const promoLabel =
                                d.discountType === 'percentage'
                                  ? `${Number(d.value)}%`
                                  : formatRupiah(d.value);
                              const minReq = d.minQtyBase
                                ? new Decimal(d.minQtyBase)
                                : null;
                              const reqMet = !minReq || qtyBase.gte(minReq);
                              const minText = minReq
                                ? ` • Min. ${formatQty(d.minQtyBase || '0')} ${d.targetUnitCode || item.unitCode}${reqMet ? '' : ' (belum cukup)'}`
                                : '';
                              return (
                                <option key={d.id} value={d.code}>
                                  {d.code} — {d.name} (-{promoLabel}
                                  {minText})
                                </option>
                              );
                            })}
                          </select>
                          {itemDiscountDec.gt(0) && (
                            <div className="flex justify-between text-[11px] font-medium text-[#166534] tabular-nums">
                              <span>
                                Diskon Item ({item.discountCode})
                              </span>
                              <span>
                                -{formatRupiah(itemDiscountDec.toFixed(2))}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {cart.length > 0 && discountAmountDec.gt(0) && (
              <div className="pt-2.5 border-t border-dashed border-[#EAEAE8] space-y-1 text-xs tabular-nums">
                <div className="flex justify-between text-[#6B6B68]">
                  <span>Subtotal</span>
                  <span>{formatRupiah(subtotalDec.toFixed(2))}</span>
                </div>
                <div className="flex justify-between font-medium text-[#166534]">
                  <span>
                    Diskon Item ({appliedDiscountCodes.join(', ')})
                  </span>
                  <span>-{formatRupiah(discountAmountDec.toFixed(2))}</span>
                </div>
                <div className="flex justify-between font-bold text-[#111111] pt-0.5">
                  <span>Total Akhir</span>
                  <span>{formatRupiah(finalTotalDec.toFixed(2))}</span>
                </div>
              </div>
            )}
          </div>

          {/* Invoice & Payment Checkout Card */}
          <form
            onSubmit={handleCheckout}
            className="rounded-3xl border border-[#EAEAE8] bg-white p-5 shadow-[0_2px_10px_rgba(17,17,17,0.04)] space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-[#111111]">
                  Invoice Pembayaran
                </p>
                <p className="text-[11px] text-[#6B6B68] tabular-nums">
                  {cart.length} jenis item
                </p>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-[11px] font-medium text-[#6B6B68] hover:text-[#991B1B]"
                >
                  Kosongkan
                </button>
              )}
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#6B6B68]">
                Metode Pembayaran
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'cash' as const, label: 'Tunai', icon: Banknote },
                  { id: 'qris' as const, label: 'QRIS', icon: QrCode },
                  {
                    id: 'bank_transfer' as const,
                    label: 'Transfer',
                    icon: Landmark,
                  },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(m.id);
                        setCheckoutError(null);
                      }}
                      className={`flex flex-col items-center justify-center gap-1 rounded-2xl border py-2.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#111111] bg-[#111111] text-white'
                          : 'border-[#EAEAE8] bg-[#FAFAF9] text-[#111111] hover:bg-white'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Payment Specific Controls */}
            {paymentMethod === 'cash' && (
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-[#6B6B68]">
                  Uang Tunai Diterima (Rp)
                </label>
                <Input
                  inputMode="numeric"
                  value={formatThousandsId(cashReceived)}
                  onChange={(e) =>
                    setCashReceived(parseThousandsDigits(e.target.value))
                  }
                  placeholder={formatThousandsId(finalTotalDec.toFixed(0))}
                  className="text-base font-bold tabular-nums"
                  disabled={submitting}
                />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCashReceived(finalTotalDec.toFixed(0))}
                    className="rounded-full border border-[#EAEAE8] bg-[#F5F5F4] px-2.5 py-1 text-[11px] font-medium text-[#111111] hover:bg-[#EAEAE8]"
                  >
                    Uang Pas
                  </button>
                  {[20000, 50000, 100000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setCashReceived(String(val))}
                      className="rounded-full border border-[#EAEAE8] bg-[#F5F5F4] px-2.5 py-1 text-[11px] font-medium text-[#111111] tabular-nums hover:bg-[#EAEAE8]"
                    >
                      {formatRupiah(val)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {paymentMethod === 'qris' && (
              <div className="rounded-2xl border border-[#DCFCE7] bg-[#ECFDF3] p-3 text-xs text-[#166534] leading-relaxed">
                <strong>QRIS Soundbox:</strong> Pastikan suara konfirmasi
                pembayaran masuk sudah terdengar sebelum menekan tombol cetak
                struk.
              </div>
            )}

            {paymentMethod === 'bank_transfer' && (
              <div className="rounded-2xl border border-[#FEF3C7] bg-[#FFFBEB] p-3 text-xs text-[#92400E] leading-relaxed">
                <strong>Transfer Bank:</strong> Pastikan bukti transfer sudah
                dilihat atau difoto di luar aplikasi sebelum menekan tombol cetak
                struk. (Opsional: tulis nama pengirim di kolom Catatan.)
              </div>
            )}

            {/* Notes */}
            <div className="space-y-2">
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan transaksi (opsional)"
                className="h-9 text-xs rounded-xl"
                disabled={submitting}
              />
            </div>

            {/* Detail Pembayaran (Bottom Summary Block) */}
            <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-3.5 space-y-2 text-xs tabular-nums">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B68]">
                Detail Pembayaran
              </p>
              <div className="space-y-1.5">
                {discountAmountDec.gt(0) && (
                  <div className="flex items-center justify-between text-[#6B6B68]">
                    <span>Subtotal</span>
                    <span>{formatRupiah(subtotalDec.toFixed(2))}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-[#6B6B68]">
                    Diskon
                    {appliedDiscountCodes.length > 0
                      ? ` (${appliedDiscountCodes.join(', ')})`
                      : ''}
                  </span>
                  <span
                    className={
                      discountAmountDec.gt(0)
                        ? 'font-medium text-[#166534]'
                        : 'text-[#6B6B68]'
                    }
                  >
                    {discountAmountDec.gt(0)
                      ? `-${formatRupiah(discountAmountDec.toFixed(2))}`
                      : formatRupiah(0)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between border-t border-dashed border-[#EAEAE8] pt-2">
                  <span className="font-semibold text-[#111111]">
                    Total Tagihan
                  </span>
                  <span className="text-xl font-bold text-[#111111]">
                    {formatRupiah(finalTotalDec.toFixed(2))}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#6B6B68] pt-0.5">
                  <span>Uang Diterima</span>
                  <span className="font-semibold text-[#111111]">
                    {paymentMethod === 'cash'
                      ? formatRupiah(cashReceivedDec.toFixed(0))
                      : formatRupiah(finalTotalDec.toFixed(2))}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[#EAEAE8] pt-2">
                  <span className="font-semibold text-[#111111]">
                    {paymentMethod === 'cash' && changeDec.lt(0)
                      ? 'Kurang Bayar'
                      : 'Kembalian'}
                  </span>
                  <span
                    className={`text-sm font-bold ${
                      paymentMethod === 'cash' && changeDec.lt(0)
                        ? 'text-[#991B1B]'
                        : 'text-[#166534]'
                    }`}
                  >
                    {paymentMethod === 'cash'
                      ? formatRupiah(changeDec.abs().toFixed(0))
                      : formatRupiah(0)}
                  </span>
                </div>
              </div>
            </div>

            {checkoutError && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#FEE2E2] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={submitting || cart.length === 0}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memproses &amp; Memotong Stok...
                </>
              ) : (
                <>
                  <Printer className="h-4 w-4" />
                  Proses &amp; Cetak Struk
                </>
              )}
            </Button>
          </form>
        </aside>
      </div>

      {receiptModal && (
        <ReceiptPrintModal
          receipt={receiptModal.data}
          isReprint={receiptModal.isReprint}
          onClose={() => setReceiptModal(null)}
          onFinish={() => {
            const finished = receiptModal;
            setReceiptModal(null);
            if (!finished.isReprint) {
              setCompletedPopup({
                orderNumber: finished.data.orderNumber,
                totalIdr: finished.data.totalIdr,
                paymentMethod: finished.data.payment.method,
                changeIdr: finished.data.payment.changeIdr,
              });
            }
          }}
        />
      )}

      {completedPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#111111]/40 backdrop-blur-[1px]"
            onClick={() => setCompletedPopup(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#EAEAE8] bg-white p-6 shadow-2xl space-y-5 text-center">
            <button
              type="button"
              onClick={() => setCompletedPopup(null)}
              aria-label="Tutup notifikasi transaksi berhasil"
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full border border-[#EAEAE8] bg-white text-[#6B6B68] hover:text-[#111111]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#DCFCE7] text-[#166534]">
              <CheckCircle2 className="h-8 w-8" />
            </div>

            <div className="space-y-1">
              <h2 className="text-lg font-bold text-[#111111]">
                Transaksi Berhasil!
              </h2>
              <p className="text-xs text-[#6B6B68]">
                Transaksi telah tersimpan dan stok cabang berhasil diperbarui.
              </p>
            </div>

            <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4 space-y-2 text-xs text-left tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[#6B6B68]">No. Transaksi</span>
                <span className="font-bold text-[#111111]">
                  #{completedPopup.orderNumber}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6B6B68]">Metode Pembayaran</span>
                <span className="font-medium text-[#111111]">
                  {completedPopup.paymentMethod === 'cash'
                    ? 'Tunai'
                    : completedPopup.paymentMethod === 'qris'
                      ? 'QRIS'
                      : 'Transfer Bank'}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-[#EAEAE8] pt-2">
                <span className="text-[#6B6B68]">Total Pembayaran</span>
                <span className="text-sm font-bold text-[#111111]">
                  {formatRupiah(completedPopup.totalIdr)}
                </span>
              </div>
              {completedPopup.paymentMethod === 'cash' &&
                Number(completedPopup.changeIdr) > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#6B6B68]">Kembalian</span>
                    <span className="font-semibold text-[#166534]">
                      {formatRupiah(completedPopup.changeIdr)}
                    </span>
                  </div>
                )}
            </div>

            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={() => setCompletedPopup(null)}
            >
              OK, Transaksi Baru
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
