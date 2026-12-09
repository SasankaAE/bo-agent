import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function relatedName(value: { name: string } | { name: string }[] | null): string {
  if (Array.isArray(value)) {
    return value[0]?.name ?? "Workspace";
  }
  return value?.name ?? "Workspace";
}
