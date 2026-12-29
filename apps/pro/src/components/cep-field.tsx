import { useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Field, Text } from '@/components/ui';
import { cepDigits, formatCep, lookupCep, type CepInfo } from '@/data/cep';
import { colors } from '@/theme';

/** Campo de CEP que busca o endereço sozinho ao completar os 8 números. */
export function CepField({ label = 'CEP', initial = '', onFound }: { label?: string; initial?: string; onFound: (info: CepInfo | null) => void }) {
  const [value, setValue] = useState(formatCep(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(cepDigits(initial));

  const change = async (text: string) => {
    const digits = cepDigits(text);
    setValue(formatCep(text));
    if (digits === latest.current) return;
    latest.current = digits;
    setError('');
    onFound(null);
    setBusy(digits.length === 8);
    if (digits.length < 8) return;
    try {
      const info = await lookupCep(digits);
      if (latest.current === digits) onFound(info);
    } catch (e) {
      if (latest.current === digits) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (latest.current === digits) setBusy(false);
    }
  };

  return (
    <View style={{ gap: 6 }}>
      <Field
        label={label}
        icon="location-outline"
        placeholder="00000-000"
        value={value}
        onChangeText={(t) => void change(t)}
        keyboardType="number-pad"
        autoComplete="postal-code"
        maxLength={9}
        right={busy ? <ActivityIndicator color={colors.brand} /> : undefined}
      />
      {!!error && <Text variant="footnote" color={colors.danger} style={{ marginLeft: 4 }}>{error}</Text>}
    </View>
  );
}
