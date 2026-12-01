import type { ParseKeys } from 'i18next';
import { forwardRef } from 'react';
import { useController, type Control, type FieldValues, type Path } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { TextInputInstance } from 'react-native';
import { AppInput, type AppInputProps } from '@/components/ui';

/** Zod messages are translation keys (e.g. "validation.email"); they are translated at render time. */
export function useTranslatedError() {
  const { t } = useTranslation();
  return (message: string | undefined) => (message ? t(message as ParseKeys) : undefined);
}

type Props<T extends FieldValues> = Omit<AppInputProps, 'value' | 'onChangeText' | 'error'> & { control: Control<T>; name: Path<T> };

function FormInputInner<T extends FieldValues>({ control, name, ...props }: Props<T>, ref: React.ForwardedRef<TextInputInstance>) {
  const { field, fieldState } = useController({ control, name });
  const translate = useTranslatedError();
  return (
    <AppInput
      ref={ref}
      value={field.value == null ? '' : String(field.value)}
      onChangeText={field.onChange}
      onBlur={field.onBlur}
      error={translate(fieldState.error?.message)}
      {...props}
    />
  );
}

export const FormInput = forwardRef(FormInputInner) as <T extends FieldValues>(props: Props<T> & { ref?: React.Ref<TextInputInstance> }) => React.ReactElement;
