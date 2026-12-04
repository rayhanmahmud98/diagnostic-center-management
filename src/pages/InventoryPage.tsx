import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, Plus, SlidersHorizontal } from 'lucide-react';
import { PERMISSIONS } from '../../shared/permissions';
import {
  ActionCell,
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Modal,
  PageToolbar,
  SearchBar,
  Select,
  StatusBadge,
  TabGroup,
  TableContainer,
  Textarea,
} from '../components/ui/Primitives';
import { useToast } from '../components/ui/ToastContext';
import { apiRequest } from '../lib/api';
import { useAuth } from '../lib/auth';

interface InventoryItemRow {
  id: string;
  item_code: string;
  name: string;
  category: string;
  unit: string;
  current_quantity: string;
  minimum_stock_level: string;
  default_supplier_name: string | null;
  is_low_stock: boolean;
  active_batches: Array<{
    id: string;
    batch_number: string;
    expiry_date: string | null;
    quantity_remaining: string;
  }>;
}

interface ExpiryAlertRow {
  id: string;
  item_code: string;
  item_name: string;
  batch_number: string;
  expiry_date: string;
  quantity_remaining: string;
  unit: string;
  is_expired: boolean;
}

interface SupplierRow {
  id: string;
  supplier_code: string;
  company_name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  products_supplied: string | null;
  outstanding_payable: string;
  total_purchased_value: string;
  is_active: boolean;
}

interface InvTxRow {
  id: string;
  item_code: string;
  item_name: string;
  unit: string;
  batch_number: string | null;
  tx_type: string;
  quantity: string;
  reason: string;
  performed_by_username: string;
  created_at: string;
}

