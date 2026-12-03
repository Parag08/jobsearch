import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getWorkspace } from "@/lib/db";
import { getUserSettings } from "@/lib/repos/user-settings";
import { getSafeEvidence, getSourcingRecipe } from "@/lib/repos/sourcing";
import { loadCatalog } from "@/lib/services/settings";
import { SETTINGS, allowedModels } from "@/lib/settings/registry";
import { interviewCost, modelChoices } from "@/lib/settings/models";
import { displayNumber, settingLocation, settingsHref, settingsSection, SETTINGS_HELP, SETTINGS_UNITS, SOURCING_FIELDS, type SettingsSection } from "@/lib/settings/sections";
import preferences from "@/data/settings/model-preferences.json";
import Loading from "../loading";
import { AssistantSection } from "./assistant-section";
import { SettingsForm, type FieldView, type ModelOption } from "./settings-form";
import { SettingsFrame, SettingsLoadError, SettingsSectionReady } from "./settings-frame";
import { UsageSection } from "./usage-section";

const { _note, ...modelPreferences } = preferences;
const PREFS: Record<string, string[]> = modelPreferences;
const searchable = [
  ...SOURCING_FIELDS, ...SETTINGS,
  { key: "evidence", label: "Verified experience and matching evidence" },
  { key: "assistant-access", label: "Connect or revoke assistant access" },
].map(({ key, label }) => ({ key, label, ...settingLocation(key) }));

async function SectionContent({ section }: { section: SettingsSection }) {
  const w = await getWorkspace();
  if (!w) redirect(`/signin?next=${encodeURIComponent(settingsHref(section))}`);
  try {
    if (section === "assistant") {
      return <SettingsSectionReady>{await AssistantSection(w)}</SettingsSectionReady>;
    }
    if (section === "usage") {
      return <SettingsSectionReady>{await UsageSection(w)}</SettingsSectionReady>;
    }
    if (section === "job-search") {
      const recipe = await getSourcingRecipe(w.db, w.userId);
      const sourcing = { target: String(recipe.target), cities: recipe.cities.join(", "), titles: recipe.titles.join(", "), excluded: recipe.excluded.join(", ") };
      return <SettingsSectionReady><SettingsForm key={section} section={section} sourcing={sourcing} fields={[]} /></SettingsSectionReady>;
    }
    const [saved, evidence, catalog] = await Promise.all([
      getUserSettings(w.db, w.userId),
      section === "cv" ? getSafeEvidence(w.db, w.userId) : [],
      section === "advanced" ? loadCatalog(w.mode === "live" ? process.env.AI_GATEWAY_API_KEY : undefined) : null,
    ]);
    const deployment = process.env;
    const allowed = allowedModels(deployment);
    const offered = (catalog?.models ?? []).filter((m) => allowed.has(m.id));
    const option = (m: (typeof offered)[number], recommended: string | null): ModelOption => ({
      id: m.id, name: m.name, price: `$${m.inputPerM} / $${m.outputPerM} per M tokens`,
      interview: interviewCost(m), eligible: m.eligible, reasoning: m.reasoning, recommended: m.id === recommended,
    });
    const fields: FieldView[] = SETTINGS.filter(({ key }) => settingLocation(key).section === section).map((field) => {
      const { key, kind } = field;
      const numeric = kind.type === "int" || kind.type === "decimal";
      const savedValue = saved[key]?.trim() ?? "";
      const fallback = deployment[key]?.trim() ?? "";
      const base = {
        ...field, group: settingLocation(key).group,
        saved: numeric ? displayNumber(key, savedValue) : savedValue,
        fallback: numeric ? displayNumber(key, fallback) : fallback,
        unit: SETTINGS_UNITS[key] ?? field.unit,
        help: SETTINGS_HELP[key],
      };
      if (kind.type !== "model") return base;
      const choices = modelChoices(offered, PREFS[key] ?? []);
      return {
        ...base,
        ranked: choices.ranked.map((m) => option(m, choices.recommended)),
        others: choices.others.map((m) => option(m, choices.recommended)),
        recommended: choices.recommended,
      };
    });
    return <SettingsSectionReady><SettingsForm key={section} section={section} fields={fields} evidence={evidence}
      catalogLoaded={!!catalog?.models.length} eligibilityKnown={catalog?.eligibilityKnown} demo={w.cannedAi} /></SettingsSectionReady>;
  } catch {
    return <SettingsLoadError section={section} />;
  }
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const section = settingsSection((await searchParams).section);
  const w = await getWorkspace();
  if (!w) redirect(`/signin?next=${encodeURIComponent(settingsHref(section))}`);

  return (
    <SettingsFrame key={section} section={section} searchable={searchable}>
      <Suspense key={section} fallback={<Loading />}>
        <SectionContent section={section} />
      </Suspense>
    </SettingsFrame>
  );
}
