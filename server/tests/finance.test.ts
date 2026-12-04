import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInvoiceTotals,
  calculateNetOperatingBalance,
  toMoneyString,
  validatePaymentAgainstDue,
  validateRefundAgainstCollected,
} from '../../shared/finance';

test('toMoneyString rounds half-up consistently to 2 decimals', () => {
  assert.equal(toMoneyString('10.005'), '10.01');
  assert.equal(toMoneyString('10.004'), '10.00');
  assert.equal(toMoneyString(0), '0.00');
});

test('calculateInvoiceTotals computes subtotal, discount, charges, due, and status accurately', () => {
  const unpaid = calculateInvoiceTotals({
    items: [
      { unitPrice: '450.55', quantity: 2 },
      { unitPrice: '199.90', quantity: 1 },
    ],
    discountAmount: '100.00',
    additionalCharges: '50.00',
    paidAmount: '0',
    refundedAmount: '0',
  });

  assert.equal(unpaid.subtotalAmount, '1101.00');
  assert.equal(unpaid.totalAmount, '1051.00');
  assert.equal(unpaid.dueAmount, '1051.00');
  assert.equal(unpaid.netCollected, '0.00');
  assert.equal(unpaid.paymentStatus, 'unpaid');

  const partial = calculateInvoiceTotals({
    items: [{ unitPrice: '500.00', quantity: 1 }],
    paidAmount: '200.00',
  });
  assert.equal(partial.dueAmount, '300.00');
  assert.equal(partial.paymentStatus, 'partially_paid');

  const paid = calculateInvoiceTotals({
    items: [{ unitPrice: '500.00', quantity: 1 }],
    paidAmount: '500.00',
  });
  assert.equal(paid.dueAmount, '0.00');
  assert.equal(paid.paymentStatus, 'paid');

  const partiallyRefunded = calculateInvoiceTotals({
    items: [{ unitPrice: '500.00', quantity: 1 }],
    paidAmount: '500.00',
    refundedAmount: '150.00',
  });
  assert.equal(partiallyRefunded.netCollected, '350.00');
  assert.equal(partiallyRefunded.paymentStatus, 'partially_refunded');

  const fullyRefunded = calculateInvoiceTotals({
    items: [{ unitPrice: '500.00', quantity: 1 }],
    paidAmount: '500.00',
    refundedAmount: '500.00',
  });
  assert.equal(fullyRefunded.netCollected, '0.00');
  assert.equal(fullyRefunded.paymentStatus, 'refunded');
});

test('calculateInvoiceTotals rejects invalid negative inputs, excessive discounts, and over-refunds', () => {
  assert.throws(() =>
    calculateInvoiceTotals({ items: [{ unitPrice: '100', quantity: 0 }] })
  );
  assert.throws(() =>
    calculateInvoiceTotals({ items: [{ unitPrice: '-10', quantity: 1 }] })
  );
  assert.throws(() =>
    calculateInvoiceTotals({
      items: [{ unitPrice: '100', quantity: 1 }],
      discountAmount: '150',
    })
  );
  assert.throws(() =>
    calculateInvoiceTotals({
      items: [{ unitPrice: '100', quantity: 1 }],
      paidAmount: '50',
      refundedAmount: '60',
    })
  );
});

test('validatePaymentAgainstDue enforces positive amounts and prevents overpayment', () => {
  assert.equal(validatePaymentAgainstDue('0', '100.00').valid, false);
  assert.equal(validatePaymentAgainstDue('-5', '100.00').valid, false);
  assert.equal(validatePaymentAgainstDue('100.01', '100.00').valid, false);
  assert.equal(validatePaymentAgainstDue('10.00', '0.00').valid, false);

  const ok = validatePaymentAgainstDue('75.5', '100.00');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedAmount, '75.50');
});

test('validateRefundAgainstCollected prevents refunds exceeding net paid amount', () => {
  const denied = validateRefundAgainstCollected('201.00', '300.00', '100.00');
  assert.equal(denied.valid, false);
  assert.equal(denied.maxRefundable, '200.00');

  const allowed = validateRefundAgainstCollected('200.00', '300.00', '100.00');
  assert.equal(allowed.valid, true);
  assert.equal(allowed.normalizedAmount, '200.00');
});

test('calculateNetOperatingBalance separates billed revenue from collected cash, refunds, and expenses', () => {
  const summary = calculateNetOperatingBalance({
    totalBilled: '50000.00',
    totalCollected: '38000.50',
    totalRefunds: '1500.25',
    totalExpenses: '12000.00',
  });

  assert.equal(summary.totalBilled, '50000.00');
  assert.equal(summary.totalCollected, '38000.50');
  assert.equal(summary.totalRefunds, '1500.25');
  // Unpaid billed revenue (11999.50) must NOT inflate netCollectedRevenue
  assert.equal(summary.netCollectedRevenue, '36500.25');
  assert.equal(summary.netOperatingBalance, '24500.25');
});
