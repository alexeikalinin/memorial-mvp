import {PushObserver} from "../push/controls";
import { LaunchLogo } from "../components/LaunchLogo";
import { colors } from "../theme";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider } from "../auth/session";

export default function Layout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.bg },
          }}
        />
        <PushObserver />
        <LaunchLogo />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
