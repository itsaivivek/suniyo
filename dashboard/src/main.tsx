import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { AdminOverviewPage, AdminSettingsPage, AdminWardsPage } from "./pages/Admin.tsx";
import { AlertPage, Alerts } from "./pages/Alerts.tsx";
import { CampaignDetail, Campaigns } from "./pages/Campaigns.tsx";
import { Help } from "./pages/Help.tsx";
import { NewAlert } from "./pages/NewAlert.tsx";
import { Overview } from "./pages/Overview.tsx";
import { People } from "./pages/People.tsx";
import { Readiness } from "./pages/Readiness.tsx";
import { Requests, Services } from "./pages/Services.tsx";
import { Rivers } from "./pages/Rivers.tsx";
import { Settings } from "./pages/Settings.tsx";
import { Supplies } from "./pages/Supplies.tsx";
import { VerifyIdPage } from "./pages/VerifyId.tsx";
import { WardRegister } from "./pages/WardRegister.tsx";
import { River } from "./Scene.tsx";
import { Shell } from "./Shell.tsx";
import "./style.css";
import "./theme.ts";
import { useMe } from "./ui.tsx";
import { WordsProvider } from "./words.tsx";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 2, refetchInterval: 60_000 } } });

function HomeRoute() {
  const me = useMe();
  return me.data?.me.role === "super_admin" ? <AdminOverviewPage /> : <Overview />;
}
function SettingsRoute() {
  const me = useMe();
  return me.data?.me.role === "super_admin" ? <AdminSettingsPage /> : <Settings />;
}
function WardOnly({ children }: { children: React.ReactNode }) {
  const me = useMe();
  return me.data?.me.role === "super_admin" ? <AdminOverviewPage /> : children;
}
function AdminOnly({ children }: { children: React.ReactNode }) {
  const me = useMe();
  return me.data?.me.role === "super_admin" ? children : <Overview />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <WordsProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/register-ward" element={<><River stations={[]} /><WardRegister /></>} />
            <Route path="/verify-id" element={<><River stations={[]} /><VerifyIdPage /></>} />
            <Route element={<Shell />}>
              <Route index element={<HomeRoute />} />
              <Route path="wards" element={<AdminOnly><AdminWardsPage /></AdminOnly>} />
              <Route path="readiness" element={<AdminOnly><Readiness /></AdminOnly>} />
              <Route path="requests" element={<AdminOnly><Requests /></AdminOnly>} />
              <Route path="supplies" element={<AdminOnly><Supplies /></AdminOnly>} />
              <Route path="services" element={<WardOnly><Services /></WardOnly>} />
              <Route path="alerts" element={<WardOnly><Alerts /></WardOnly>} />
              <Route path="alerts/new" element={<WardOnly><NewAlert /></WardOnly>} />
              <Route path="alerts/:id" element={<WardOnly><AlertPage /></WardOnly>} />
              <Route path="rivers" element={<WardOnly><Rivers /></WardOnly>} />
              <Route path="help" element={<WardOnly><Help /></WardOnly>} />
              <Route path="people" element={<WardOnly><People /></WardOnly>} />
              <Route path="campaigns" element={<WardOnly><Campaigns /></WardOnly>} />
              <Route path="campaigns/:id" element={<WardOnly><CampaignDetail /></WardOnly>} />
              <Route path="settings" element={<SettingsRoute />} />
              <Route path="*" element={<HomeRoute />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </WordsProvider>
    </QueryClientProvider>
  </StrictMode>,
);
