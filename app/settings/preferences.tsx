import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AppErrorState, AppListGroup, AppListItem, AppRadio, AppScreen, AppSelect, InlineError, SkeletonList, showToast } from '@/components/ui';
import { useProfile } from '@/features/data/hooks';
import { resolveLanguage } from '@/locales/i18n';
import { users } from '@/services/api';
import { weekDays, type Profile, type ProfileUpdate, type WeekDay } from '@/services/api/contracts';
import { useSession } from '@/services/api/session';
import { kvSetJson, userKey } from '@/services/database/db';
import { usePreferences, type LanguagePreference, type TimeFormat } from '@/stores/preferences';
import { formatDate } from '@/utils/format';

export default function PreferencesSettings() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const owner = useSession(state => state.ownerId);
  const profile = useProfile();
  const preferences = usePreferences();
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  // Language, time zone and week start are account settings on the backend (PUT /users/me).
  const update = useMutation({
    mutationFn: async (patch: Partial<ProfileUpdate>) => {
      const current = profile.data!;
      return users.update({
        displayName: current.displayName, avatarUrl: current.avatarUrl, timeZone: current.timeZone,
        language: current.language, weekStartDay: current.weekStartDay, ...patch,
      });
    },
    // Optimistic: the new value shows at once and rolls back if the server refuses it (or the device is offline).
    onMutate: (patch: Partial<ProfileUpdate>) => {
      const previous = client.getQueryData<Profile>(['profile', owner]);
      if (previous) client.setQueryData(['profile', owner], { ...previous, ...patch });
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) client.setQueryData(['profile', owner], context.previous);
    },
    onSuccess: async (next: Profile, patch) => {
      client.setQueryData(['profile', owner], next);
      if (owner) await kvSetJson(userKey(owner, 'profile'), next);
      // The language radio already shows its own change; account fields confirm the save.
      if (!('language' in patch)) showToast(t('common.saved'), { tone: 'success' });
    },
  });

  const setLanguage = (language: LanguagePreference) => {
    preferences.update({ language });
    if (profile.data) update.mutate({ language: resolveLanguage(language) });
  };

  return (
    <AppScreen back="back" title={t('settings.preferences.title')}>
      <AppListGroup header={t('settings.preferences.language')}>
        {(['system', 'en', 'tr'] as LanguagePreference[]).map(value => (
          <AppRadio key={value} label={t(`settings.preferences.languages.${value}`)} selected={preferences.language === value} onPress={() => setLanguage(value)} />
        ))}
      </AppListGroup>
      <AppListGroup header={t('settings.preferences.timeFormat')}>
        {(['system', '24h', '12h'] as TimeFormat[]).map(value => (
          <AppRadio key={value} label={t(`settings.preferences.timeFormats.${value}`)} selected={preferences.timeFormat === value} onPress={() => preferences.update({ timeFormat: value })} />
        ))}
      </AppListGroup>
      {profile.isPending ? <SkeletonList rows={2} /> : profile.isError ? <AppErrorState error={profile.error} onRetry={() => void profile.refetch()} /> : profile.data ? (
        <>
          <AppSelect label={t('settings.preferences.weekStart')} value={profile.data.weekStartDay}
            onChange={day => { if (day) update.mutate({ weekStartDay: day as WeekDay }); }}
            options={weekDays.map((day, index) => ({ value: day, label: formatDate(new Date(2024, 0, 7 + index), 'weekday') }))} />
          <AppListGroup header={t('settings.preferences.timeZone')} footer={t('settings.preferences.timeZoneHint')}>
            <AppListItem title={t('settings.preferences.accountZone')} value={profile.data.timeZone} />
            <AppListItem title={t('settings.preferences.deviceZone')} value={deviceZone} />
            {profile.data.timeZone !== deviceZone ? (
              <AppListItem title={t('settings.preferences.useDeviceZone')} onPress={() => update.mutate({ timeZone: deviceZone })} />
            ) : null}
          </AppListGroup>
        </>
      ) : null}
      <InlineError error={update.error} />
    </AppScreen>
  );
}
