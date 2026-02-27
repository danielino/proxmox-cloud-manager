import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusIndicator } from '../../../src/components/shared/StatusIndicator';

describe('StatusIndicator', () => {
  it('renders status label capitalized', () => {
    render(<StatusIndicator status="running" />);
    expect(screen.getByText('running')).toBeInTheDocument();
  });

  it('renders stopped status', () => {
    render(<StatusIndicator status="stopped" />);
    expect(screen.getByText('stopped')).toBeInTheDocument();
  });

  it('renders error status', () => {
    render(<StatusIndicator status="error" />);
    expect(screen.getByText('error')).toBeInTheDocument();
  });

  it('applies sm size class', () => {
    const { container } = render(<StatusIndicator status="running" size="sm" />);
    expect(container.firstChild).toHaveClass('text-xs');
  });

  it('defaults to md size', () => {
    const { container } = render(<StatusIndicator status="running" />);
    expect(container.firstChild).toHaveClass('text-sm');
  });
});
