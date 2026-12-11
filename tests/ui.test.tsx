// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, vi } from 'vitest';
import App from '../src/App';
import { planImport } from '../src/lib/importMap';

type Call = { url: string; method: string; body: any };
let calls: Call[] = [];

function mockFetch(routes: Record<string, (c: Call) => { status?: number; json: unknown }>) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const key = Object.keys(routes).find((k) => `${call.method} ${url}`.startsWith(k));
      const r = key ? routes[key](call) : { status: 404, json: { error: 'not mocked' } };
      const status = r.status ?? 200;
      return { ok: status < 400, status, json: async () => r.json } as Response;
    }),
  );
}

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sign-in', () => {
  it('shows an error on a 401 and has no sign-up or reset links', async () => {
    mockFetch({ 'POST /api/auth/login': () => ({ status: 401, json: { error: 'Incorrect email or password' } }) });
    renderAt('/login');
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password');
    expect(screen.queryByText(/sign up|forgot|reset|register/i)).toBeNull();
  });

  it('redirects an unauthenticated visit to the sign-in page', async () => {
    mockFetch({ 'GET /api/auth/me': () => ({ status: 401, json: { error: 'Not signed in' } }) });
    renderAt('/');
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });
});

describe('projects', () => {
  const me = () => ({ json: { email: 'admin@example.test' } });

  it('lists projects and asks before deleting', async () => {
    mockFetch({
      'GET /api/auth/me': me,
      'GET /api/projects': () => ({ json: [{ id: 'p1', name: 'Alpha', description: '', created_at: '', table_count: 2 }] }),
      'DELETE /api/projects': () => ({ json: { ok: true } }),
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderAt('/');
    expect(await screen.findByText('Alpha')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }));
    expect(confirm).toHaveBeenCalled();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('creates a project', async () => {
    mockFetch({
      'GET /api/auth/me': me,
      'GET /api/projects': () => ({ json: [] }),
      'POST /api/projects': () => ({ status: 201, json: { id: 'p2', name: 'Beta' } }),
    });
    renderAt('/');
    fireEvent.change(await screen.findByLabelText('New project name'), { target: { value: 'Beta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Beta' }));
  });
});

describe('table grid', () => {
  const cols = [
    { id: 'c1', table_id: 't1', name: 'Name', type: 'text', options: [] },
    { id: 'c2', table_id: 't1', name: 'Qty', type: 'number', options: [] },
  ];
  function setup() {
    mockFetch({
      'GET /api/auth/me': () => ({ json: { email: 'admin@example.test' } }),
      'GET /api/tables?id=t1': () => ({ json: { id: 't1', project_id: 'p1', name: 'Items', project_name: 'Alpha' } }),
      'GET /api/columns': () => ({ json: cols }),
      'GET /api/rows': () => ({ json: { rows: [{ id: 'r1', data: { c1: 'Pen', c2: 3 } }], total: 150, page: 1, pageSize: 100 } }),
      'PATCH /api/rows': (c) => ({ json: { id: 'r1', data: { c1: 'Pen', c2: 3, ...c.body.data } } }),
      'POST /api/rows': (c) => ({ status: 201, json: { inserted: c.body.rows?.length } }),
    });
    renderAt('/t/t1');
  }

  it('saves an edited cell with PATCH', async () => {
    setup();
    const input = await screen.findByDisplayValue('Pen');
    fireEvent.change(input, { target: { value: 'Pencil' } });
    fireEvent.blur(input);
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ data: { c1: 'Pencil' } }));
    expect(calls.find((c) => c.method === 'PATCH')?.url).toBe('/api/rows?id=r1');
  });

  it('adds N rows in one bulk call', async () => {
    setup();
    await screen.findByDisplayValue('Pen');
    fireEvent.change(screen.getByLabelText('Number of rows to add'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 25 rows' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body.rows).toHaveLength(25));
  });

  it('shows pagination and export links', async () => {
    setup();
    expect(await screen.findByText(/Page 1 of 2 · 150 rows/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute('href', '/api/export?scope=table&id=t1&format=csv');
    expect(screen.getByRole('link', { name: 'Export JSON' })).toHaveAttribute('href', '/api/export?scope=table&id=t1&format=json');
  });
});

describe('planImport', () => {
  const cols: any[] = [
    { id: 'c1', name: 'Name', type: 'text', options: [] },
    { id: 'c2', name: 'Qty', type: 'number', options: [] },
    { id: 'c3', name: 'Done', type: 'checkbox', options: [] },
  ];
  it('maps headers case-insensitively, converts types and ignores unknown columns', () => {
    const plan = planImport([['name', 'QTY', 'done', 'extra'], ['Pen', '3', 'yes', 'x'], ['Ink', '', 'false', 'y']], cols);
    expect(plan.errors).toEqual([]);
    expect(plan.ignored).toEqual(['extra']);
    expect(plan.rows).toEqual([{ c1: 'Pen', c2: 3, c3: true }, { c1: 'Ink', c3: false }]);
  });
  it('reports bad values with row numbers and refuses files with no matching columns', () => {
    expect(planImport([['Qty'], ['abc']], cols).errors[0]).toMatch(/Row 2.*Qty.*abc/);
    expect(planImport([['zzz'], ['1']], cols).errors[0]).toMatch(/No CSV column matches/);
    expect(planImport([['Name']], cols).errors[0]).toMatch(/header row and at least one data row/);
  });
});
