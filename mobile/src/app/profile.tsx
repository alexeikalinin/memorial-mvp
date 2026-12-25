import { useEffect } from "react";
import { router } from "expo-router";
import { useSession } from "../auth/session";
import { ProfileScreen } from "../screens/ProfileScreen";
export default function Profile() {
  const { user, ready, logout } = useSession();
  useEffect(() => {
    if (ready && !user) router.dismissTo("/");
  }, [ready, user]);
  if (!ready || !user) return null;
  return (
    <ProfileScreen
      user={user}
      onBack={() => router.back()}
      onCreate={() => router.push("/create")}
      onLogout={logout}
    />
  );
}
