// Versión web / iPhone: el navegador no puede leer Apple Health.
// En iPhone los datos llegan con el Atajo (ver pantalla "Atajo de iPhone").
export const healthSupported = false;

export interface SyncResult {
  found: number;
  inserted: number;
  updated: number;
}

export async function syncHealth(_token: string, _days = 30): Promise<SyncResult> {
  throw new Error('La sincronización automática solo existe en la app de Android.');
}

export function openHealthSettings() {}
