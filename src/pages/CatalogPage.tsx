import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { PERMISSIONS } from '../../shared/permissions';
import {
  ActionCell,
  Button,
  CheckboxField,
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

interface TestRow {
  id: string;
  category_id: string;
  category_name: string;
  test_code: string;
  name: string;
  specimen_type: string;
  preparation_instructions: string | null;
  price: string;
  turnaround_hours: number;
  result_type: 'numeric' | 'text' | 'qualitative' | 'positive_negative';
  unit: string | null;
  ref_range_low: string | null;
  ref_range_high: string | null;
  ref_range_text: string | null;
  critical_low: string | null;
  critical_high: string | null;
  qualitative_options: string[];
  is_active: boolean;
}

interface PackageRow {
  id: string;
  package_code: string;
  name: string;
  description: string | null;
  package_price: string;
  discount_rule_note: string | null;
  is_active: boolean;
  tests: Array<{ id: string; test_code: string; name: string; price: string }>;
}

export function CatalogPage() {
  const { can } = useAuth();
  const { notify } = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'tests' | 'packages'>('tests');
  const [search, setSearch] = useState('');

  // Test modal state
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [editingTest, setEditingTest] = useState<TestRow | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [testCode, setTestCode] = useState('');
  const [testName, setTestName] = useState('');
  const [specimenType, setSpecimenType] = useState('Whole Blood (EDTA)');
  const [price, setPrice] = useState('');
  const [tatHours, setTatHours] = useState('24');
  const [resultType, setResultType] = useState<'numeric' | 'text' | 'qualitative' | 'positive_negative'>('numeric');
  const [unit, setUnit] = useState('');
  const [refLow, setRefLow] = useState('');
  const [refHigh, setRefHigh] = useState('');
  const [refText, setRefText] = useState('');
  const [critLow, setCritLow] = useState('');
  const [critHigh, setCritHigh] = useState('');
  const [qualOptionsText, setQualOptionsText] = useState('');
  const [prepInstructions, setPrepInstructions] = useState('');
  const [testActive, setTestActive] = useState(true);

  // Package modal state
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [pkgCode, setPkgCode] = useState('');
  const [pkgName, setPkgName] = useState('');
  const [pkgPrice, setPkgPrice] = useState('');
  const [pkgDesc, setPkgDesc] = useState('');
  const [pkgTestIds, setPkgTestIds] = useState<string[]>([]);

  const categoriesQuery = useQuery({
    queryKey: ['catalog-categories'],
    queryFn: async () => (await apiRequest<Array<{ id: string; code: string; name: string }>>('/api/v1/catalog/categories')).data,
  });

  const testsQuery = useQuery({
    queryKey: ['catalog-tests', search],
    queryFn: async () => (await apiRequest<TestRow[]>(`/api/v1/catalog/tests?search=${encodeURIComponent(search)}`)).data,
  });

  const packagesQuery = useQuery({
    queryKey: ['catalog-packages'],
    queryFn: async () => (await apiRequest<PackageRow[]>('/api/v1/catalog/packages')).data,
  });

  const openNewTest = () => {
    setEditingTest(null);
    setCategoryId(categoriesQuery.data?.[0]?.id || '');
    setTestCode('');
    setTestName('');
    setSpecimenType('Whole Blood (EDTA)');
    setPrice('');
    setTatHours('24');
    setResultType('numeric');
    setUnit('');
    setRefLow('');
    setRefHigh('');
    setRefText('');
    setCritLow('');
    setCritHigh('');
    setQualOptionsText('');
    setPrepInstructions('');
    setTestActive(true);
    setTestModalOpen(true);
  };

  const openEditTest = (t: TestRow) => {
    setEditingTest(t);
    setCategoryId(t.category_id);
    setTestCode(t.test_code);
    setTestName(t.name);
    setSpecimenType(t.specimen_type);
    setPrice(t.price);
    setTatHours(String(t.turnaround_hours));
    setResultType(t.result_type);
    setUnit(t.unit || '');
    setRefLow(t.ref_range_low || '');
    setRefHigh(t.ref_range_high || '');
    setRefText(t.ref_range_text || '');
    setCritLow(t.critical_low || '');
    setCritHigh(t.critical_high || '');
    setQualOptionsText((t.qualitative_options || []).join(', '));
    setPrepInstructions(t.preparation_instructions || '');
    setTestActive(t.is_active);
    setTestModalOpen(true);
  };

  const saveTestMutation = useMutation({
    mutationFn: () => {
      const payload = {
        categoryId,
        testCode,
        name: testName,
        specimenType,
        preparationInstructions: prepInstructions,
        price: Number(price),
        turnaroundHours: Number(tatHours),
        resultType,
        unit,
        refRangeLow: refLow !== '' ? Number(refLow) : null,
        refRangeHigh: refHigh !== '' ? Number(refHigh) : null,
        refRangeText: refText,
        criticalLow: critLow !== '' ? Number(critLow) : null,
        criticalHigh: critHigh !== '' ? Number(critHigh) : null,
        qualitativeOptions: qualOptionsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        isActive: testActive,
      };
      if (editingTest) {
        return apiRequest(`/api/v1/catalog/tests/${editingTest.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest('/api/v1/catalog/tests', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      notify('success', editingTest ? 'Diagnostic test updated.' : 'Diagnostic test added.');
      setTestModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['catalog-tests'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to save test.'),
  });

  const savePackageMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/catalog/packages', {
        method: 'POST',
        body: JSON.stringify({
          packageCode: pkgCode,
          name: pkgName,
          packagePrice: Number(pkgPrice),
          description: pkgDesc,
          testIds: pkgTestIds,
          isActive: true,
        }),
      }),
    onSuccess: () => {
      notify('success', 'Test package created.');
      setPkgModalOpen(false);
      setPkgCode('');
      setPkgName('');
      setPkgPrice('');
      setPkgDesc('');
      setPkgTestIds([]);
      queryClient.invalidateQueries({ queryKey: ['catalog-packages'] });
    },
    onError: (err) => notify('error', err instanceof Error ? err.message : 'Unable to save package.'),
  });

  return (
    <div className="space-y-5">
      <PageToolbar>
        <TabGroup
          tabs={[
            { id: 'tests', label: 'Diagnostic Tests' },
            { id: 'packages', label: 'Test Packages' },
          ]}
          value={tab}
          onChange={setTab}
        />

        {can(PERMISSIONS.CATALOG_MANAGE) && (
          <div className="flex flex-wrap items-center gap-2">
            {tab === 'tests' ? (
              <Button onClick={openNewTest}>
                <Plus className="h-4 w-4" />
                Add Diagnostic Test
              </Button>
            ) : (
              <Button onClick={() => setPkgModalOpen(true)}>
                <Plus className="h-4 w-4" />
                Create Test Package
              </Button>
            )}
          </div>
        )}
      </PageToolbar>

      {tab === 'tests' ? (
        <>
          <SearchBar value={search} onChange={setSearch} placeholder="Search test code, name, or specimen..." />
          {testsQuery.isLoading ? (
            <LoadingState message="Loading diagnostic catalog..." />
          ) : testsQuery.isError ? (
            <ErrorState message={testsQuery.error.message} />
          ) : (testsQuery.data?.length || 0) === 0 ? (
            <EmptyState
              title="No diagnostic tests configured"
              description="Add diagnostic tests with configurable specimen types, prices, turnaround times, and reference ranges."
              action={can(PERMISSIONS.CATALOG_MANAGE) ? <Button onClick={openNewTest}>Add First Test</Button> : undefined}
            />
          ) : (
            <TableContainer>
              <table className="dcms-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Test Name</th>
                    <th>Category / Specimen</th>
                    <th>Reference / Unit</th>
                    <th className="text-right">Price</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {testsQuery.data!.map((t) => (
                    <tr key={t.id}>
                      <td className="font-mono text-xs font-semibold text-[#123C32] whitespace-nowrap">{t.test_code}</td>
                      <td>
                        <div className="font-medium text-[#17251F]">{t.name}</div>
                        <div className="text-xs text-[#78847D]">TAT {t.turnaround_hours}h · {t.result_type}</div>
                      </td>
                      <td className="text-xs text-[#78847D]">
                        <div className="text-[#17251F]">{t.category_name}</div>
                        <div>{t.specimen_type}</div>
                      </td>
                      <td className="font-mono text-xs text-[#78847D]">
                        {t.ref_range_text ||
                          (t.ref_range_low != null && t.ref_range_high != null
                            ? `${t.ref_range_low} – ${t.ref_range_high}`
                            : '—')}{' '}
                        {t.unit || ''}
                      </td>
                      <td className="text-right font-mono font-medium tabular-nums text-[#17251F] whitespace-nowrap">{t.price}</td>
                      <td><StatusBadge status={t.is_active ? 'active' : 'inactive'} /></td>
                      <td className="text-right">
                        {can(PERMISSIONS.CATALOG_MANAGE) && (
                          <ActionCell>
                            <Button size="sm" variant="ghost" onClick={() => openEditTest(t)}>
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                          </ActionCell>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableContainer>
          )}
        </>
      ) : packagesQuery.isLoading ? (
        <LoadingState message="Loading test packages..." />
      ) : (packagesQuery.data?.length || 0) === 0 ? (
        <EmptyState
          title="No test packages configured"
          description="Bundle multiple diagnostic tests under one package price."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
          {packagesQuery.data!.map((pkg) => (
            <div key={pkg.id} className="dcms-card p-5 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-[#16834B]">{pkg.package_code}</span>
                    <h3 className="text-sm font-semibold text-[#17251F]">{pkg.name}</h3>
                  </div>
                  <span className="font-mono text-base font-bold text-[#17251F] tabular-nums shrink-0">{pkg.package_price}</span>
                </div>
                {pkg.description && <p className="text-xs text-[#78847D]">{pkg.description}</p>}
              </div>
              <div className="text-xs text-[#78847D] pt-3 border-t border-[#E8EDE9]">
                Includes {pkg.tests.length} test(s): {pkg.tests.map((t) => t.name).join(', ')}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Test Modal */}
      <Modal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        title={editingTest ? `Edit Test · ${editingTest.test_code}` : 'Add Diagnostic Test'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveTestMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormField label="Test Code" required>
              <Input required value={testCode} onChange={(e) => setTestCode(e.target.value)} placeholder="CBC" />
            </FormField>
            <FormField label="Category" required>
              <Select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {(categoriesQuery.data || []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField label="Price" required>
              <Input type="number" step="0.01" min={0} required value={price} onChange={(e) => setPrice(e.target.value)} />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Test Name" required>
              <Input required value={testName} onChange={(e) => setTestName(e.target.value)} placeholder="Complete Blood Count" />
            </FormField>
            <FormField label="Specimen Type" required>
              <Input required value={specimenType} onChange={(e) => setSpecimenType(e.target.value)} />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormField label="Result Type" required>
              <Select value={resultType} onChange={(e) => setResultType(e.target.value as TestRow['result_type'])}>
                <option value="numeric">Numeric</option>
                <option value="positive_negative">Positive / Negative</option>
                <option value="qualitative">Qualitative Options</option>
                <option value="text">Free Text / Narrative</option>
              </Select>
            </FormField>
            <FormField label="Unit">
              <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="g/dL, mg/dL, U/L" />
            </FormField>
            <FormField label="Turnaround (hours)" required>
              <Input type="number" min={1} required value={tatHours} onChange={(e) => setTatHours(e.target.value)} />
            </FormField>
          </div>

          {resultType === 'numeric' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Ref Low"><Input type="number" step="any" value={refLow} onChange={(e) => setRefLow(e.target.value)} /></FormField>
              <FormField label="Ref High"><Input type="number" step="any" value={refHigh} onChange={(e) => setRefHigh(e.target.value)} /></FormField>
              <FormField label="Critical Low"><Input type="number" step="any" value={critLow} onChange={(e) => setCritLow(e.target.value)} /></FormField>
              <FormField label="Critical High"><Input type="number" step="any" value={critHigh} onChange={(e) => setCritHigh(e.target.value)} /></FormField>
            </div>
          )}

          {resultType === 'qualitative' && (
            <FormField label="Qualitative Options (comma-separated)">
              <Input value={qualOptionsText} onChange={(e) => setQualOptionsText(e.target.value)} placeholder="Trace, 1+, 2+, 3+" />
            </FormField>
          )}

          <FormField label="Reference Range Display Text (optional)">
            <Input value={refText} onChange={(e) => setRefText(e.target.value)} placeholder="e.g. Adult Male: 13.5 - 17.5" />
          </FormField>
          <FormField label="Preparation Instructions">
            <Textarea rows={2} value={prepInstructions} onChange={(e) => setPrepInstructions(e.target.value)} />
          </FormField>
          <CheckboxField
            checked={testActive}
            onChange={setTestActive}
            label="Active for new test orders"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setTestModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saveTestMutation.isPending}>Save Test</Button>
          </div>
        </form>
      </Modal>

      {/* Package Modal */}
      <Modal open={pkgModalOpen} onClose={() => setPkgModalOpen(false)} title="Create Diagnostic Package">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            savePackageMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormField label="Package Code" required>
              <Input required value={pkgCode} onChange={(e) => setPkgCode(e.target.value)} placeholder="PKG-EXEC" />
            </FormField>
            <FormField label="Package Name" required>
              <Input required value={pkgName} onChange={(e) => setPkgName(e.target.value)} />
            </FormField>
            <FormField label="Package Price" required>
              <Input type="number" step="0.01" min={0} required value={pkgPrice} onChange={(e) => setPkgPrice(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Description">
            <Textarea rows={2} value={pkgDesc} onChange={(e) => setPkgDesc(e.target.value)} />
          </FormField>
          <div>
            <p className="text-xs font-medium text-[#17251F] mb-2">Included Diagnostic Tests *</p>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-[#E8EDE9] divide-y divide-[#E8EDE9]">
              {(testsQuery.data || []).map((t) => (
                <label key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#EAF4EE]/40 cursor-pointer">
                  <span className="flex items-center gap-2 text-[#17251F] min-w-0">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-[#D5DFD9] accent-[#16834B] shrink-0"
                      checked={pkgTestIds.includes(t.id)}
                      onChange={() =>
                        setPkgTestIds(
                          pkgTestIds.includes(t.id)
                            ? pkgTestIds.filter((x) => x !== t.id)
                            : [...pkgTestIds, t.id]
                        )
                      }
                    />
                    <span className="truncate">{t.test_code} · {t.name}</span>
                  </span>
                  <span className="font-mono text-[#78847D] tabular-nums shrink-0">{t.price}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPkgModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={savePackageMutation.isPending}>Create Package</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
