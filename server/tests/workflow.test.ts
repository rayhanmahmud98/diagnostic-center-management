import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionOrderItemStatus,
  canTransitionResultStatus,
  canTransitionSampleStatus,
  deriveOrderAggregateStatus,
  evaluateNumericFlag,
} from '../../shared/workflow';

test('sample workflow enforces valid specimen lifecycle transitions', () => {
  assert.equal(canTransitionSampleStatus('waiting', 'collected'), true);
  assert.equal(canTransitionSampleStatus('collected', 'received_by_lab'), true);
  assert.equal(canTransitionSampleStatus('received_by_lab', 'rejected'), true);
  assert.equal(canTransitionSampleStatus('rejected', 'recollection_required'), true);
  assert.equal(canTransitionSampleStatus('recollection_required', 'collected'), true);

  // Invalid jumps
  assert.equal(canTransitionSampleStatus('waiting', 'received_by_lab'), false);
  assert.equal(canTransitionSampleStatus('rejected', 'collected'), false);
});

test('order item workflow blocks invalid jumps unless override flag is granted', () => {
  assert.equal(canTransitionOrderItemStatus('ordered', 'sample_waiting'), true);
  assert.equal(canTransitionOrderItemStatus('ordered', 'released'), false);
  assert.equal(canTransitionOrderItemStatus('ordered', 'released', true), true);
  // Cancelled orders cannot be overridden into another status
  assert.equal(canTransitionOrderItemStatus('cancelled', 'processing', true), false);
});

test('result workflow permits verification, rejection, approval, and reasoned amendment', () => {
  assert.equal(canTransitionResultStatus('draft', 'submitted'), true);
  assert.equal(canTransitionResultStatus('submitted', 'verified'), true);
  assert.equal(canTransitionResultStatus('submitted', 'rejected'), true);
  assert.equal(canTransitionResultStatus('verified', 'approved'), true);
  assert.equal(canTransitionResultStatus('approved', 'amended'), true);
  assert.equal(canTransitionResultStatus('draft', 'approved'), false);
});

test('evaluateNumericFlag flags critical, low, high, and normal thresholds properly', () => {
  const ranges = { refLow: 70, refHigh: 110, criticalLow: 40, criticalHigh: 300 };

  assert.deepEqual(evaluateNumericFlag(95, ranges), { flag: 'normal', isCritical: false });
  assert.deepEqual(evaluateNumericFlag(70, ranges), { flag: 'normal', isCritical: false });
  assert.deepEqual(evaluateNumericFlag(110, ranges), { flag: 'normal', isCritical: false });
  assert.deepEqual(evaluateNumericFlag(69.9, ranges), { flag: 'low', isCritical: false });
  assert.deepEqual(evaluateNumericFlag(110.1, ranges), { flag: 'high', isCritical: false });
  assert.deepEqual(evaluateNumericFlag(40, ranges), { flag: 'critical', isCritical: true });
  assert.deepEqual(evaluateNumericFlag(300, ranges), { flag: 'critical', isCritical: true });

  assert.throws(() => evaluateNumericFlag(Number.NaN, ranges));
});

test('deriveOrderAggregateStatus accurately summarizes multi-item order progress', () => {
  assert.equal(deriveOrderAggregateStatus([]), 'ordered');
  assert.equal(deriveOrderAggregateStatus(['cancelled', 'cancelled']), 'cancelled');
  assert.equal(deriveOrderAggregateStatus(['released', 'cancelled']), 'released');
  assert.equal(deriveOrderAggregateStatus(['approved', 'released']), 'approved');
  assert.equal(deriveOrderAggregateStatus(['verified', 'approved']), 'verified');
  assert.equal(deriveOrderAggregateStatus(['result_entered', 'processing']), 'result_entered');
  assert.equal(deriveOrderAggregateStatus(['processing', 'sample_received']), 'processing');
  assert.equal(deriveOrderAggregateStatus(['sample_received', 'sample_collected']), 'in_lab');
  assert.equal(deriveOrderAggregateStatus(['sample_collected', 'sample_waiting']), 'sample_collected');
});
