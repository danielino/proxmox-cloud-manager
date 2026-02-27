// VmDetailPanel has been superseded by VmView in the PatternFly layout.
// This file is kept as a stub to prevent import errors.
import type { VmResource } from './api';

interface Props {
  clusterId: string;
  vm: VmResource;
  onClose: () => void;
}

export function VmDetailPanel({ onClose }: Props) {
  // Replaced by VmView - this component is deprecated
  void onClose;
  return null;
}
