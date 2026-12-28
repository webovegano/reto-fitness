export type Route =
  | { name: 'home' }
  | { name: 'challenge'; code: string }
  | { name: 'create' }
  | { name: 'join' }
  | { name: 'profile' }
  | { name: 'activities' }
  | { name: 'shortcut' }
  | { name: 'connection' };

export interface Nav {
  push: (r: Route) => void;
  replace: (r: Route) => void;
  back: () => void;
}
