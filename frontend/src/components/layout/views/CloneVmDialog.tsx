import React, { useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Modal,
  ModalVariant,
  Button,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  FormSelect,
  FormSelectOption,
  TextInput,
  Radio,
  Alert,
  ActionGroup,
  Grid,
  GridItem,
  Spinner,
  Bullseye,
} from '@patternfly/react-core';
import {
  useClusterTemplates,
  useCloneVm,
  useNextVmId,
  useClusterStorages,
  type CloneVmRequest,
} from '@/features/clusters/api';

// ─── Validation ────────────────────────────────────────────────────────────

const cloneFormSchema = z
  .object({
    templateVmid: z.coerce.number().int().min(100, 'Select a template'),
    name: z
      .string()
      .min(1, 'Required')
      .max(64, 'Max 64 chars')
      .regex(/^[a-zA-Z][a-zA-Z0-9-]*$/, 'Must start with a letter; only letters, digits, hyphens'),
    newid: z.coerce.number().int().min(100, 'Min 100').max(999999999),
    full: z.boolean(),
    storage: z.string().optional(),
  })
  .refine(
    (v) => !v.full || (v.storage !== undefined && v.storage !== ''),
    { message: 'Storage is required for a full clone', path: ['storage'] },
  );

type CloneFormValues = z.infer<typeof cloneFormSchema>;

// ─── Component ─────────────────────────────────────────────────────────────

interface CloneVmDialogProps {
  clusterId: string;
  /** Pre-selected target node (from the right-clicked node). Used only as the
   *  clone target when the selected template lives on a different node. */
  nodeName: string;
  onClose: () => void;
  onTaskCreated?: (task: { taskId: string; label: string; clusterId: string }) => void;
}

