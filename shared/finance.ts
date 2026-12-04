import Decimal from 'decimal.js';

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export interface InvoiceLineInput {
  unitPrice: string | number;
  quantity: number;
}

export interface InvoiceTotalsInput {
  items: InvoiceLineInput[];
  discountAmount?: string | number;
  additionalCharges?: string | number;
  paidAmount?: string | number;
  refundedAmount?: string | number;
}

export interface InvoiceTotalsResult {
  subtotalAmount: string;
  discountAmount: string;
  additionalCharges: string;
  totalAmount: string;
  paidAmount: string;
  refundedAmount: string;
  dueAmount: string;
  netCollected: string;
  paymentStatus: 'unpaid' | 'partially_paid' | 'paid' | 'refunded' | 'partially_refunded';
}

export function toMoneyString(value: Decimal.Value): string {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

export function calculateInvoiceTotals(input: InvoiceTotalsInput): InvoiceTotalsResult {
  let subtotal = new Decimal(0);
  for (const item of input.items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error('Invoice item quantity must be a positive integer.');
    }
    const price = new Decimal(item.unitPrice);
    if (price.isNegative()) {
      throw new Error('Invoice item unit price cannot be negative.');
    }
    subtotal = subtotal.plus(price.times(item.quantity));
  }

  const discount = new Decimal(input.discountAmount ?? 0);
  const additional = new Decimal(input.additionalCharges ?? 0);
  const paid = new Decimal(input.paidAmount ?? 0);
  const refunded = new Decimal(input.refundedAmount ?? 0);

  if (discount.isNegative()) {
    throw new Error('Discount amount cannot be negative.');
  }
  if (additional.isNegative()) {
    throw new Error('Additional charges cannot be negative.');
  }
  if (paid.isNegative() || refunded.isNegative()) {
    throw new Error('Paid and refunded amounts cannot be negative.');
  }

  const grossPlusCharges = subtotal.plus(additional);
  if (discount.gt(grossPlusCharges)) {
    throw new Error('Discount cannot exceed subtotal plus additional charges.');
  }

  const total = grossPlusCharges.minus(discount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (refunded.gt(paid)) {
    throw new Error('Refunded amount cannot exceed paid amount.');
  }

  const netCollected = paid.minus(refunded).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const rawDue = total.minus(paid).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const due = rawDue.isNegative() ? new Decimal(0) : rawDue;

  let paymentStatus: InvoiceTotalsResult['paymentStatus'] = 'unpaid';
  if (refunded.gt(0)) {
    paymentStatus = refunded.gte(paid) && paid.gt(0) ? 'refunded' : 'partially_refunded';
  } else if (paid.gt(0) && due.eq(0)) {
    paymentStatus = 'paid';
  } else if (paid.gt(0) && due.gt(0)) {
    paymentStatus = 'partially_paid';
  }

  return {
    subtotalAmount: toMoneyString(subtotal),
    discountAmount: toMoneyString(discount),
    additionalCharges: toMoneyString(additional),
    totalAmount: toMoneyString(total),
    paidAmount: toMoneyString(paid),
    refundedAmount: toMoneyString(refunded),
    dueAmount: toMoneyString(due),
    netCollected: toMoneyString(netCollected),
    paymentStatus,
  };
}

export function validatePaymentAgainstDue(
  paymentAmount: string | number,
  currentDue: string | number
): { valid: boolean; reason?: string; normalizedAmount: string } {
  const amt = new Decimal(paymentAmount);
  const due = new Decimal(currentDue);

  if (!amt.isFinite() || amt.lte(0)) {
    return { valid: false, reason: 'Payment amount must be greater than zero.', normalizedAmount: '0.00' };
  }
  if (due.lte(0)) {
    return { valid: false, reason: 'Invoice has no remaining due balance.', normalizedAmount: toMoneyString(amt) };
  }
  if (amt.gt(due)) {
    return {
      valid: false,
      reason: `Payment (${toMoneyString(amt)}) cannot exceed outstanding due (${toMoneyString(due)}).`,
      normalizedAmount: toMoneyString(amt),
    };
  }
  return { valid: true, normalizedAmount: toMoneyString(amt) };
}

export function validateRefundAgainstCollected(
  refundAmount: string | number,
  paidAmount: string | number,
  alreadyRefunded: string | number
): { valid: boolean; reason?: string; maxRefundable: string; normalizedAmount: string } {
  const amt = new Decimal(refundAmount);
  const paid = new Decimal(paidAmount);
  const refunded = new Decimal(alreadyRefunded);
  const refundable = paid.minus(refunded).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  if (!amt.isFinite() || amt.lte(0)) {
    return {
      valid: false,
      reason: 'Refund amount must be greater than zero.',
      maxRefundable: toMoneyString(refundable),
      normalizedAmount: '0.00',
    };
  }
  if (amt.gt(refundable)) {
    return {
      valid: false,
      reason: `Refund (${toMoneyString(amt)}) exceeds refundable balance (${toMoneyString(refundable)}).`,
      maxRefundable: toMoneyString(refundable),
      normalizedAmount: toMoneyString(amt),
    };
  }
  return {
    valid: true,
    maxRefundable: toMoneyString(refundable),
    normalizedAmount: toMoneyString(amt),
  };
}

export interface NetOperatingBalanceInput {
  totalBilled: string | number;
  totalCollected: string | number;
  totalRefunds: string | number;
  totalExpenses: string | number;
}

export interface NetOperatingBalanceSummary {
  totalBilled: string;
  totalCollected: string;
  totalRefunds: string;
  netCollectedRevenue: string;
  totalExpenses: string;
  netOperatingBalance: string;
}

/**
 * Financial summary rules (explicitly documented):
 * - netCollectedRevenue = totalCollected - totalRefunds (never counts unpaid billed amounts as collected cash)
 * - netOperatingBalance = netCollectedRevenue - totalExpenses
 */
export function calculateNetOperatingBalance(input: NetOperatingBalanceInput): NetOperatingBalanceSummary {
  const billed = new Decimal(input.totalBilled);
  const collected = new Decimal(input.totalCollected);
  const refunds = new Decimal(input.totalRefunds);
  const expenses = new Decimal(input.totalExpenses);

  const netCollected = collected.minus(refunds);
  const netBalance = netCollected.minus(expenses);

  return {
    totalBilled: toMoneyString(billed),
    totalCollected: toMoneyString(collected),
    totalRefunds: toMoneyString(refunds),
    netCollectedRevenue: toMoneyString(netCollected),
    totalExpenses: toMoneyString(expenses),
    netOperatingBalance: toMoneyString(netBalance),
  };
}
