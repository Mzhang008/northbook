import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
  type Row,
  type FilterFn,
} from '@tanstack/react-table';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Download, Search, X, ChevronsUpDown } from 'lucide-react';
import { Button } from './ui/button';
import { Input, Select } from './ui/input';
import { Checkbox, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from './ui/primitives';
import { cn } from '@/lib/cn';
import { downloadText, toCSV, type CsvCell } from '@/lib/csv';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    align?: 'left' | 'right';
    /** Value written to CSV exports. Omit to exclude the column from CSV. */
    csv?: (row: TData) => CsvCell;
    /** Plain-text label for column menus, CSV headers and mobile cards. */
    label?: string;
    /** Hide this column in the mobile card layout. */
    hideOnCard?: boolean;
    className?: string;
  }
}

export interface FacetFilter {
  columnId: string;
  label: string;
  options: { value: string; label: string }[];
}

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  getRowId: (row: T) => string;
  searchPlaceholder?: string;
  /** Text searched by the global search box. */
  searchText?: (row: T) => string;
  filters?: FacetFilter[];
  initialFilters?: ColumnFiltersState;
  initialSorting?: SortingState;
  initialHidden?: VisibilityState;
  onRowClick?: (row: T) => void;
  bulkActions?: (rows: T[], clear: () => void) => ReactNode;
  toolbar?: ReactNode;
  exportName?: string;
  empty: ReactNode;
  pageSize?: number;
  /** Title column id used as the heading of mobile cards. */
  cardTitle?: string;
  footer?: ReactNode;
  storageKey?: string;
}

export const equalsFilter: FilterFn<unknown> = (row, columnId, value) => {
  if (value === undefined || value === '' || value === null) return true;
  const v = row.getValue(columnId);
  if (Array.isArray(v)) return v.includes(value);
  return String(v) === String(value);
};

export function selectColumn<T>(): ColumnDef<T, unknown> {
  return {
    id: '__select',
    enableSorting: false,
    enableHiding: false,
    meta: { hideOnCard: true, className: 'w-8' },
    header: ({ table }) => (
      <Checkbox
        aria-label="Select all rows on this page"
        checked={table.getIsAllPageRowsSelected() ? true : table.getIsSomePageRowsSelected() ? 'indeterminate' : false}
        onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
      />
    ),
    cell: ({ row }) => <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} onClick={(e) => e.stopPropagation()} />,
  };
}

function readHidden(key: string | undefined, fallback: VisibilityState): VisibilityState {
  if (!key) return fallback;
  try {
    const raw = localStorage.getItem(`northbook.cols.${key}`);
    return raw ? { ...fallback, ...(JSON.parse(raw) as VisibilityState) } : fallback;
  } catch {
    return fallback;
  }
}

