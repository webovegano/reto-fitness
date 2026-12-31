export type Route =
  | { name: 'home' }
  | { name: 'challenge'; code: string }
  | { name: 'create' }
  | { name: 'join'; code?: string }
  | { name: 'profile' }
  | { name: 'activities' }
  | { name: 'shortcut' }
  | { name: 'connection' }
  | { name: 'garmin' }
  | { name: 'guide' }
  | { name: 'calendar' }
  | { name: 'plan' }
  | { name: 'calendarLink' }
  | { name: 'me' }
  | { name: 'activity'; id: number };

export interface Nav {
  push: (r: Route) => void;
  replace: (r: Route) => void;
  back: () => void;
  canGoBack: boolean;
}
