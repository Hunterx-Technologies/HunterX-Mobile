import { router } from 'expo-router';

import { DevListPage, DevRow } from '@/components/dev/DevPage';

export default function DeveloperOptionsScreen() {
  return (
    <DevListPage title="Developer Options" subtitle="Internal tools. Only visible in development and test builds.">
      <DevRow
        icon="color-wand-outline"
        title="Animation Lab"
        subtitle="Experimental animations and visual effects"
        onPress={() => router.push('/dev/animation-lab')}
        isLast
      />
    </DevListPage>
  );
}