export function DataTable<T>({
  data,
  columns,
  getRowId,
  searchPlaceholder = 'Search…',
  searchText,
  filters = [],
  initialFilters = [],
  initialSorting = [],
  initialHidden = {},
  onRowClick,
  bulkActions,
  toolbar,
  exportName,
  empty,
  pageSize = 25,
  cardTitle,
  footer,
  storageKey,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(initialFilters);
  const [globalFilter, setGlobalFilter] = useState('');
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() => readHidden(storageKey, initialHidden));

  const filterKey = JSON.stringify(initialFilters);
  useEffect(() => {
    setColumnFilters(JSON.parse(filterKey) as ColumnFiltersState);
  }, [filterKey]);

  useEffect(() => {
    if (storageKey) localStorage.setItem(`northbook.cols.${storageKey}`, JSON.stringify(columnVisibility));
  }, [columnVisibility, storageKey]);

  const searchIndex = useMemo(() => {
    const m = new Map<string, string>();
    if (searchText) for (const r of data) m.set(getRowId(r), searchText(r).toLowerCase());
    return m;
  }, [data, searchText, getRowId]);

  const table = useReactTable({
    data,
    columns,
    getRowId: (r) => getRowId(r),
    state: { sorting, columnFilters, globalFilter, rowSelection, columnVisibility },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row, _id, value: string) => {
      if (!value) return true;
      const hay = searchIndex.get(row.id) ?? '';
      return value
        .toLowerCase()
        .split(/\s+/)
        .every((t) => hay.includes(t));
    },
    defaultColumn: { filterFn: equalsFilter as FilterFn<T> },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
    autoResetPageIndex: true,
  });

  // Drop selections for rows that no longer exist (e.g. after delete).
  useEffect(() => {
    const ids = new Set(data.map(getRowId));
    setRowSelection((s) => {
      const next: RowSelectionState = {};
      let changed = false;
      for (const k of Object.keys(s)) {
        if (ids.has(k)) next[k] = s[k];
        else changed = true;
      }
      return changed ? next : s;
    });
  }, [data, getRowId]);

  const selected = table.getSelectedRowModel().rows.map((r) => r.original);
  const filteredRows = table.getFilteredRowModel().rows;
  const rows = table.getRowModel().rows;
  const pageCount = table.getPageCount();
  const { pageIndex } = table.getState().pagination;
  const hasFilters = !!globalFilter || columnFilters.some((f) => f.value !== '' && f.value !== undefined);

  const exportCsv = () => {
    const cols = table.getAllLeafColumns().filter((c) => c.getIsVisible() && c.columnDef.meta?.csv);
    const headers = cols.map((c) => c.columnDef.meta?.label ?? c.id);
    const source = selected.length ? selected : filteredRows.map((r) => r.original);
    const body = source.map((r) => cols.map((c) => c.columnDef.meta?.csv?.(r) ?? ''));
    downloadText(`${exportName ?? 'export'}-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(headers, body));
  };

  const visibleCells = (row: Row<T>) => row.getVisibleCells();

  return (
    <div className="rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
          <Input value={globalFilter} onChange={(e) => setGlobalFilter(e.target.value)} placeholder={searchPlaceholder} aria-label="Search table" className="h-7 pl-7" />
        </div>
        {filters.map((f) => {
          const col = table.getColumn(f.columnId);
          if (!col) return null;
          return (
            <Select key={f.columnId} aria-label={`Filter by ${f.label}`} className="h-7 w-auto min-w-[120px] text-xs" value={(col.getFilterValue() as string | undefined) ?? ''} onChange={(e) => col.setFilterValue(e.target.value || undefined)}>
              <option value="">All {f.label.toLowerCase()}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          );
        })}
        {hasFilters && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setGlobalFilter('');
              setColumnFilters([]);
            }}
          >
            <X /> Reset
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1">
          {toolbar}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" aria-label="Show or hide columns">
                <Columns3 /> <span className="hidden sm:inline">Columns</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
              {table
                .getAllLeafColumns()
                .filter((c) => c.getCanHide())
                .map((c) => (
                  <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()}>
                    {c.columnDef.meta?.label ?? c.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" variant="ghost" onClick={exportCsv} disabled={!filteredRows.length} aria-label="Export CSV">
            <Download /> <span className="hidden sm:inline">CSV</span>
          </Button>
        </div>
      </div>

      {selected.length > 0 && bulkActions && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-accent-soft/60 px-3 py-1.5 animate-fade-in">
          <span className="text-xs font-medium">{selected.length} selected</span>
          <Button size="sm" variant="ghost" onClick={() => table.resetRowSelection()}>
            Clear
          </Button>
          <div className="ml-auto flex flex-wrap gap-1.5">{bulkActions(selected, () => table.resetRowSelection())}</div>
        </div>
      )}

      {data.length === 0 ? (
        empty
      ) : rows.length === 0 ? (
        <div className="px-4 py-12 text-center text-[13px] text-subtle">
          No results match your filters.{' '}
          <button
            className="font-medium text-accent hover:underline"
            onClick={() => {
              setGlobalFilter('');
              setColumnFilters([]);
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id} className="border-b border-border">
                    {hg.headers.map((h) => {
                      const meta = h.column.columnDef.meta;
                      const sorted = h.column.getIsSorted();
                      return (
                        <th
                          key={h.id}
                          scope="col"
                          aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                          className={cn('h-8 whitespace-nowrap px-3 text-left text-2xs font-medium uppercase tracking-wide text-subtle', meta?.align === 'right' && 'text-right', meta?.className)}
                        >
                          {h.isPlaceholder ? null : h.column.getCanSort() ? (
                            <button className={cn('inline-flex items-center gap-1 hover:text-fg', meta?.align === 'right' && 'flex-row-reverse')} onClick={h.column.getToggleSortingHandler()}>
                              {flexRender(h.column.columnDef.header, h.getContext())}
                              {sorted === 'asc' ? <ArrowUp className="size-3" /> : sorted === 'desc' ? <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-40" />}
                            </button>
                          ) : (
                            flexRender(h.column.columnDef.header, h.getContext())
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    data-state={row.getIsSelected() ? 'selected' : undefined}
                    className={cn('group border-b border-border last:border-0 transition-colors duration-150 hover:bg-surface-2/60 data-[state=selected]:bg-accent-soft/50', onRowClick && 'cursor-pointer')}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (e) => {
                            if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(row.original);
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                  >
                    {visibleCells(row).map((cell) => {
                      const meta = cell.column.columnDef.meta;
                      return (
                        <td key={cell.id} className={cn('h-10 px-3 py-1.5', meta?.align === 'right' && 'num', meta?.className)}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Mobile cards */}
          <ul className="divide-y divide-border md:hidden">
            {rows.map((row) => {
              const cells = visibleCells(row);
              const select = cells.find((c) => c.column.id === '__select');
              const title = cells.find((c) => c.column.id === cardTitle) ?? cells.find((c) => c.column.id !== '__select');
              const rest = cells.filter((c) => c !== title && c !== select && !c.column.columnDef.meta?.hideOnCard);
              return (
                <li key={row.id} className={cn('flex gap-3 px-3 py-3', row.getIsSelected() && 'bg-accent-soft/50')}>
                  {select && <div className="pt-0.5">{flexRender(select.column.columnDef.cell, select.getContext())}</div>}
                  <div
                    className={cn('min-w-0 flex-1', onRowClick && 'cursor-pointer')}
                    role={onRowClick ? 'button' : undefined}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(row.original) : undefined}
                  >
                    {title && <div className="mb-1.5 font-medium">{flexRender(title.column.columnDef.cell, title.getContext())}</div>}
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
                      {rest.map((c) => (
                        <div key={c.id} className="contents">
                          <dt className="text-xs text-subtle">{c.column.columnDef.meta?.label ?? c.column.id}</dt>
                          <dd className={cn('text-xs', c.column.columnDef.meta?.align === 'right' && 'num')}>{flexRender(c.column.columnDef.cell, c.getContext())}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {footer}
      {data.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-subtle">
          <span>
            {filteredRows.length === data.length ? `${data.length} ${data.length === 1 ? 'row' : 'rows'}` : `${filteredRows.length} of ${data.length} rows`}
          </span>
          {pageCount > 1 && (
            <div className="flex items-center gap-2">
              <Select aria-label="Rows per page" className="h-7 w-auto text-xs" value={table.getState().pagination.pageSize} onChange={(e) => table.setPageSize(Number(e.target.value))}>
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </Select>
              <span className="tabular-nums">
                Page {pageIndex + 1} of {pageCount}
              </span>
              <Button size="icon-sm" variant="ghost" aria-label="Previous page" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
                <ChevronLeft />
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Next page" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
