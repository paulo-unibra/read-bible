import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { community } from '../services/CommunityService';

export default function CommunityBell({ color }: { color: string }) {
  const { unread } = useSyncExternalStore(community.subscribe, community.snapshot, community.snapshot);
  return <TouchableOpacity style={styles.button} accessibilityRole="button"
    accessibilityLabel={unread ? `Notificações, ${unread} não lidas` : 'Notificações'}
    onPress={() => router.push('/community-notifications' as Href)}>
    <Ionicons name="notifications-outline" size={24} color={color} />
    {unread > 0 && <View style={styles.badge}><Text style={styles.count}>{unread > 99 ? '99+' : unread}</Text></View>}
  </TouchableOpacity>;
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 0, top: 1, minWidth: 18, borderRadius: 12, paddingHorizontal: 4, paddingVertical: 1, backgroundColor: '#B91C1C', alignItems: 'center' },
  count: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
