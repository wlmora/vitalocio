import { nextTick, reactive, ref } from 'vue';
import { errorHasFields } from '../api-contract';

/**
 * Formulario controlado con validación por campo (spec 02 §11.6, §11.7):
 *
 * - valida en `blur` y en `submit`;
 * - limpia el error del campo en `input` (en cuanto el valor es válido);
 * - mapea los errores de servidor (`ApiFormError.fields`) por campo;
 * - resumen de errores con `role="alert"` y foco al primer campo inválido.
 *
 * Los valores son strings (inputs); los tipos no primitivos se envían al
 * servidor ya convertidos dentro del handler de `submit`.
 *
 * ```ts
 * const { values, errors, submitting, submitError, onBlur, onInput, submit } =
 *   useForm({ email: '' }, { rules: { email: (v) => (v.includes('@') ? null : 'Correo inválido') } });
 * ```
 */

export type FieldRule<V> = (value: V) => string | null;

export interface UseFormOptions<T extends Record<string, string>> {
  rules?: Partial<{ [K in keyof T]: FieldRule<T[K]> }>;
}

function serverMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return 'No pudimos guardar los cambios. Inténtalo de nuevo.';
}

export function useForm<T extends Record<string, string>>(
  initial: T,
  options: UseFormOptions<T> = {},
) {
  const rules: Partial<{ [K in keyof T]: FieldRule<T[K]> }> = options.rules ?? {};
  const values = reactive({ ...initial }) as T;
  // Proxy reactivo con tipo plano: `Reactive<>` pierde el índice genérico.
  const errors = reactive({}) as Partial<Record<keyof T, string>>;
  const submitting = ref(false);
  const submitError = ref<string | null>(null);
  const showSummary = ref(false);

  function validateField(name: keyof T): void {
    const rule = rules[name];
    const message = rule ? rule(values[name]) : null;
    if (message) errors[name] = message;
    else delete errors[name];
  }

  function validateAll(): keyof T | null {
    for (const name of Object.keys(rules) as (keyof T)[]) validateField(name);
    for (const name of Object.keys(errors) as (keyof T)[]) {
      if (errors[name]) return name;
    }
    return null;
  }

  /** Limpia el error del campo mientras el usuario escribe. */
  function onInput(name: keyof T): void {
    if (errors[name]) delete errors[name];
  }

  function onBlur(name: keyof T): void {
    validateField(name);
  }

  /** Foco al primer input inválido (spec 02 §11.7). */
  function focusFirstError(root: ParentNode = document): void {
    const invalid = root.querySelector<HTMLElement>(
      'input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"]',
    );
    invalid?.focus();
  }

  function setServerErrors(fields: Record<string, string[]>): void {
    submitError.value = null;
    const leftover: string[] = [];
    for (const [key, messages] of Object.entries(fields)) {
      const message = messages[0];
      if (!message) continue;
      if (key in initial) {
        errors[key as keyof T] = message;
      } else {
        leftover.push(message);
      }
    }
    if (leftover.length > 0) submitError.value = leftover.join(' ');
  }

  async function submit(handler: (values: T) => Promise<void>): Promise<boolean> {
    submitError.value = null;

    const firstInvalid = validateAll();
    if (firstInvalid !== null) {
      showSummary.value = true;
      await nextTick();
      focusFirstError();
      return false;
    }
    showSummary.value = false;

    submitting.value = true;
    try {
      await handler({ ...values });
      return true;
    } catch (error) {
      if (errorHasFields(error)) {
        setServerErrors(error.fields);
      } else {
        submitError.value = serverMessage(error);
      }
      showSummary.value = true;
      await nextTick();
      focusFirstError();
      return false;
    } finally {
      submitting.value = false;
    }
  }

  return {
    values,
    errors,
    submitting,
    submitError,
    showSummary,
    validateField,
    onInput,
    onBlur,
    submit,
    setServerErrors,
    focusFirstError,
  };
}
