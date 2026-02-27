import { Modal, ModalVariant, Button } from '@patternfly/react-core';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'destructive';
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'default',
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Modal
      variant={ModalVariant.small}
      title={title}
      isOpen={open}
      onClose={() => onOpenChange(false)}
      aria-labelledby="confirm-dialog-title"
      actions={[
        <Button
          key="confirm"
          variant={variant === 'destructive' ? 'danger' : 'primary'}
          onClick={() => {
            onConfirm();
            onOpenChange(false);
          }}
        >
          {confirmLabel}
        </Button>,
        <Button key="cancel" variant="link" onClick={() => onOpenChange(false)}>
          {cancelLabel}
        </Button>,
      ]}
    >
      {description}
    </Modal>
  );
}
