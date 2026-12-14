import { Monitor, Moon, Sun } from "lucide-react";

import { Button } from "@/components/button";

import { useTheme } from "./theme-provider";

const options = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <div role="group" aria-label="Appearance" className="flex rounded-lg border p-0.5">
      {options.map(({ value, label, icon: Icon }) => (
        <Button
          key={value}
          variant={theme === value ? "secondary" : "ghost"}
          size="xs"
          className="flex-1 max-md:h-8"
          aria-label={`${label} theme`}
          aria-pressed={theme === value}
          title={`${label} theme`}
          onClick={() => setTheme(value)}
        >
          <Icon />
          <span>{label}</span>
        </Button>
      ))}
    </div>
  );
}
