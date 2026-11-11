import { router } from 'expo-router';

import { DevListPage, DevRow } from '@/components/dev/DevPage';

export default function AnimationLabScreen() {
  return (
    <DevListPage title="Animation Lab" subtitle="Isolated test scenes. Nothing here touches production data.">
      <DevRow
        icon="egg-outline"
        title="Dragon Egg Awakening"
        subtitle="Stage 1 · Void Egg · 12s cinematic, interactive egg"
        onPress={() => router.push('/dev/animation-lab/dragon-egg')}
      />
      <DevRow
        icon="flame-outline"
        title="Shadow Hatchling"
        subtitle="Stage 2 · Hollow · hatching sequence + breathing idle"
        onPress={() => router.push({ pathname: '/dev/animation-lab/dragon-egg', params: { stage: '2' } })}
        isLast
      />
    </DevListPage>
  );
}
