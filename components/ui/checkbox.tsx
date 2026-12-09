import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

type CheckboxProps = Omit<ComponentProps<"input">, "type" | "onChange"> & {
  onCheckedChange?: (checked: boolean) => void;
};

export function Checkbox({ className, checked, onCheckedChange, ...props }: CheckboxProps) {
  return <input {...props} type="checkbox" checked={checked}
    className={cn("size-4 shrink-0 accent-foreground", className)}
    onChange={(event) => onCheckedChange?.(event.currentTarget.checked)} />;
}
