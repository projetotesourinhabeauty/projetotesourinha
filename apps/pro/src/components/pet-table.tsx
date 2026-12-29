import { View } from 'react-native';

import { Toggle } from '@/components/pro';
import { Card, Chip, Field, Text } from '@/components/ui';
import { COATS, SIZES, SPECIES } from '@/data/pets';
import type { PetSize, PetSpecies, PetTable } from '@/data/types';
import { colors, spacing } from '@/theme';

/** Preço e tempo como texto, enquanto a pessoa digita. */
export interface PetDraft {
  species: PetSpecies[];
  sizes: Record<PetSize, { on: boolean; price: string; min: string }>;
  coats: Record<'media' | 'longa', { price: string; min: string }>;
}

const num = (t: string) => Number(t.replace(',', '.')) || 0;
const txt = (n?: number) => (n ? String(n).replace('.', ',') : '');

/** Sem tabela ainda: sugere o preço atual em todos os portes, crescendo com o tamanho. */
export function toDraft(t: PetTable | undefined, price: number, min: number): PetDraft {
  const grow = { P: 1, M: 1.25, G: 1.6, GG: 2 };
  return {
    species: t?.species ?? ['cao'],
    sizes: Object.fromEntries(
      SIZES.map(({ id }) => {
        const s = t?.sizes[id];
        return [id, { on: t ? !!s : true, price: txt(s?.price ?? Math.round(price * grow[id])), min: txt(s?.min ?? Math.round((min * grow[id]) / 5) * 5) }];
      }),
    ) as PetDraft['sizes'],
    coats: { media: { price: txt(t?.coats?.media?.price), min: txt(t?.coats?.media?.min) }, longa: { price: txt(t?.coats?.longa?.price), min: txt(t?.coats?.longa?.min) } },
  };
}

/** Devolve a tabela pronta para salvar, ou null se falta algo. */
export function fromDraft(d: PetDraft): PetTable | null {
  const on = SIZES.filter(({ id }) => d.sizes[id].on);
  if (!d.species.length || !on.length || on.some(({ id }) => num(d.sizes[id].price) <= 0 || num(d.sizes[id].min) < 5 || num(d.sizes[id].min) > 600)) return null;
  const rate = (r: { price: string; min: string }) => ({ price: Math.round(num(r.price) * 100) / 100, min: Math.round(num(r.min)) });
  if (Object.values(d.coats).some((c) => num(c.min) > 240)) return null;
  return {
    species: d.species,
    sizes: Object.fromEntries(on.map(({ id }) => [id, rate(d.sizes[id])])),
    coats: Object.fromEntries((['media', 'longa'] as const).filter((c) => num(d.coats[c].price) || num(d.coats[c].min)).map((c) => [c, rate(d.coats[c])])),
  };
}

export function PetTableEditor({ value, onChange }: { value: PetDraft; onChange: (d: PetDraft) => void }) {
  const money = (t: string) => t.replace(/[^\d,.]/g, '').slice(0, 7);
  const minutes = (t: string) => t.replace(/\D/g, '').slice(0, 3);
  return (
    <View style={{ gap: spacing.xxl }}>
      <View style={{ gap: spacing.sm }}>
        <Text variant="headline">Quem você atende</Text>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {SPECIES.map((s) => {
            const active = value.species.includes(s.id);
            return <Chip key={s.id} label={s.id === 'cao' ? 'Cães' : 'Gatos'} active={active} onPress={() => onChange({ ...value, species: active ? value.species.filter((x) => x !== s.id) : [...value.species, s.id] })} />;
          })}
        </View>
      </View>

      <View style={{ gap: spacing.md }}>
        <Text variant="headline">Preço por porte</Text>
        {SIZES.map((s) => {
          const row = value.sizes[s.id];
          const set = (patch: Partial<typeof row>) => onChange({ ...value, sizes: { ...value.sizes, [s.id]: { ...row, ...patch } } });
          return (
            <Card key={s.id} style={{ gap: spacing.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text variant="subhead" weight="600">{s.label}</Text>
                  <Text variant="footnote" color={colors.textSecondary}>{row.on ? s.hint : `${s.hint} · não atende`}</Text>
                </View>
                <Toggle value={row.on} label={`Atender porte ${s.label.toLowerCase()}`} onChange={(on) => set({ on })} />
              </View>
              {row.on && <Rate price={row.price} min={row.min} onPrice={(t) => set({ price: money(t) })} onMin={(t) => set({ min: minutes(t) })} />}
            </Card>
          );
        })}
      </View>

      <View style={{ gap: spacing.md }}>
        <View>
          <Text variant="headline">Acréscimo por pelagem</Text>
          <Text variant="footnote" color={colors.textSecondary}>Soma ao preço e ao tempo do porte. Deixe em branco se não cobra a mais.</Text>
        </View>
        {(['media', 'longa'] as const).map((c) => {
          const row = value.coats[c];
          const set = (patch: Partial<typeof row>) => onChange({ ...value, coats: { ...value.coats, [c]: { ...row, ...patch } } });
          return (
            <Card key={c} style={{ gap: spacing.md }}>
              <Text variant="subhead" weight="600">Pelagem {COATS.find((x) => x.id === c)!.label.toLowerCase()}</Text>
              <Rate price={row.price} min={row.min} onPrice={(t) => set({ price: money(t) })} onMin={(t) => set({ min: minutes(t) })} />
            </Card>
          );
        })}
      </View>
    </View>
  );
}

const Rate = ({ price, min, onPrice, onMin }: { price: string; min: string; onPrice: (t: string) => void; onMin: (t: string) => void }) => (
  <View style={{ flexDirection: 'row', gap: spacing.md }}>
    <View style={{ flex: 1 }}><Field label="Preço (R$)" value={price} onChangeText={onPrice} keyboardType="decimal-pad" placeholder="0" /></View>
    <View style={{ flex: 1 }}><Field label="Minutos" value={min} onChangeText={onMin} keyboardType="number-pad" placeholder="0" /></View>
  </View>
);
