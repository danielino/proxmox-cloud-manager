import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Modal,
  ModalVariant,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  TextInput,
  Checkbox,
  Button,
  ActionGroup,
  Alert,
} from '@patternfly/react-core';
import { useCreateCluster } from './api';

const schema = z.object({
  name: z.string().min(1, 'Name required').max(64),
  endpoints: z
    .array(
      z.object({
        host: z.string().min(1, 'Host required'),
        port: z.number().int().min(1).max(65535),
      }),
    )
    .min(1, 'At least one endpoint required'),
  apiTokenId: z.string().min(1, 'Token ID required (user@realm!tokenid)'),
  apiTokenSecret: z.string().min(1, 'Token secret required'),
  tlsVerify: z.boolean().default(false),
});

type FormValues = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddClusterDialog({ open, onOpenChange }: Props) {
  const createCluster = useCreateCluster();
  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    formState: { errors, isSubmitting },
    setError,
    reset,
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { endpoints: [{ host: '', port: 8006 }], tlsVerify: false },
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'endpoints' });
  const tlsVerify = watch('tlsVerify');

  const onSubmit = async (data: FormValues) => {
    try {
      await createCluster.mutateAsync(data);
      reset();
      onOpenChange(false);
    } catch (err: unknown) {
      setError('root', { message: (err as Error).message });
    }
  };

  return (
    <Modal
      variant={ModalVariant.medium}
      title="Add Proxmox Cluster"
      isOpen={open}
      onClose={() => onOpenChange(false)}
      aria-labelledby="add-cluster-modal-title"
    >
      <Form onSubmit={handleSubmit(onSubmit)}>
        <FormGroup label="Cluster Name" fieldId="name" isRequired>
          <TextInput
            id="name"
            placeholder="production"
            {...register('name')}
            validated={errors.name ? 'error' : 'default'}
          />
          {errors.name && (
            <FormHelperText>
              <HelperText>
                <HelperTextItem variant="error">{errors.name.message}</HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </FormGroup>

        <FormGroup label="Endpoints" fieldId="endpoints">
          {fields.map((field, i) => (
            <div key={field.id} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <TextInput
                {...register(`endpoints.${i}.host`)}
                placeholder="192.168.1.10"
                style={{ flex: 1 }}
                aria-label={`Endpoint ${i + 1} host`}
              />
              <TextInput
                {...register(`endpoints.${i}.port`, { valueAsNumber: true })}
                type="number"
                placeholder="8006"
                style={{ width: 100 }}
                aria-label={`Endpoint ${i + 1} port`}
              />
              {fields.length > 1 && (
                <Button variant="plain" onClick={() => remove(i)} aria-label="Remove endpoint">
                  ✕
                </Button>
              )}
            </div>
          ))}
          <Button
            variant="link"
            isInline
            onClick={() => append({ host: '', port: 8006 })}
          >
            + Add endpoint
          </Button>
        </FormGroup>

        <FormGroup label="API Token ID" fieldId="apiTokenId" isRequired>
          <TextInput
            id="apiTokenId"
            placeholder="admin@pam!cloudmgr"
            {...register('apiTokenId')}
            validated={errors.apiTokenId ? 'error' : 'default'}
          />
          {errors.apiTokenId && (
            <FormHelperText>
              <HelperText>
                <HelperTextItem variant="error">{errors.apiTokenId.message}</HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </FormGroup>

        <FormGroup label="API Token Secret" fieldId="apiTokenSecret" isRequired>
          <TextInput
            id="apiTokenSecret"
            type="password"
            placeholder="UUID secret"
            {...register('apiTokenSecret')}
            validated={errors.apiTokenSecret ? 'error' : 'default'}
          />
          {errors.apiTokenSecret && (
            <FormHelperText>
              <HelperText>
                <HelperTextItem variant="error">{errors.apiTokenSecret.message}</HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </FormGroup>

        <Checkbox
          id="tlsVerify"
          label="Verify TLS certificate"
          isChecked={tlsVerify}
          onChange={(_evt, checked) => setValue('tlsVerify', checked)}
        />

        {errors.root && (
          <Alert variant="danger" isInline title={errors.root.message} />
        )}

        <ActionGroup>
          <Button
            variant="primary"
            type="submit"
            isLoading={isSubmitting}
            isDisabled={isSubmitting}
          >
            {isSubmitting ? 'Connecting…' : 'Add Cluster'}
          </Button>
          <Button variant="link" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </ActionGroup>
      </Form>
    </Modal>
  );
}
