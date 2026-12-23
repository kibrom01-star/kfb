import React, { createContext, useContext } from "react";

interface AuthContextValue {
  isAuthenticated: boolean;
  adminEmail: string;
  isAuthenticating: boolean;
  login: (email: string, pass: string) => boolean;
  logout: () => void;
  updateAdminCredentials: (newEmail: string, newPass: string) => void;
}

const AuthContext = createContext<AuthContextValue>({
  isAuthenticated: true,
  adminEmail: "admin@kfb.com",
  isAuthenticating: false,
  login: () => true,
  logout: () => {},
  updateAdminCredentials: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: true,
        adminEmail: "admin@kfb.com",
        isAuthenticating: false,
        login: () => true,
        logout: () => {},
        updateAdminCredentials: () => {},
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
