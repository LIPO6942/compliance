import { COUNTRIES_DATA } from "@/data/countriesData";
import type { CountryListChange } from "@/types/compliance";

export interface CountryListMatrixNote extends CountryListChange {
  date: string;
  title: string;
  url?: string;
}

const normalizeCountryName = (value: string) => value
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[’'\x60]/g, " ")
  .replace(/[^a-z0-9]+/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const countryNamesByNormalizedName = new Map<string, string>(
  COUNTRIES_DATA.map((country) => [normalizeCountryName(country.name), country.name] as const)
);

const countryNameAliases = new Map<string, string>([
  ["algeria", "Algérie"],
  ["ivory coast", "Côte d’Ivoire"],
  ["cote d ivoire", "Côte d’Ivoire"],
  ["democratic republic of the congo", "République démocratique du Congo"],
  ["democratic republic of congo", "République démocratique du Congo"],
  ["dr congo", "République démocratique du Congo"],
  ["drc", "République démocratique du Congo"],
  ["namibia", "Namibie"],
]);

export function resolveCountryMatrixNames(names: string[]): string[] {
  const resolved = new Set<string>();
  for (const name of names) {
    const normalized = normalizeCountryName(name);
    const matched = countryNamesByNormalizedName.get(normalized)
      || countryNameAliases.get(normalized);
    if (matched && countryNamesByNormalizedName.has(normalizeCountryName(matched))) {
      resolved.add(countryNamesByNormalizedName.get(normalizeCountryName(matched))!);
    }
  }
  return Array.from(resolved);
}

export function parseCountryListMatrixNotes(value: unknown): CountryListMatrixNote[] {
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((note): note is CountryListMatrixNote =>
      Boolean(note)
      && typeof note === "object"
      && typeof note.key === "string"
      && typeof note.date === "string"
      && typeof note.title === "string"
      && (note.authority === "GAFI" || note.authority === "UE")
      && (note.listType === "black-list" || note.listType === "grey-list" || note.listType === "eu-high-risk")
      && (note.action === "added" || note.action === "removed" || note.action === "updated")
      && (note.url === undefined || typeof note.url === "string")
    );
  } catch {
    return [];
  }
}

export function formatCountryListMatrixNote(note: CountryListMatrixNote): string {
  const listLabel = note.authority === "UE"
    ? "liste UE des pays tiers à haut risque"
    : note.listType === "grey-list"
      ? "liste grise du GAFI"
      : "liste noire du GAFI";
  const movement = note.action === "removed"
    ? "Retrait annoncé de"
    : note.action === "added"
      ? "Ajout annoncé à"
      : "Mise à jour annoncée de";
  const date = note.date.split("-").reverse().join("/");
  return `${movement} la ${listLabel} · ${date}`;
}
