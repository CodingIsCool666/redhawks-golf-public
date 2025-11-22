import { Route, Routes } from "react-router-dom";
import type { IdentityRepository } from "../application/identity/repository";
import { IdentityRoutes } from "../features/identity/IdentityRoutes";
import type { AuthService } from "../infrastructure/firebase/authService";
import { PreviewApp } from "./PreviewApp";

export function App({
  auth,
  repository,
}: {
  auth: AuthService;
  repository: IdentityRepository;
}) {
  return (
    <Routes>
      <Route path="/preview/*" element={<PreviewApp />} />
      <Route
        path="*"
        element={<IdentityRoutes auth={auth} repository={repository} />}
      />
    </Routes>
  );
}
