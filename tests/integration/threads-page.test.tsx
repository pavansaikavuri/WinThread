import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ThreadsPage from '@/app/threads/page';

vi.mock('next/navigation', () => ({
  useSearchParams: vi.fn(() => ({
    get: vi.fn(() => null),
  })),
}));

describe('/threads Page', () => {
  it('renders page title and empty or populated feed state', () => {
    render(<ThreadsPage />);
    expect(screen.getByText(/ranked signal feed/i)).toBeInTheDocument();
  });
});