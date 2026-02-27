import { useState } from 'react';
import React from 'react';
import {
  Dropdown,
  DropdownItem,
  DropdownList,
  MenuToggle,
  type MenuToggleElement,
} from '@patternfly/react-core';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { useVmAction } from './api';
import type { VmResource } from './api';
import { useAddTask } from '@/lib/task-context';

const DESTRUCTIVE_ACTIONS = new Set(['stop', 'shutdown', 'reboot']);

const ACTION_LABELS: Record<string, string> = {
  start: 'Start',
  stop: 'Stop',
  shutdown: 'Shutdown',
  reboot: 'Reboot',
  migrate: 'Migrate',
  snapshot: 'Snapshot',
};

interface Props {
  clusterId: string;
  vm: VmResource;
  onTaskStarted?: (taskId: string, upid: string) => void;
}

export function VmActions({ clusterId, vm, onTaskStarted }: Props) {
  const vmAction = useVmAction();
  const addTask = useAddTask();
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const availableActions = vm.status === 'running'
    ? ['stop', 'shutdown', 'reboot', 'migrate', 'snapshot']
    : ['start'];

  const executeAction = async (action: string) => {
    const result = await vmAction.mutateAsync({
      clusterId,
      vmid: vm.vmid,
      action: { action: action as 'start' | 'stop' | 'shutdown' | 'reboot' | 'migrate' | 'snapshot' },
    });
    addTask({ taskId: result.taskId, label: `${action} ${vm.name} (${vm.vmid})`, clusterId });
    onTaskStarted?.(result.taskId, result.upid);
    setPendingAction(null);
  };

  const handleAction = (action: string) => {
    setMenuOpen(false);
    if (DESTRUCTIVE_ACTIONS.has(action)) {
      setPendingAction(action);
    } else {
      void executeAction(action);
    }
  };

  return (
    <>
      <Dropdown
        isOpen={menuOpen}
        onOpenChange={setMenuOpen}
        toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
          <MenuToggle
            ref={toggleRef}
            onClick={() => setMenuOpen((o) => !o)}
            isExpanded={menuOpen}
          >
            Actions
          </MenuToggle>
        )}
      >
        <DropdownList>
          {availableActions.map((action) => (
            <DropdownItem key={action} onClick={() => handleAction(action)}>
              {ACTION_LABELS[action]}
            </DropdownItem>
          ))}
        </DropdownList>
      </Dropdown>

      <ConfirmDialog
        open={!!pendingAction}
        onOpenChange={(o) => !o && setPendingAction(null)}
        title={`${ACTION_LABELS[pendingAction ?? '']} "${vm.name}"?`}
        description={`This will ${pendingAction} the ${vm.type}. Confirm to proceed.`}
        confirmLabel={ACTION_LABELS[pendingAction ?? ''] ?? 'Confirm'}
        variant="destructive"
        onConfirm={() => pendingAction && void executeAction(pendingAction)}
      />
    </>
  );
}
