import type { ReactNode } from "react";
import { Route, Routes } from "react-router-dom";

export const previewRoutePath = "/preview/*";

export function App({
  account,
  preview,
}: {
  account: ReactNode;
  preview: ReactNode;
}) {
  return (
    <Routes>
      {preview && <Route path={previewRoutePath} element={preview} />}
      <Route path="*" element={account} />
    </Routes>
  );
}
