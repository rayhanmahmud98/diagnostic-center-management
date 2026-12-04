export type OrderItemWorkflowStatus =
  | 'ordered'
  | 'sample_waiting'
  | 'sample_collected'
  | 'sample_received'
  | 'processing'
  | 'result_entered'
  | 'result_submitted'
  | 'verified'
  | 'approved'
  | 'released'
  | 'rejected'
  | 'cancelled';

export type SampleStatus =
  | 'waiting'
  | 'collected'
  | 'received_by_lab'
  | 'rejected'
  | 'recollection_required';

export type ResultStatus =
  | 'draft'
  | 'submitted'
  | 'verified'
  | 'rejected'
  | 'approved'
  | 'amended';

export type ResultFlag =
  | 'normal'
  | 'low'
  | 'high'
  | 'critical'
  | 'positive'
  | 'negative'
  | 'abnormal';

const SAMPLE_TRANSITIONS: Record<SampleStatus, SampleStatus[]> = {
  waiting: ['collected', 'rejected'],
  collected: ['received_by_lab', 'rejected'],
  received_by_lab: ['rejected'],
  rejected: ['recollection_required'],
  recollection_required: ['collected'],
};

const ORDER_ITEM_TRANSITIONS: Record<OrderItemWorkflowStatus, OrderItemWorkflowStatus[]> = {
  ordered: ['sample_waiting', 'cancelled'],
  sample_waiting: ['sample_collected', 'rejected', 'cancelled'],
  sample_collected: ['sample_received', 'rejected'],
  sample_received: ['processing', 'rejected'],
  processing: ['result_entered', 'rejected'],
  result_entered: ['result_submitted', 'processing'],
  result_submitted: ['verified', 'rejected'],
  verified: ['approved', 'rejected'],
  approved: ['released'],
  released: [],
  rejected: ['sample_waiting', 'processing', 'result_entered'],
  cancelled: [],
};

const RESULT_TRANSITIONS: Record<ResultStatus, ResultStatus[]> = {
  draft: ['submitted'],
  submitted: ['verified', 'rejected'],
  rejected: ['draft', 'submitted'],
  verified: ['approved', 'rejected'],
  approved: ['amended'],
  amended: ['verified', 'approved'],
};

export function canTransitionSampleStatus(from: SampleStatus, to: SampleStatus): boolean {
  return SAMPLE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canTransitionOrderItemStatus(
  from: OrderItemWorkflowStatus,
  to: OrderItemWorkflowStatus,
  allowOverride = false
): boolean {
  if (allowOverride && from !== 'cancelled' && to !== from) {
    return true;
  }
  return ORDER_ITEM_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canTransitionResultStatus(from: ResultStatus, to: ResultStatus): boolean {
  return RESULT_TRANSITIONS[from]?.includes(to) ?? false;
}

export interface NumericRangeConfig {
  refLow?: number | null;
  refHigh?: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
}

export function evaluateNumericFlag(
  value: number,
  config: NumericRangeConfig
): { flag: ResultFlag; isCritical: boolean } {
  if (!Number.isFinite(value)) {
    throw new Error('Numeric result value must be finite.');
  }
  if (config.criticalLow != null && value <= config.criticalLow) {
    return { flag: 'critical', isCritical: true };
  }
  if (config.criticalHigh != null && value >= config.criticalHigh) {
    return { flag: 'critical', isCritical: true };
  }
  if (config.refLow != null && value < config.refLow) {
    return { flag: 'low', isCritical: false };
  }
  if (config.refHigh != null && value > config.refHigh) {
    return { flag: 'high', isCritical: false };
  }
  return { flag: 'normal', isCritical: false };
}

export function deriveOrderAggregateStatus(itemStatuses: OrderItemWorkflowStatus[]): string {
  if (itemStatuses.length === 0) return 'ordered';
  const active = itemStatuses.filter((s) => s !== 'cancelled');
  if (active.length === 0) return 'cancelled';
  if (active.every((s) => s === 'released')) return 'released';
  if (active.every((s) => s === 'approved' || s === 'released')) return 'approved';
  if (active.every((s) => s === 'verified' || s === 'approved' || s === 'released')) return 'verified';
  if (active.some((s) => s === 'result_entered' || s === 'result_submitted')) return 'result_entered';
  if (active.some((s) => s === 'processing')) return 'processing';
  if (active.some((s) => s === 'sample_received')) return 'in_lab';
  if (active.some((s) => s === 'sample_collected')) return 'sample_collected';
  return 'ordered';
}
