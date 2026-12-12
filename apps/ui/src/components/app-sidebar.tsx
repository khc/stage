import { Link, useRouterState } from "@tanstack/react-router";
import { BookOpen, Bot, KeyRound, Layers3, LayoutDashboard, Server, Shapes } from "lucide-react";
import type * as React from "react";

import { FontPicker } from "@/components/font-picker";
import { ThemePicker } from "@/components/theme-picker";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { useIsAssistant } from "@/lib/nav";
import { useHealth, useJobs, useProviders, useTasks } from "@/lib/queries";
import { cn } from "@/lib/utils";

// Larger hit area on touch screens.
const navItem = "translate-x-0 max-md:min-h-11";

const workspace = [
  { to: "/overview", label: "Overview", icon: LayoutDashboard },
  { to: "/tasks", label: "Tasks", icon: Layers3 },
  { to: "/jobs", label: "Jobs", icon: Server },
] as const;

const settings = [
  { to: "/settings/providers", label: "Providers", icon: KeyRound },
  { to: "/settings/assistant", label: "Assistant", icon: Bot },
] as const;

export function useHealthLabel() {
  const health = useHealth();
  return {
    health,
    label: health.isError
      ? "Service unavailable"
      : health.isPending
        ? "Connecting…"
        : "Service connected",
  };
}

export function StatusDot({ className }: { className?: string }) {
  const { health } = useHealthLabel();
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 rounded-full",
        health.isError ? "bg-destructive" : health.isPending ? "bg-warning" : "bg-success",
        className,
      )}
    />
  );
}

export function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isAssistant = useIsAssistant();
  const tasks = useTasks();
  const jobs = useJobs();
  const providers = useProviders();
  const { label } = useHealthLabel();
  return (
    <Sidebar variant="floating" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              className="h-auto py-1.5"
              render={<Link to="/" activeOptions={{ exact: true }} aria-label="Stage home" />}
            >
              <span className="font-display text-5xl leading-tight text-sidebar-foreground">
                Stage
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="pb-0">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuSub className="mx-0 translate-x-0 border-l-0 px-1.5">
                <SidebarMenuSubItem>
                  <SidebarMenuSubButton
                    className={navItem}
                    isActive={isAssistant}
                    render={<Link to="/" activeOptions={{ exact: true }} />}
                  >
                    <img src="/stage.svg" alt="" className="size-4 shrink-0" />
                    <span>Assistant</span>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              </SidebarMenuSub>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarMenu className="gap-2">
            <SidebarMenuItem>
              <span className="block px-2 py-1.5 text-sm font-medium">Workspace</span>
              <SidebarMenuSub className="mx-0 translate-x-0 border-l-0 px-1.5">
                {workspace.map((item) => (
                  <SidebarMenuSubItem key={item.to}>
                    <SidebarMenuSubButton
                      className={navItem}
                      isActive={pathname === item.to || pathname.startsWith(`${item.to}/`)}
                      render={<Link to={item.to} />}
                    >
                      <item.icon />
                      <span>{item.label}</span>
                      {item.to === "/tasks" && tasks.data && (
                        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                          {tasks.data.tasks.length}
                        </span>
                      )}
                      {item.to === "/jobs" && jobs.data && (
                        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                          {jobs.data.jobs.length}
                        </span>
                      )}
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ))}
              </SidebarMenuSub>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <span className="block px-2 py-1.5 text-sm font-medium">Settings</span>
              <SidebarMenuSub className="mx-0 translate-x-0 border-l-0 px-1.5">
                {settings.map((item) => (
                  <SidebarMenuSubItem key={item.to}>
                    <SidebarMenuSubButton
                      className={navItem}
                      isActive={pathname === item.to || pathname.startsWith(`${item.to}/`)}
                      render={<Link to={item.to} />}
                    >
                      <item.icon />
                      <span>{item.label}</span>
                      {item.to === "/settings/providers" && providers.data && (
                        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                          {providers.data.providers.length}
                        </span>
                      )}
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ))}
              </SidebarMenuSub>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <span className="block px-2 py-1.5 text-sm font-medium">Reference</span>
              <SidebarMenuSub className="mx-0 translate-x-0 border-l-0 px-1.5">
                <SidebarMenuSubItem>
                  <SidebarMenuSubButton
                    className={navItem}
                    isActive={pathname === "/reference/components"}
                    render={<Link to="/reference/components" />}
                  >
                    <Shapes />
                    <span>Components</span>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
                <SidebarMenuSubItem>
                  <SidebarMenuSubButton
                    className={navItem}
                    render={<a href="/docs" target="_blank" rel="noreferrer" />}
                  >
                    <BookOpen />
                    <span>API reference</span>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              </SidebarMenuSub>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="flex flex-col gap-2">
          <FontPicker />
          <ThemePicker />
          <ThemeToggle />
        </div>
        <div className="flex items-center gap-2 px-2 pt-1 text-xs text-muted-foreground">
          <StatusDot />
          {label}
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
