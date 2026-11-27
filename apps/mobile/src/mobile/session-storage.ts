import * as SecureStore from "expo-secure-store";

const sessionKey = "sholgo-rider-session-v1";

export type StoredRiderSession = {
  userId: string;
  accessToken?: string;
  refreshToken?: string;
};

export async function readRiderSession(): Promise<StoredRiderSession | null> {
  if (!(await SecureStore.isAvailableAsync())) return null;
  const serialized = await SecureStore.getItemAsync(sessionKey);
  if (!serialized) return null;

  let value: Partial<StoredRiderSession>;
  try {
    value = JSON.parse(serialized) as Partial<StoredRiderSession>;
  } catch {
    await SecureStore.deleteItemAsync(sessionKey);
    return null;
  }
  if (typeof value.userId !== "string" || (!value.accessToken && !value.refreshToken)) {
    await SecureStore.deleteItemAsync(sessionKey);
    return null;
  }
  return {
    userId: value.userId,
    accessToken: typeof value.accessToken === "string" ? value.accessToken : undefined,
    refreshToken: typeof value.refreshToken === "string" ? value.refreshToken : undefined,
  };
}

export async function saveRiderSession(session: StoredRiderSession): Promise<void> {
  if (!(await SecureStore.isAvailableAsync())) {
    throw new Error("Secure session storage is unavailable on this device.");
  }
  await SecureStore.setItemAsync(sessionKey, JSON.stringify(session));
}

export async function deleteRiderSession(): Promise<void> {
  if (await SecureStore.isAvailableAsync()) {
    await SecureStore.deleteItemAsync(sessionKey);
  }
}
