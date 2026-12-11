// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, vi } from 'vitest';
import App from '../src/App';
import { planImport } from '../src/lib/importMap';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('planImport uses the same rules as the server', () => {
  const cols: any[] = [
    { id: 'd', name: 'When', type: 'date', options: [] },
    { id: 't', name: 'Note', type: 'text', options: [] },
  ];
  it('rejects an impossible date before anything is sent', () => {
    expect(planImport([['When'], ['2024-02-31']], cols).errors[0]).toMatch(/Row 2.*When/);
  });
  it('rejects over-long text and NUL characters', () => {
    expect(planImport([['Note'], ['x'.repeat(10001)]], cols).errors[0]).toMatch(/Row 2.*Note/);
    expect(planImport([['Note'], ['a\u0000b']], cols).errors[0]).toMatch(/Row 2.*Note/);
  });
  it('still accepts valid rows', () => {
    const plan = planImport([['When', 'Note'], ['2024-02-29', 'ok']], cols);
    expect(plan.errors).toEqual([]);
    expect(plan.rows).toEqual([{ d: '2024-02-29', t: 'ok' }]);
  });
});

describe('grid ignores stale responses', () => {
  it('shows the newest request even when an older one answers last', async () => {
    const pending: { url: string; resolve: (v: unknown) => void }[] = [];
    const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.startsWith('/api/auth/me')) return Promise.resolve(json({ email: 'a@b.test' }));
        if (url.startsWith('/api/tables')) return Promise.resolve(json({ id: 't1', project_id: 'p1', name: 'T' }));
        if (url.startsWith('/api/projects')) return Promise.resolve(json({ id: 'p1', name: 'P' }));
        if (url.startsWith('/api/columns'))
          return Promise.resolve(json([{ id: 'c1', name: 'Name', type: 'text', options: [] }]));
        if (url.startsWith('/api/rows')) return new Promise((resolve) => pending.push({ url, resolve: (b) => resolve(json(b)) }));
        return Promise.resolve(json({}));
      }),
    );
    render(
      <MemoryRouter initialEntries={['/t/p1/t1']}>
        <App />
      </MemoryRouter>,
    );
    const page = (name: string) => ({ rows: [{ id: name, data: { c1: name } }], nextOffset: 'c2', pageSize: 100 });

    await waitFor(() => expect(pending.length).toBe(1));
    pending[0].resolve(page('initial'));
    await screen.findByDisplayValue('initial');

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(pending.length).toBe(2));
    fireEvent.click(screen.getByTitle('Sort'));
    await waitFor(() => expect(pending.length).toBe(3));

    pending[2].resolve(page('newest')); // answers first
    await screen.findByDisplayValue('newest');
    pending[1].resolve(page('stale')); // older request answers last
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByDisplayValue('stale')).toBeNull();
    expect(screen.getByDisplayValue('newest')).toBeInTheDocument();
  });
});
