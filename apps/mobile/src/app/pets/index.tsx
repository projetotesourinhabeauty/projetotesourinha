import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { Screen, ScreenHeader, Sheet } from '@/components/screen';
import { Avatar, Button, EmptyState, ListGroup, ListRow } from '@/components/ui';
import { listPets, petSummary, type Pet } from '@/data/pets';
import { colors, spacing } from '@/theme';

export default function Pets() {
  const [pets, setPets] = useState<Pet[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    listPets().then(setPets, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  useFocusEffect(load);

  return (
    <Screen>
      <ScreenHeader title="Meus pets" subtitle="Fichas, vacinas e boletins" />
      <Sheet contentStyle={{ gap: spacing.lg }}>
        {error ? (
          <EmptyState icon="cloud-offline-outline" title="Não foi possível carregar" text={error} action="Tentar de novo" onAction={load} />
        ) : !pets ? (
          <ActivityIndicator color={colors.brand} />
        ) : pets.length === 0 ? (
          <EmptyState icon="paw-outline" title="Nenhum pet cadastrado" text="Com a ficha pronta, você vê o preço certo e recebe lembretes de vacina e de banho." action="Cadastrar pet" onAction={() => router.push('/pets/edit')} />
        ) : (
          <>
            <ListGroup>
              {pets.map((p) => (
                <ListRow key={p.id} left={<Avatar name={p.name} uri={p.photoUrl} size={48} />} title={p.name} subtitle={petSummary(p)} onPress={() => router.push({ pathname: '/pets/[id]', params: { id: p.id } })} />
              ))}
            </ListGroup>
            <Button title="Cadastrar pet" icon="add" variant="outline" onPress={() => router.push('/pets/edit')} />
            <Button title="Agendar no Pet Show" icon="calendar-outline" onPress={() => router.push('/pet')} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}
