import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { AlertPage, Alerts } from "./pages/Alerts.tsx";
import { Help } from "./pages/Help.tsx";
import { NewAlert } from "./pages/NewAlert.tsx";
import { Overview } from "./pages/Overview.tsx";
import { People } from "./pages/People.tsx";
import { Rivers } from "./pages/Rivers.tsx";
import { Settings } from "./pages/Settings.tsx";
import { Shell } from "./Shell.tsx";
import "./style.css";
import { WordsProvider } from "./words.tsx";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 2, refetchInterval: 60_000 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <WordsProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<Overview />} />
              <Route path="alerts" element={<Alerts />} />
              <Route path="alerts/new" element={<NewAlert />} />
              <Route path="alerts/:id" element={<AlertPage />} />
              <Route path="rivers" element={<Rivers />} />
              <Route path="help" element={<Help />} />
              <Route path="people" element={<People />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<Overview />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </WordsProvider>
    </QueryClientProvider>
  </StrictMode>,
);
