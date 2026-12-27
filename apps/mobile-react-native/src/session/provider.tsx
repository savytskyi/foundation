import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { AppState } from "react-native";
import { config } from "../config";
import { SessionClient } from "./client";

const secureOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
const sessionKey = "foundation.session";
const installedKey = "foundation.sessionInstalled";

export const sessionClient = new SessionClient(config.origin, {
  async read() {
    try {
      if (!(await AsyncStorage.getItem(installedKey))) {
        await SecureStore.deleteItemAsync(sessionKey, secureOptions);
        await AsyncStorage.setItem(installedKey, "1");
      }
      return await SecureStore.getItemAsync(sessionKey, secureOptions);
    } catch (error) {
      if (__DEV__ && error && typeof error === "object" && "code" in error) {
        console.warn("Secure session storage could not be read.", error.code);
      }
      throw error;
    }
  },
  write(value) {
    return value === null
      ? SecureStore.deleteItemAsync(sessionKey, secureOptions)
      : SecureStore.setItemAsync(sessionKey, value, secureOptions);
  },
});

const SessionContext = createContext(sessionClient);

export function SessionProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    void sessionClient.restore();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void sessionClient.resume();
    });
    return () => listener.remove();
  }, []);
  return (
    <SessionContext.Provider value={sessionClient}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const instance = useContext(SessionContext);
  const state = useSyncExternalStore(
    instance.listen,
    instance.snapshot,
    instance.snapshot,
  );
  return { client: instance, ...state };
}
