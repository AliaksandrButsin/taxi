"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { AuthRequired, fetchWorkspaces, type Workspace } from "@/lib/workspaces";

type WorkspaceStatus = "loading" | "ready" | "error" | "anonymous";

type WorkspaceContextValue = {
  userId: string | null;
  accessToken: string | null;
  workspaces: readonly Workspace[];
  workspaceId: string | null;
  workspace: Workspace | null;
  status: WorkspaceStatus;
  error: string | null;
  setWorkspaceId: (workspaceId: string) => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<readonly Workspace[]>([]);
  const [workspaceId, setWorkspaceIdState] = useState<string | null>(null);
  const [status, setStatus] = useState<WorkspaceStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    async function load(token: string | null) {
      if (!token) {
        if (ignore) {
          return;
        }
        setAccessToken(null);
        setUserId(null);
        setWorkspaces([]);
        setWorkspaceIdState(null);
        setError(null);
        setStatus("anonymous");
        return;
      }
      try {
        const session = await fetchWorkspaces(token);
        if (ignore) {
          return;
        }
        setAccessToken(token);
        setUserId(session.userId);
        setWorkspaces(session.workspaces);
        setWorkspaceIdState((current) =>
          current && session.workspaces.some((item) => item.id === current)
            ? current
            : (session.workspaces[0]?.id ?? null),
        );
        setError(null);
        setStatus("ready");
      } catch (reason: unknown) {
        if (ignore) {
          return;
        }
        setAccessToken(null);
        setUserId(null);
        setWorkspaces([]);
        setWorkspaceIdState(null);
        if (reason instanceof AuthRequired) {
          setError(null);
          setStatus("anonymous");
          return;
        }
        setError(reason instanceof Error ? reason.message : "Не удалось загрузить профили");
        setStatus("error");
      }
    }
    if (!supabaseConfigured) {
      void load(null);
      return () => {
        ignore = true;
      };
    }
    void supabase.auth.getSession().then(({ data }) => load(data.session?.access_token ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      void load(session?.access_token ?? null);
    });
    return () => {
      ignore = true;
      data.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<WorkspaceContextValue>(() => {
    const workspace = workspaces.find((item) => item.id === workspaceId) ?? null;
    return {
      userId,
      accessToken,
      workspaces,
      workspaceId: workspace?.id ?? null,
      workspace,
      status,
      error,
      setWorkspaceId: (nextId) => {
        if (workspaces.some((item) => item.id === nextId)) {
          setWorkspaceIdState(nextId);
        }
      },
    };
  }, [accessToken, error, status, userId, workspaceId, workspaces]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  }
  return value;
}
