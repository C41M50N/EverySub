export type NotificationSettingsSearch = {
  remindersFor?: string;
};

export function validateNotificationSettingsSearch(search: Record<string, unknown>): NotificationSettingsSearch {
  return {
    remindersFor:
      typeof search.remindersFor === 'string' && search.remindersFor !== '' ? search.remindersFor : undefined,
  };
}

export type CollectionSettingsSearch = {
  setup?: 'reminders';
};

export function validateCollectionSettingsSearch(search: Record<string, unknown>): CollectionSettingsSearch {
  return { setup: search.setup === 'reminders' ? 'reminders' : undefined };
}
