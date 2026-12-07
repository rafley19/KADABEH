'use client';

import * as React from 'react';
import Decimal from 'decimal.js';
import { Calculator, Delete, Scale } from 'lucide-react';
import {
  formatRupiah,
  formatThousandsId,
  parseThousandsDigits,
} from '@/lib/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type Op = '+' | '-' | '*' | '/' | null;

export default function CashierCalculatorPage() {
  const [mode, setMode] = React.useState<'standard' | 'weight'>('standard');

  // Standard calculator state (using decimal.js for exact math)
  const [display, setDisplay] = React.useState('0');
  const [storedValue, setStoredValue] = React.useState<string | null>(null);
  const [operator, setOperator] = React.useState<Op>(null);
  const [resetOnNext, setResetOnNext] = React.useState(false);
  const [history, setHistory] = React.useState<string[]>([]);

  // Weight/Qty x Price helper state
  const [qtyInput, setQtyInput] = React.useState('1.5');
  const [unitPriceInput, setUnitPriceInput] = React.useState('38000');
  const [paidInput, setPaidInput] = React.useState('100000');

  const inputDigit = (digit: string) => {
    if (resetOnNext) {
      setDisplay(digit === '.' ? '0.' : digit);
      setResetOnNext(false);
      return;
    }
    if (digit === '.' && display.includes('.')) return;
    if (display === '0' && digit !== '.') {
      setDisplay(digit);
    } else {
      setDisplay(display + digit);
    }
  };

  const inputTripleZero = () => {
    if (resetOnNext || display === '0') {
      setDisplay('0');
      setResetOnNext(false);
      return;
    }
    if (display.includes('.')) return;
    setDisplay(display + '000');
  };

  const clearAll = () => {
    setDisplay('0');
    setStoredValue(null);
    setOperator(null);
    setResetOnNext(false);
  };

  const backspace = () => {
    if (resetOnNext) {
      setDisplay('0');
      setResetOnNext(false);
      return;
    }
    setDisplay((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
  };

  const compute = (aStr: string, bStr: string, op: Exclude<Op, null>): string => {
    const a = new Decimal(aStr || 0);
    const b = new Decimal(bStr || 0);
    if (op === '+') return a.plus(b).toDecimalPlaces(4).toString();
    if (op === '-') return a.minus(b).toDecimalPlaces(4).toString();
    if (op === '*') return a.times(b).toDecimalPlaces(4).toString();
    if (b.isZero()) return 'Error';
    return a.div(b).toDecimalPlaces(4).toString();
  };

  const chooseOperator = (nextOp: Exclude<Op, null>) => {
    if (display === 'Error') {
      clearAll();
      return;
    }
    if (storedValue !== null && operator && !resetOnNext) {
      const result = compute(storedValue, display, operator);
      setDisplay(result);
      setStoredValue(result === 'Error' ? null : result);
    } else {
      setStoredValue(display);
    }
    setOperator(nextOp);
    setResetOnNext(true);
  };

  const evaluate = () => {
    if (storedValue === null || !operator || display === 'Error') return;
    const result = compute(storedValue, display, operator);
    const symbol =
      operator === '*' ? '×' : operator === '/' ? '÷' : operator;
    setHistory((prev) => [
      `${storedValue} ${symbol} ${display} = ${result}`,
      ...prev.slice(0, 7),
    ]);
    setDisplay(result);
    setStoredValue(null);
    setOperator(null);
    setResetOnNext(true);
  };

  // Weight x Price exact computation
  const weightSubtotal = React.useMemo(() => {
    try {
      const q = new Decimal(qtyInput.replace(',', '.') || 0);
      const p = new Decimal(unitPriceInput.replace(/[^\d]/g, '') || 0);
      if (q.isNegative() || p.isNegative()) return '0';
      return q.times(p).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString();
    } catch {
      return '0';
    }
  }, [qtyInput, unitPriceInput]);

  const weightChange = React.useMemo(() => {
    try {
      const paid = new Decimal(paidInput.replace(/[^\d]/g, '') || 0);
      const total = new Decimal(weightSubtotal || 0);
      return paid.minus(total).toString();
    } catch {
      return '0';
    }
  }, [paidInput, weightSubtotal]);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-[#6B6B68]">
            Alat Bantu Kasir
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#111111] mt-1">
            Kalkulator{' '}
            <span className="font-bold">Presisi</span>
          </h1>
        </div>

        <div className="inline-flex rounded-full border border-[#EAEAE8] bg-white p-1 self-start">
          <button
            type="button"
            onClick={() => setMode('standard')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
              mode === 'standard'
                ? 'bg-[#111111] text-white'
                : 'text-[#6B6B68] hover:text-[#111111]'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            Standar
          </button>
          <button
            type="button"
            onClick={() => setMode('weight')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
              mode === 'weight'
                ? 'bg-[#111111] text-white'
                : 'text-[#6B6B68] hover:text-[#111111]'
            }`}
          >
            <Scale className="h-3.5 w-3.5" />
            Berat × Harga
          </button>
        </div>
      </div>

      {mode === 'standard' ? (
        <div className="grid grid-cols-1 md:grid-cols-5 gap-5">
          <Card className="md:col-span-3 p-5 space-y-4">
            <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4 text-right">
              <p className="text-xs text-[#6B6B68] h-4 tabular-nums">
                {storedValue && operator
                  ? `${storedValue} ${operator === '*' ? '×' : operator === '/' ? '÷' : operator}`
                  : ''}
              </p>
              <p className="text-3xl font-bold text-[#111111] tabular-nums truncate mt-1">
                {display}
              </p>
              {display !== 'Error' && Number.isFinite(Number(display)) && (
                <p className="text-xs text-[#6B6B68] tabular-nums mt-1">
                  {formatRupiah(display)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-4 gap-2.5">
              <Button type="button" variant="secondary" className="h-12 rounded-2xl" onClick={clearAll}>
                C
              </Button>
              <Button type="button" variant="secondary" className="h-12 rounded-2xl" onClick={backspace} aria-label="Hapus">
                <Delete className="h-4 w-4" />
              </Button>
              <Button type="button" variant="secondary" className="h-12 rounded-2xl text-xs" onClick={inputTripleZero}>
                000
              </Button>
              <Button type="button" variant="outline" className="h-12 rounded-2xl text-base" onClick={() => chooseOperator('/')}>
                ÷
              </Button>

              {['7', '8', '9'].map((d) => (
                <Button key={d} type="button" variant="outline" className="h-12 rounded-2xl text-base tabular-nums" onClick={() => inputDigit(d)}>
                  {d}
                </Button>
              ))}
              <Button type="button" variant="outline" className="h-12 rounded-2xl text-base" onClick={() => chooseOperator('*')}>
                ×
              </Button>

              {['4', '5', '6'].map((d) => (
                <Button key={d} type="button" variant="outline" className="h-12 rounded-2xl text-base tabular-nums" onClick={() => inputDigit(d)}>
                  {d}
                </Button>
              ))}
              <Button type="button" variant="outline" className="h-12 rounded-2xl text-base" onClick={() => chooseOperator('-')}>
                −
              </Button>

              {['1', '2', '3'].map((d) => (
                <Button key={d} type="button" variant="outline" className="h-12 rounded-2xl text-base tabular-nums" onClick={() => inputDigit(d)}>
                  {d}
                </Button>
              ))}
              <Button type="button" variant="outline" className="h-12 rounded-2xl text-base" onClick={() => chooseOperator('+')}>
                +
              </Button>

              <Button type="button" variant="outline" className="col-span-2 h-12 rounded-2xl text-base tabular-nums" onClick={() => inputDigit('0')}>
                0
              </Button>
              <Button type="button" variant="outline" className="h-12 rounded-2xl text-base" onClick={() => inputDigit('.')}>
                .
              </Button>
              <Button type="button" variant="default" className="h-12 rounded-2xl text-base" onClick={evaluate}>
                =
              </Button>
            </div>
          </Card>

          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Riwayat Hitung</CardTitle>
              <CardDescription>
                Perhitungan presisi desimal tanpa galat pembulatan.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {history.length === 0 ? (
                <p className="text-xs text-[#9A9A95]">
                  Belum ada perhitungan. Tekan tombol = untuk mencatat hasil.
                </p>
              ) : (
                <ul className="space-y-2 text-xs tabular-nums">
                  {history.map((item, idx) => (
                    <li
                      key={`${item}-${idx}`}
                      className="rounded-xl border border-[#EAEAE8] bg-[#FAFAF9] px-3 py-2 text-[#111111]"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Hitung Cepat Timbangan &amp; Kembalian</CardTitle>
            <CardDescription>
              Cocok untuk ayam potong (kg) atau telur eceran (kg / butir / tray).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Berat / Qty (kg / ekor / butir)
                </label>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                  className="tabular-nums"
                  placeholder="1.25"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Harga Satuan (Rp)
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={formatThousandsId(unitPriceInput)}
                  onChange={(e) =>
                    setUnitPriceInput(parseThousandsDigits(e.target.value))
                  }
                  className="tabular-nums"
                  placeholder="38.000"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B6B68] mb-1.5">
                  Uang Diterima (Rp)
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={formatThousandsId(paidInput)}
                  onChange={(e) =>
                    setPaidInput(parseThousandsDigits(e.target.value))
                  }
                  className="tabular-nums"
                  placeholder="100.000"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4">
                <p className="text-xs text-[#6B6B68]">Total Tagihan</p>
                <p className="text-2xl font-bold text-[#111111] tabular-nums mt-1">
                  {formatRupiah(weightSubtotal)}
                </p>
              </div>

              <div className="rounded-2xl border border-[#EAEAE8] bg-[#FAFAF9] p-4">
                <p className="text-xs text-[#6B6B68]">
                  {Number(weightChange) >= 0 ? 'Kembalian' : 'Kurang Bayar'}
                </p>
                <p
                  className={`text-2xl font-bold tabular-nums mt-1 ${
                    Number(weightChange) >= 0
                      ? 'text-[#166534]'
                      : 'text-[#991B1B]'
                  }`}
                >
                  {formatRupiah(Math.abs(Number(weightChange)))}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
