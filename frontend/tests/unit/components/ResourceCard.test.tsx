import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ResourceCard } from '../../../src/components/shared/ResourceCard';

describe('ResourceCard', () => {
  it('renders CPU and Memory gauges', () => {
    render(
      <ResourceCard
        cpuUsed={4}
        cpuTotal={16}
        memoryUsedMB={4096}
        memoryTotalMB={16384}
      />,
    );
    expect(screen.getByText('CPU')).toBeInTheDocument();
    expect(screen.getByText('Memory')).toBeInTheDocument();
  });

  it('renders Disk gauge when disk props provided', () => {
    render(
      <ResourceCard
        cpuUsed={4}
        cpuTotal={16}
        memoryUsedMB={4096}
        memoryTotalMB={16384}
        diskUsedMB={10240}
        diskTotalMB={102400}
      />,
    );
    expect(screen.getByText('Disk')).toBeInTheDocument();
  });

  it('does not render Disk gauge when disk props not provided', () => {
    render(
      <ResourceCard
        cpuUsed={4}
        cpuTotal={16}
        memoryUsedMB={4096}
        memoryTotalMB={16384}
      />,
    );
    expect(screen.queryByText('Disk')).not.toBeInTheDocument();
  });

  it('shows percentage in label', () => {
    render(
      <ResourceCard
        cpuUsed={8}
        cpuTotal={16}
        memoryUsedMB={8192}
        memoryTotalMB={16384}
      />,
    );
    expect(screen.getByText(/50%/)).toBeInTheDocument();
  });
});