export function InventoryPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'items' | 'suppliers' | 'transactions'>('items');
  const [search, setSearch] = useState('');

  // Create item modal
  const [itemOpen, setItemOpen] = useState(false);
  const [itemCode, setItemCode] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState('Reagents');
  const [itemUnit, setItemUnit] = useState('Box');
  const [minStock, setMinStock] = useState('5');
  const [defaultSupplierId, setDefaultSupplierId] = useState('');

  // Stock movement modal
  const [moveMode, setMoveMode] = useState<'in' | 'out' | 'adjust' | null>(null);
  const [moveItem, setMoveItem] = useState<InventoryItemRow | null>(null);
  const [batchNumber, setBatchNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [supplierId, setSupplierId] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [moveQty, setMoveQty] = useState('');
  const [adjustDir, setAdjustDir] = useState<'adjustment_in' | 'adjustment_out'>('adjustment_out');
  const [moveReason, setMoveReason] = useState('');

  // Supplier modal
  const [supOpen, setSupOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supProducts, setSupProducts] = useState('');

  const itemsQuery = useQuery({
    queryKey: ['inventory-items', search],
    queryFn: async () =>
      (await apiRequest<{ items: InventoryItemRow[]; expiryAlerts: ExpiryAlertRow[] }>(`/api/v1/inventory/items?search=${encodeURIComponent(search)}`)).data,
    enabled: can(PERMISSIONS.INVENTORY_VIEW),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => (await apiRequest<SupplierRow[]>('/api/v1/inventory/suppliers')).data,
    enabled: can([PERMISSIONS.SUPPLIERS_VIEW, PERMISSIONS.INVENTORY_VIEW]),
  });

  const txQuery = useQuery({
    queryKey: ['inventory-tx'],
    queryFn: async () => (await apiRequest<InvTxRow[]>('/api/v1/inventory/transactions')).data,
    enabled: tab === 'transactions' && can(PERMISSIONS.INVENTORY_VIEW),
  });

  const createItemMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/inventory/items', {
        method: 'POST',
        body: JSON.stringify({
          itemCode,
          name: itemName,
          category: itemCategory,
          unit: itemUnit,
          minimumStockLevel: Number(minStock),
          defaultSupplierId: defaultSupplierId || null,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Inventory item created.');
      setItemOpen(false);
      setItemCode('');
      setItemName('');
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to create item.'),
  });

  const createSupplierMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/inventory/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          companyName: supName,
          contactPerson: supContact,
          phone: supPhone,
          email: supEmail,
          productsSupplied: supProducts,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Supplier added.');
      setSupOpen(false);
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      setSupProducts('');
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to add supplier.'),
  });

  const stockMoveMutation = useMutation({
    mutationFn: () => {
      if (moveMode === 'in') {
        return apiRequest('/api/v1/inventory/stock-in', {
          method: 'POST',
          body: JSON.stringify({
            itemId: moveItem!.id,
            supplierId: supplierId || null,
            batchNumber,
            expiryDate: expiryDate || '',
            purchasePrice: Number(purchasePrice || 0),
            quantity: Number(moveQty),
            reason: moveReason || 'Stock purchase / receipt',
          }),
        });
      }
      if (moveMode === 'out') {
        return apiRequest('/api/v1/inventory/stock-out', {
          method: 'POST',
          body: JSON.stringify({
            itemId: moveItem!.id,
            batchId: selectedBatchId || null,
            quantity: Number(moveQty),
            reason: moveReason,
          }),
        });
      }
      return apiRequest('/api/v1/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          itemId: moveItem!.id,
          batchId: selectedBatchId || null,
          direction: adjustDir,
          quantity: Number(moveQty),
          reason: moveReason,
        }),
      });
    },
    onSuccess: () => {
      notify('success', 'Inventory transaction recorded.');
      setMoveMode(null);
      setMoveItem(null);
      setMoveQty('');
      setMoveReason('');
      setBatchNumber('');
      setExpiryDate('');
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-tx'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Stock movement failed.'),
  });

  return (
    <div className="space-y-5">
      <PageToolbar>
        <TabGroup
          tabs={[
            { id: 'items', label: 'Stock & Batches' },
            { id: 'suppliers', label: 'Suppliers' },
            { id: 'transactions', label: 'Transaction Ledger' },
          ]}
          value={tab}
          onChange={setTab}
        />

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'suppliers' && can(PERMISSIONS.SUPPLIERS_MANAGE) && (
            <Button onClick={() => setSupOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Supplier
            </Button>
          )}
          {tab === 'items' && can(PERMISSIONS.INVENTORY_MANAGE) && (
            <Button onClick={() => setItemOpen(true)}>
              <Plus className="h-4 w-4" />
              New Inventory Item
            </Button>
          )}
        </div>
      </PageToolbar>

      {tab === 'items' && (
        <>
          {(itemsQuery.data?.expiryAlerts?.length || 0) > 0 && (
            <div className="rounded-xl border border-[#F4C4C8] bg-[#FDF2F3] p-4 text-xs text-[#17251F] space-y-1">
              <div className="flex items-center gap-2 font-semibold text-[#D92332]">
                <AlertTriangle className="h-4 w-4 text-[#D92332] shrink-0" />
                Expiry Alerts ({itemsQuery.data!.expiryAlerts.length} batch(es) expired or expiring within 30 days)
              </div>
              <div className="flex flex-wrap gap-3 pt-1 text-[#78847D]">
                {itemsQuery.data!.expiryAlerts.slice(0, 6).map((b) => (
                  <span key={b.id} className="font-mono text-[#17251F]">
                    {b.item_code} [{b.batch_number}] exp {b.expiry_date.slice(0, 10)} ({b.quantity_remaining} {b.unit})
                  </span>
                ))}
              </div>
            </div>
          )}

          <SearchBar value={search} onChange={setSearch} placeholder="Search item code, name, category..." />

          {itemsQuery.isLoading ? (
            <LoadingState message="Loading stock inventory..." />
          ) : itemsQuery.isError ? (
            <ErrorState message={itemsQuery.error.message} />
          ) : (itemsQuery.data?.items?.length || 0) === 0 ? (
            <EmptyState
              title="No inventory items"
              description="Add reagents, test kits, and consumables to track stock levels and batch expiry dates."
            />
          ) : (
            <TableContainer>
              <table className="dcms-table">
                <thead>
                  <tr>
                    <th>Item Code</th>
                    <th>Name / Category</th>
                    <th className="text-right">On Hand</th>
                    <th className="text-right">Min Level</th>
                    <th>Active Batches</th>
                    <th className="text-right">Stock Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {itemsQuery.data!.items.map((item) => (
                    <tr key={item.id}>
                      <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{item.item_code}</td>
                      <td>
                        <div className="font-medium text-[#17251F]">{item.name}</div>
                        <div className="text-xs text-[#78847D]">{item.category} · {item.unit}</div>
                      </td>
                      <td className="text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        <span className={item.is_low_stock ? 'text-[#D92332]' : 'text-[#17251F]'}>
                          {item.current_quantity}
                        </span>
                        {item.is_low_stock && (
                          <div className="mt-1 flex justify-end"><StatusBadge status="low" label="Low Stock" /></div>
                        )}
                      </td>
                      <td className="text-right font-mono text-xs text-[#78847D] tabular-nums whitespace-nowrap">
                        {item.minimum_stock_level}
                      </td>
                      <td className="text-xs text-[#78847D]">
                        {item.active_batches.length === 0
                          ? 'None'
                          : item.active_batches.slice(0, 2).map((b) => (
                              <div key={b.id} className="font-mono text-[#17251F] whitespace-nowrap">
                                {b.batch_number}: {b.quantity_remaining} {b.expiry_date ? `(exp ${b.expiry_date.slice(0, 10)})` : ''}
                              </div>
                            ))}
                      </td>
                      <td className="text-right">
                        <ActionCell>
                          {can(PERMISSIONS.INVENTORY_MANAGE) && (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setMoveItem(item);
                                  setMoveMode('in');
                                }}
                              >
                                <ArrowUpCircle className="h-3.5 w-3.5 text-[#16834B]" />
                                In
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setMoveItem(item);
                                  setMoveMode('out');
                                }}
                              >
                                <ArrowDownCircle className="h-3.5 w-3.5 text-[#D92332]" />
                                Out
                              </Button>
                            </>
                          )}
                          {can(PERMISSIONS.INVENTORY_ADJUST) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setMoveItem(item);
                                setMoveMode('adjust');
                              }}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" />
                              Adjust
                            </Button>
                          )}
                        </ActionCell>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableContainer>
          )}
        </>
      )}

      {tab === 'suppliers' && (
        suppliersQuery.isLoading ? (
          <LoadingState message="Loading suppliers..." />
        ) : (suppliersQuery.data?.length || 0) === 0 ? (
          <EmptyState title="No suppliers recorded" description="Add suppliers to track purchases and stock batches." />
        ) : (
          <TableContainer>
            <table className="dcms-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Company</th>
                  <th>Contact</th>
                  <th>Products</th>
                  <th className="text-right">Total Purchased</th>
                </tr>
              </thead>
              <tbody>
                {suppliersQuery.data!.map((s) => (
                  <tr key={s.id}>
                    <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{s.supplier_code}</td>
                    <td className="font-medium text-[#17251F]">{s.company_name}</td>
                    <td className="text-xs text-[#78847D]">
                      <div className="text-[#17251F]">{s.contact_person || '—'}</div>
                      <div>{s.phone || ''}</div>
                    </td>
                    <td className="text-xs text-[#78847D]">{s.products_supplied || '—'}</td>
                    <td className="text-right font-mono tabular-nums text-[#17251F] whitespace-nowrap">{s.total_purchased_value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableContainer>
        )
      )}

      {tab === 'transactions' && (
        txQuery.isLoading ? (
          <LoadingState message="Loading transaction ledger..." />
        ) : (
          <TableContainer>
            <table className="dcms-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Item</th>
                  <th>Type</th>
                  <th className="text-right">Quantity</th>
                  <th>Reason</th>
                  <th>Actor</th>
                </tr>
              </thead>
              <tbody className="text-xs">
                {(txQuery.data || []).map((tx) => (
                  <tr key={tx.id}>
                    <td className="font-mono text-[#78847D] whitespace-nowrap">{new Date(tx.created_at).toLocaleString()}</td>
                    <td className="font-medium text-[#17251F]">{tx.item_code} · {tx.item_name}</td>
                    <td className="capitalize text-[#17251F] whitespace-nowrap">{tx.tx_type.replace('_', ' ')}</td>
                    <td className="text-right font-mono font-semibold text-[#17251F] tabular-nums whitespace-nowrap">{tx.quantity} {tx.unit}</td>
                    <td className="text-[#78847D]">{tx.reason}</td>
                    <td className="text-[#17251F] whitespace-nowrap">{tx.performed_by_username}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableContainer>
        )
      )}

      {/* New Item Modal */}
      <Modal open={itemOpen} onClose={() => setItemOpen(false)} title="Create Inventory Item" maxWidth="max-w-lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createItemMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Item Code" required>
              <Input required value={itemCode} onChange={(e) => setItemCode(e.target.value)} placeholder="REAG-CBC" />
            </FormField>
            <FormField label="Category" required>
              <Input required value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Item Name" required>
            <Input required value={itemName} onChange={(e) => setItemName(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Unit" required>
              <Input required value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} />
            </FormField>
            <FormField label="Minimum Stock Alert Level" required>
              <Input type="number" step="0.01" min={0} required value={minStock} onChange={(e) => setMinStock(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Default Supplier">
            <Select value={defaultSupplierId} onChange={(e) => setDefaultSupplierId(e.target.value)}>
              <option value="">None</option>
              {(suppliersQuery.data || []).map((s) => (
                <option key={s.id} value={s.id}>{s.company_name}</option>
              ))}
            </Select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setItemOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createItemMutation.isPending}>Create Item</Button>
          </div>
        </form>
      </Modal>

      {/* Stock Movement Modal */}
      <Modal
        open={Boolean(moveMode && moveItem)}
        onClose={() => {
          setMoveMode(null);
          setMoveItem(null);
        }}
        title={
          moveMode === 'in'
            ? `Stock In · ${moveItem?.name}`
            : moveMode === 'out'
            ? `Stock Out · ${moveItem?.name}`
            : `Stock Adjustment · ${moveItem?.name}`
        }
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            stockMoveMutation.mutate();
          }}
          className="space-y-4"
        >
          {moveMode === 'in' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Batch Number" required>
                  <Input required value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
                </FormField>
                <FormField label="Expiry Date">
                  <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Supplier">
                  <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">Optional</option>
                    {(suppliersQuery.data || []).map((s) => (
                      <option key={s.id} value={s.id}>{s.company_name}</option>
                    ))}
                  </Select>
                </FormField>
                <FormField label="Unit Purchase Price">
                  <Input type="number" step="0.01" min={0} value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} />
                </FormField>
              </div>
            </>
          ) : (
            <>
              {moveMode === 'adjust' && (
                <FormField label="Adjustment Direction" required>
                  <Select value={adjustDir} onChange={(e) => setAdjustDir(e.target.value as 'adjustment_in' | 'adjustment_out')}>
                    <option value="adjustment_out">Decrease Stock (-)</option>
                    <option value="adjustment_in">Increase Stock (+)</option>
                  </Select>
                </FormField>
              )}
              {(moveItem?.active_batches?.length || 0) > 0 && (
                <FormField label="Batch (optional — defaults to FEFO)">
                  <Select value={selectedBatchId} onChange={(e) => setSelectedBatchId(e.target.value)}>
                    <option value="">Auto FEFO (Earliest Expiry First)</option>
                    {moveItem!.active_batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batch_number} (Avail: {b.quantity_remaining})
                      </option>
                    ))}
                  </Select>
                </FormField>
              )}
            </>
          )}

          <FormField label={`Quantity (${moveItem?.unit || 'units'})`} required>
            <Input type="number" step="0.01" min="0.01" required value={moveQty} onChange={(e) => setMoveQty(e.target.value)} />
          </FormField>
          <FormField label="Reason" required={moveMode !== 'in'}>
            <Textarea
              rows={2}
              required={moveMode !== 'in'}
              minLength={moveMode === 'adjust' ? 5 : 2}
              value={moveReason}
              onChange={(e) => setMoveReason(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setMoveMode(null)}>Cancel</Button>
            <Button type="submit" loading={stockMoveMutation.isPending}>Record Movement</Button>
          </div>
        </form>
      </Modal>

      {/* Supplier Modal */}
      <Modal open={supOpen} onClose={() => setSupOpen(false)} title="Add Supplier" maxWidth="max-w-lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createSupplierMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Company Name" required>
            <Input required value={supName} onChange={(e) => setSupName(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Contact Person">
              <Input value={supContact} onChange={(e) => setSupContact(e.target.value)} />
            </FormField>
            <FormField label="Phone">
              <Input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Email">
            <Input type="email" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} />
          </FormField>
          <FormField label="Products Supplied">
            <Textarea rows={2} value={supProducts} onChange={(e) => setSupProducts(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setSupOpen(false)}>Cancel</Button>
            <Button type="submit" loading={createSupplierMutation.isPending}>Save Supplier</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
