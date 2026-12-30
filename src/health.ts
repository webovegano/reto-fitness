// Versión web / iPhone: el navegador no puede leer Apple Health.
// En iPhone los datos llegan con el Atajo (ver pantalla "Atajo de iPhone").
export const healthSupported = false;

export interface SyncResult {
  found: number;
  inserted: number;
  updated: number;
}

export async function syncHealth(_token: string, _days = 30, _interactive = true): Promise<SyncResult> {
  throw new Error('La sincronización automática solo existe en la app de Android.');
}

export function openHealthSettings() {}

export interface ConnectionStatus {
  available: boolean; // Health Connect instalado y al día
  needsUpdate: boolean;
  permission: boolean; // Reto Fitness puede leer entrenos y ritmo cardíaco
  garmin: { last: string } | null; // último dato que Garmin Connect escribió en Health Connect
  origins: { pkg: string; name: string; last: string }[]; // apps que sí están escribiendo datos
  background: boolean; // permiso para leer en segundo plano
}

export async function checkConnection(_days = 14): Promise<ConnectionStatus | null> {
  return null;
}
export async function requestHealthPermission() {}
export async function openGarminConnect() {}
export async function openHealthConnectStore() {}

export async function hasBackgroundAccess() {
  return false;
}

export interface DataCheck { type: string; label: string; granted: boolean; count: number; origins: string[]; extra: boolean }
export async function dataDiagnostics(): Promise<DataCheck[]> {
  return [];
}
