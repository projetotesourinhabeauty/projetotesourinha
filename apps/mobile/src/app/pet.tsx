import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { ProfessionalRow } from '@/components/cards';
import { Icon } from '@/components/icon';
import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Avatar, Chip, EmptyState, PressableScale, SectionHeader, Text } from '@/components/ui';
import { appConfig } from '@/data/app-config';
import { isPet, professionals, services } from '@/data/catalog';
import { bookableServices, servicePlaces } from '@/data/home-service';
import { heroPhotos, servicePhoto } from '@/data/imagery';
import { listPets, petFrom, type Pet } from '@/data/pets';
import { formatDuration, formatPrice } from '@/lib/format';
import { colors, radius, shadow, spacing } from '@/theme';

/** Área Pet Show: meus pets, serviços e quem atende. */
export default function PetShow() {
  const [pets, setPets] = useState<Pet[]>([]);
  const [svc, setSvc] = useState<string | null>(null);
  const [pickup, setPickup] = useState(false);
  const open = appConfig.petArea === 'ligada';

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    if (open) void listPets().then((l) => !cancelled && setPets(l), () => {});
    return () => { cancelled = true; };
  }, [open]));

  const pros = useMemo(
    () =>
      professionals.filter((p) =>
        bookableServices(p).some((s) => isPet(s) && (!svc || s.id === svc) && (!pickup || servicePlaces(p, s.id).includes('leva_traz'))),
      ),
    [svc, pickup],
  );
  const petServices = services.filter(isPet);
  const service = petServices.find((s) => s.id === svc);

  return (
    <Screen>
      <ScreenHeader title="Pet Show" subtitle="Banho, tosa e carinho para o seu pet" />
      <Sheet contentStyle={{ gap: spacing.xxl }}>
        <Image source={{ uri: heroPhotos.pet(900, 480) }} style={{ height: 170, borderRadius: radius.xl, backgroundColor: colors.surfaceMuted }} contentFit="cover" contentPosition="top" transition={250} accessibilityLabel="Dois cães passeando" />
        {!open ? (
          <EmptyState icon="paw-outline" title={appConfig.petArea === 'em_breve' ? 'Em breve' : 'Pet Show indisponível'} text="Estamos preparando os melhores groomers para cuidar do seu pet. Avisamos quando abrir." />
        ) : (
          <>
            <View>
              <SectionHeader title="Meus pets" action={pets.length ? 'Ver fichas' : undefined} onAction={() => router.push('/pets')} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.xl }} contentContainerStyle={{ paddingHorizontal: spacing.xl, gap: spacing.lg }}>
                {pets.map((p) => (
                  <PressableScale key={p.id} onPress={() => router.push({ pathname: '/pets/[id]', params: { id: p.id } })} style={{ width: 76, alignItems: 'center', gap: 6 }}>
                    <Avatar name={p.name} uri={p.photoUrl} size={64} />
                    <Text variant="caption" weight="600" numberOfLines={1}>{p.name}</Text>
                  </PressableScale>
                ))}
                <PressableScale onPress={() => router.push('/pets/edit')} accessibilityLabel="Cadastrar pet" style={{ width: 76, alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="add" size={24} color={colors.brand} />
                  </View>
                  <Text variant="caption" weight="600" color={colors.brand}>Cadastrar</Text>
                </PressableScale>
              </ScrollView>
            </View>

            <View>
              <SectionHeader title="Serviços" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.xl }} contentContainerStyle={{ paddingHorizontal: spacing.xl, gap: spacing.md, paddingBottom: spacing.md }}>
                {petServices.map((s) => {
                  const active = s.id === svc;
                  return (
                    <PressableScale
                      key={s.id}
                      hapticStyle="selection"
                      onPress={() => setSvc(active ? null : s.id)}
                      style={{ width: 168, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 2, borderColor: active ? colors.brand : colors.surface, ...shadow.card }}>
                      <Image source={{ uri: servicePhoto(s, 360, 200) }} style={{ height: 88, backgroundColor: colors.surfaceMuted }} contentFit="cover" transition={200} />
                      <View style={{ padding: spacing.md, gap: 2 }}>
                        <Text variant="subhead" weight="600" numberOfLines={1}>{s.name}</Text>
                        <Text variant="caption" color={colors.textSecondary}>{formatDuration(s.durationMin)} · desde {formatPrice(s.priceFrom)}</Text>
                      </View>
                    </PressableScale>
                  );
                })}
              </ScrollView>
              {service && <Text variant="footnote" color={colors.textSecondary}>{service.description}</Text>}
            </View>

            <View style={{ gap: spacing.md }}>
              <SectionHeader title={service ? `Quem faz ${service.name.toLowerCase()}` : 'Quem cuida'} style={{ marginBottom: 0 }} />
              <View style={{ flexDirection: 'row' }}>
                <Chip label="Leva e traz" icon="car-outline" active={pickup} onPress={() => setPickup((v) => !v)} />
              </View>
              {pros.map((p) => {
                const own = bookableServices(p).filter(isPet);
                const from = Math.min(...own.filter((s) => !svc || s.id === svc).map((s) => petFrom(p, s)));
                return <ProfessionalRow key={p.id} pro={p} serviceId={svc ?? own[0]?.id} note={`${p.role} · desde ${formatPrice(from)}`} />;
              })}
              {pros.length === 0 && <EmptyState icon="paw-outline" title="Ninguém por aqui ainda" text="Tente outro serviço ou tire o filtro de leva e traz." />}
            </View>
          </>
        )}
      </Sheet>
    </Screen>
  );
}