export function CloneVmDialog({ clusterId, nodeName, onClose, onTaskCreated }: CloneVmDialogProps) {
  const { data: templates, isLoading: templatesLoading } = useClusterTemplates(clusterId);
  const { data: nextId } = useNextVmId(clusterId);
  const { data: storages } = useClusterStorages(clusterId);
  const cloneVm = useCloneVm();

  const storagesForImages = (storages ?? []).filter((s) => s.content.includes('images'));

  const {
    control,
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CloneFormValues>({
    resolver: zodResolver(cloneFormSchema),
    defaultValues: {
      templateVmid: 0,
      name: '',
      newid: 100,
      full: true,
      storage: '',
    },
  });

  // Pre-fill VMID
  useEffect(() => {
    if (nextId?.vmid) setValue('newid', nextId.vmid);
  }, [nextId, setValue]);

  // Pre-fill storage
  useEffect(() => {
    if (storagesForImages.length > 0 && !watch('storage')) {
      setValue('storage', storagesForImages[0].id);
    }
  }, [storages]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pre-select first template
  useEffect(() => {
    if (templates && templates.length > 0 && !watch('templateVmid')) {
      setValue('templateVmid', templates[0].vmid);
    }
  }, [templates]); // eslint-disable-line react-hooks/exhaustive-deps

  const fullClone = watch('full');
  const selectedTemplateVmid = watch('templateVmid');
  const selectedTemplate = (templates ?? []).find((t) => t.vmid === selectedTemplateVmid);

  const onSubmit = async (values: CloneFormValues) => {
    if (!selectedTemplate) return;

    const req: CloneVmRequest = {
      newid: values.newid,
      name: values.name,
      full: values.full,
      storage: values.full ? values.storage : undefined,
      // if the template lives on a different node than the one right-clicked,
      // request cloning to the right-clicked node
      target: selectedTemplate.node !== nodeName ? nodeName : undefined,
    };

    const result = await cloneVm.mutateAsync({
      clusterId,
      node: selectedTemplate.node,
      templateVmid: selectedTemplate.vmid,
      data: req,
    });

    onTaskCreated?.({
      taskId: result.taskId,
      label: `Clone "${selectedTemplate.name}" → "${values.name}"`,
      clusterId,
    });
    onClose();
  };

  const footer = (
    <ActionGroup>
      <Button
        variant="primary"
        onClick={handleSubmit(onSubmit)}
        isLoading={isSubmitting || cloneVm.isPending}
        isDisabled={isSubmitting || cloneVm.isPending || !templates?.length}
      >
        Clone VM
      </Button>
      <Button variant="link" onClick={onClose} isDisabled={isSubmitting || cloneVm.isPending}>
        Cancel
      </Button>
    </ActionGroup>
  );

  return (
    <Modal
      variant={ModalVariant.medium}
      title="Clone VM from Template"
      isOpen
      onClose={onClose}
      footer={footer}
    >
      {cloneVm.isError && (
        <Alert
          variant="danger"
          isInline
          title={cloneVm.error instanceof Error ? cloneVm.error.message : 'Clone failed'}
          style={{ marginBottom: 16 }}
        />
      )}

      {templatesLoading && (
        <Bullseye style={{ padding: 32 }}>
          <Spinner size="lg" />
        </Bullseye>
      )}

      {!templatesLoading && templates?.length === 0 && (
        <Alert
          variant="warning"
          isInline
          title="No templates found in this cluster"
          style={{ marginBottom: 16 }}
        >
          Mark a VM as a template in Proxmox before cloning.
        </Alert>
      )}

      {!templatesLoading && (templates?.length ?? 0) > 0 && (
        <Form>
          {/* ── Template selection ──────────────────── */}
          <FormGroup label="Source Template" isRequired fieldId="clone-template">
            <Controller
              name="templateVmid"
              control={control}
              render={({ field }) => (
                <FormSelect
                  id="clone-template"
                  aria-label="Source template"
                  value={field.value ?? ''}
                  onChange={(_e, v) => field.onChange(parseInt(v, 10))}
                  validated={errors.templateVmid ? 'error' : 'default'}
                >
                  {(templates ?? []).map((t) => (
                    <FormSelectOption
                      key={t.vmid}
                      value={t.vmid}
                      label={`${t.name}  (ID ${t.vmid} — ${t.node})`}
                    />
                  ))}
                </FormSelect>
              )}
            />
            {errors.templateVmid && (
              <FormHelperText>
                <HelperText>
                  <HelperTextItem variant="error">{errors.templateVmid.message}</HelperTextItem>
                </HelperText>
              </FormHelperText>
            )}
          </FormGroup>

          {/* ── New VM identity ─────────────────────── */}
          <Grid hasGutter>
            <GridItem span={8}>
              <FormGroup label="New VM Name" isRequired fieldId="clone-name">
                <TextInput
                  id="clone-name"
                  aria-label="New VM name"
                  isRequired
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
            </GridItem>
            <GridItem span={4}>
              <FormGroup label="VM ID" isRequired fieldId="clone-newid">
                <Controller
                  name="newid"
                  control={control}
                  render={({ field }) => (
                    <TextInput
                      id="clone-newid"
                      type="number"
                      aria-label="New VM ID"
                      value={field.value}
                      onChange={(_e, v) => field.onChange(parseInt(v, 10) || 0)}
                      validated={errors.newid ? 'error' : 'default'}
                    />
                  )}
                />
                {errors.newid && (
                  <FormHelperText>
                    <HelperText>
                      <HelperTextItem variant="error">{errors.newid.message}</HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                )}
              </FormGroup>
            </GridItem>
          </Grid>

          {/* ── Clone type ──────────────────────────── */}
          <FormGroup
            label="Clone Type"
            isRequired
            fieldId="clone-type"
            role="radiogroup"
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              <Controller
                name="full"
                control={control}
                render={({ field }) => (
                  <>
                    <Radio
                      id="clone-full"
                      name="clone-type"
                      label="Full clone — independent copy of all disks"
                      isChecked={field.value === true}
                      onChange={() => field.onChange(true)}
                    />
                    <Radio
                      id="clone-linked"
                      name="clone-type"
                      label="Linked clone — shares base disk with template (faster, needs QCOW2/VMDK)"
                      isChecked={field.value === false}
                      onChange={() => field.onChange(false)}
                    />
                  </>
                )}
              />
            </div>
          </FormGroup>

          {/* ── Storage (full clone only) ────────────── */}
          {fullClone && (
            <FormGroup label="Target Storage" isRequired fieldId="clone-storage">
              <Controller
                name="storage"
                control={control}
                render={({ field }) => (
                  <FormSelect
                    id="clone-storage"
                    aria-label="Target storage"
                    value={field.value ?? ''}
                    onChange={(_e, v) => field.onChange(v)}
                    validated={errors.storage ? 'error' : 'default'}
                  >
                    {storagesForImages.length === 0 && (
                      <FormSelectOption value="" label="Loading…" />
                    )}
                    {storagesForImages.map((s) => (
                      <FormSelectOption key={s.id} value={s.id} label={s.id} />
                    ))}
                  </FormSelect>
                )}
              />
              {errors.storage && (
                <FormHelperText>
                  <HelperText>
                    <HelperTextItem variant="error">{errors.storage.message}</HelperTextItem>
                  </HelperText>
                </FormHelperText>
              )}
            </FormGroup>
          )}

          {/* ── Target node info ────────────────────── */}
          {selectedTemplate && selectedTemplate.node !== nodeName && (
            <Alert
              variant="info"
              isInline
              title={`Template is on node "${selectedTemplate.node}" — clone will be placed on "${nodeName}"`}
            />
          )}
        </Form>
      )}
    </Modal>
  );
}
