import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Avatar, Button, Card, Text } from '@/components/ui';
import { appConfig } from '@/data/app-config';
import { petQuote, petSummary, vaccinesOk, type Pet } from '@/data/pets';
import type { Professional, Service } from '@/data/types';
import { formatDuration, formatPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, spacing } from '@/theme';

/** Quem vai ser atendido: um ou mais pets, com o preço de cada um pela tabela do profissional. */
export function PetPicker({ pro, service, pets, selected, onToggle, day }: {
  pro: Professional; service: Service; pets: Pet[] | null; selected: string[]; onToggle: (id: string) => void; day: string;
}) {
  return (
    <Card style={{ gap: spacing.md }}>
      {pets === null ? (
        <ActivityIndicator color={colors.brand} />
      ) : (
        pets.map((p) => {
          const quote = petQuote(pro, service, p);
          const active = selected.includes(p.id);
          const lateVaccine = !!quote && !!pro.petVaccinesRequired && !vaccinesOk(p.vaccines, day);
          return (
            <View key={p.id} style={{ gap: spacing.sm }}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active, disabled: !quote }}
                disabled={!quote}
                onPress={() => { haptic.selection(); onToggle(p.id); }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, opacity: quote ? 1 : 0.55 }}>
                <Avatar name={p.name} uri={p.photoUrl} size={44} />
                <View style={{ flex: 1 }}>
                  <Text variant="subhead" weight="600">{p.name}</Text>
                  <Text variant="footnote" color={colors.textSecondary}>
                    {quote ? `${petSummary(p)} · ${formatDuration(quote.min)}` : 'Este profissional não atende este porte ou espécie neste serviço.'}
                  </Text>
                </View>
                {quote && <Text variant="subhead" weight="600">{formatPrice(quote.price)}</Text>}
                <Icon name={active ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={active ? colors.brand : colors.textTertiary} />
              </Pressable>
              {active && lateVaccine && (
                <Pressable onPress={() => router.push({ pathname: '/pets/[id]', params: { id: p.id } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name="alert-circle-outline" size={18} color={colors.danger} />
                  <Text variant="footnote" color={colors.danger} style={{ flex: 1 }}>
                    Este profissional pede raiva e múltipla em dia. <Text variant="footnote" weight="600" color={colors.danger}>Atualizar vacinas de {p.name}</Text>
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })
      )}
      {pets?.length === 0 && <Text variant="footnote" color={colors.textSecondary}>Cadastre seu pet para ver o preço certo pelo porte e pela pelagem.</Text>}
      <Button title="Cadastrar pet" icon="add" size="sm" variant="outline" onPress={() => router.push({ pathname: '/pets/edit', params: { voltar: '1' } })} />
    </Card>
  );
}

/** Termo de responsabilidade: aparece até a pessoa aceitar a versão atual. */
export function PetTerm({ agreed, onChange }: { agreed: boolean; onChange: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ gap: spacing.md }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        onPress={() => { haptic.selection(); onChange(!agreed); }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Icon name={agreed ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={agreed ? colors.brand : colors.textTertiary} />
        <Text variant="subhead" style={{ flex: 1 }}>Li e aceito o termo de responsabilidade do Pet Show</Text>
      </Pressable>
      <Pressable onPress={() => setOpen((v) => !v)} hitSlop={8} accessibilityRole="button">
        <Text variant="footnote" weight="600" color={colors.brand}>{open ? 'Fechar o termo' : 'Ler o termo'}</Text>
      </Pressable>
      {open && <Text variant="footnote" color={colors.textSecondary}>{appConfig.petTerm}</Text>}
    </Card>
  );
}
