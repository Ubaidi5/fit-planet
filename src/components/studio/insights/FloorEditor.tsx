"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HiOutlinePlus, HiOutlineTrash, HiOutlineSparkles, HiChevronDown } from "react-icons/hi2";
import { cn } from "@/lib/utils";
import { saveFloorAction } from "@/actions/studio";
import { useToast } from "@/components/notifications/ToastProvider";
import { ASSET_CATEGORIES, DEFAULT_ZONE_KIND, FLOOR_LIMITS, ZONE_KINDS, floorId, type AssetCategory, type ZoneKind } from "@/lib/floor";

export interface FloorValues {
  zones: { id: string; name: string; kind: ZoneKind }[];
  assets: { id: string; name: string; category: AssetCategory; zoneId: string | null; quantity: number; status: "ok" | "faulty" }[];
}

const field =
  "h-11 w-full min-w-0 rounded-xl border bg-surface px-3.5 text-sm text-ink placeholder:text-gray-400 transition-[border-color,box-shadow] focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 focus:outline-none";

function Dropdown({ value, onChange, label, children, invalid, className }: { value: string; onChange: (value: string) => void; label: string; children: React.ReactNode; invalid?: boolean; className?: string }) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className={cn(field, "appearance-none pe-9", invalid ? "border-red-500" : "border-gray-200")}>
        {children}
      </select>
      <HiChevronDown className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
    </div>
  );
}

const SUGGESTED: ZoneKind[] = ["cardio", "free_weights", "machines", "functional"];

export function FloorEditor({ gymId, initial }: { gymId: string; initial: FloorValues }) {
  const t = useTranslations("studio.floor");
  const [floor, setFloor] = useState<FloorValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const dirty = JSON.stringify(floor) !== JSON.stringify(initial);
  const items = floor.assets.reduce((n, a) => n + (Number(a.quantity) || 0), 0);

  const setZone = (id: string, patch: Partial<FloorValues["zones"][number]>) =>
    setFloor((f) => ({ ...f, zones: f.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)) }));
  const setAsset = (id: string, patch: Partial<FloorValues["assets"][number]>) =>
    setFloor((f) => ({ ...f, assets: f.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));

  const zoneFor = (category: AssetCategory, zones = floor.zones) => zones.find((z) => z.kind === DEFAULT_ZONE_KIND[category])?.id ?? null;

  const addZone = () => setFloor((f) => ({ ...f, zones: [...f.zones, { id: floorId(), name: "", kind: "other" }] }));
  const suggestZones = () => setFloor((f) => ({ ...f, zones: [...f.zones, ...SUGGESTED.map((kind) => ({ id: floorId(), name: t(`kinds.${kind}`), kind }))] }));
  const removeZone = (id: string) =>
    setFloor((f) => ({ zones: f.zones.filter((z) => z.id !== id), assets: f.assets.map((a) => (a.zoneId === id ? { ...a, zoneId: null } : a)) }));
  const addAsset = () =>
    setFloor((f) => ({ ...f, assets: [...f.assets, { id: floorId(), name: "", category: "treadmill", zoneId: zoneFor("treadmill", f.zones), quantity: 1, status: "ok" }] }));

  const save = () =>
    startTransition(async () => {
      const result = await saveFloorAction(gymId, floor);
      if (result.ok) {
        setErrors({});
        toast.success(result.message ?? t("save"));
        router.refresh();
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(t("failed"), result.error);
      }
    });

  const errorFor = (path: string) => errors[path];

  return (
    <div className="space-y-4">
      {/* Zones */}
      <section className="rounded-[1.75rem] bg-surface p-5 shadow-soft ring-1 ring-gray-900/[0.06] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">{t("zones")}</h2>
            <p className="mt-0.5 text-sm text-gray-500">{t("zonesHint")}</p>
          </div>
          <button
            type="button"
            onClick={addZone}
            disabled={floor.zones.length >= FLOOR_LIMITS.zones}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-canvas px-4 text-sm font-semibold text-ink ring-1 ring-gray-900/[0.08] hover:bg-canvas-deep disabled:cursor-not-allowed disabled:opacity-40"
          >
            <HiOutlinePlus className="size-4" />
            {t("addZone")}
          </button>
        </div>

        {floor.zones.length === 0 ? (
          <div className="mt-5 flex flex-col items-start gap-3 rounded-3xl bg-canvas/60 p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-gray-500">{t("noZones")}</p>
            <button type="button" onClick={suggestZones} className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-gray-800">
              <HiOutlineSparkles className="size-4 text-volt" />
              {t("suggest")}
            </button>
          </div>
        ) : (
          <ul className="mt-5 space-y-3">
            {floor.zones.map((zone, i) => (
              <li key={zone.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_auto]">
                <div className="min-w-0">
                  <input
                    value={zone.name}
                    onChange={(e) => setZone(zone.id, { name: e.target.value })}
                    maxLength={FLOOR_LIMITS.name}
                    placeholder={t("zoneName")}
                    aria-label={t("zoneName")}
                    className={cn(field, errorFor(`zones.${i}.name`) ? "border-red-500" : "border-gray-200")}
                  />
                  {errorFor(`zones.${i}.name`) && <p className="mt-1 text-xs text-red-600">{errorFor(`zones.${i}.name`)}</p>}
                </div>
                <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
                  <Dropdown value={zone.kind} onChange={(kind) => setZone(zone.id, { kind: kind as ZoneKind })} label={t("zoneKind")}>
                    {ZONE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t(`kinds.${kind}`)}
                      </option>
                    ))}
                  </Dropdown>
                </div>
                <button
                  type="button"
                  onClick={() => removeZone(zone.id)}
                  aria-label={t("removeZone", { name: zone.name || t("zoneName") })}
                  className="flex size-11 cursor-pointer items-center justify-center rounded-xl text-gray-400 hover:bg-red-50 hover:text-red-600"
                >
                  <HiOutlineTrash className="size-4.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Equipment */}
      <section className="rounded-[1.75rem] bg-surface p-5 shadow-soft ring-1 ring-gray-900/[0.06] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">{t("assets")}</h2>
            <p className="mt-0.5 max-w-prose text-sm text-gray-500">{t("assetsHint")}</p>
          </div>
          <button
            type="button"
            onClick={addAsset}
            disabled={floor.assets.length >= FLOOR_LIMITS.assets}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-canvas px-4 text-sm font-semibold text-ink ring-1 ring-gray-900/[0.08] hover:bg-canvas-deep disabled:cursor-not-allowed disabled:opacity-40"
          >
            <HiOutlinePlus className="size-4" />
            {t("addAsset")}
          </button>
        </div>

        {floor.assets.length === 0 ? (
          <p className="mt-5 rounded-3xl bg-canvas/60 p-5 text-sm text-gray-500">{t("noAssets")}</p>
        ) : (
          <>
            <div className="mt-5 hidden grid-cols-[minmax(0,1fr)_10rem_10rem_5rem_9.5rem_2.75rem] gap-2 px-1 pb-2 font-mono text-[10px] tracking-[0.12em] text-gray-400 uppercase lg:grid">
              <span>{t("assetName")}</span>
              <span>{t("category")}</span>
              <span>{t("zone")}</span>
              <span>{t("quantity")}</span>
              <span>{t("status")}</span>
              <span />
            </div>
            <ul className="mt-4 space-y-3 lg:mt-0 lg:space-y-2">
              {floor.assets.map((asset, i) => (
                <li
                  key={asset.id}
                  className="grid grid-cols-6 gap-2 rounded-3xl bg-canvas/50 p-3 ring-1 ring-gray-900/[0.04] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem] lg:grid-cols-[minmax(0,1fr)_10rem_10rem_5rem_9.5rem_2.75rem] lg:rounded-none lg:bg-transparent lg:p-0 lg:ring-0"
                >
                  <div className="col-span-6 min-w-0 sm:col-span-3 lg:col-span-1">
                    <input
                      value={asset.name}
                      onChange={(e) => setAsset(asset.id, { name: e.target.value })}
                      maxLength={FLOOR_LIMITS.name}
                      placeholder={t("assetNamePlaceholder")}
                      aria-label={t("assetName")}
                      className={cn(field, errorFor(`assets.${i}.name`) ? "border-red-500" : "border-gray-200")}
                    />
                    {errorFor(`assets.${i}.name`) && <p className="mt-1 text-xs text-red-600">{errorFor(`assets.${i}.name`)}</p>}
                  </div>
                  <Dropdown
                    value={asset.category}
                    className="col-span-3 sm:col-span-1"
                    label={t("category")}
                    onChange={(value) => {
                      const category = value as AssetCategory;
                      setAsset(asset.id, { category, zoneId: asset.zoneId ?? zoneFor(category) });
                    }}
                  >
                    {ASSET_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {t(`categories.${category}`)}
                      </option>
                    ))}
                  </Dropdown>
                  <Dropdown value={asset.zoneId ?? ""} className="col-span-3 sm:col-span-1" label={t("zone")} onChange={(value) => setAsset(asset.id, { zoneId: value || null })}>
                    <option value="">{t("noZone")}</option>
                    {floor.zones.map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.name || t(`kinds.${zone.kind}`)}
                      </option>
                    ))}
                  </Dropdown>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={FLOOR_LIMITS.quantity}
                    value={asset.quantity}
                    onChange={(e) => setAsset(asset.id, { quantity: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                    aria-label={t("quantity")}
                    className={cn(field, "col-span-2 px-2 text-center tabular-nums sm:col-span-1", errorFor(`assets.${i}.quantity`) ? "border-red-500" : "border-gray-200")}
                  />
                  <div className="col-span-4 flex gap-2 sm:col-span-2 lg:col-span-1">
                    <div role="radiogroup" aria-label={t("status")} className="grid h-11 flex-1 grid-cols-2 rounded-xl bg-gray-900/[0.05] p-1">
                      {(["ok", "faulty"] as const).map((status) => (
                        <button
                          key={status}
                          type="button"
                          role="radio"
                          aria-checked={asset.status === status}
                          onClick={() => setAsset(asset.id, { status })}
                          className={cn(
                            "cursor-pointer truncate rounded-lg px-1 text-xs font-semibold whitespace-nowrap transition-colors",
                            asset.status === status ? (status === "ok" ? "bg-surface text-emerald-700 shadow-soft" : "bg-surface text-stamp-magenta shadow-soft") : "text-gray-500 hover:text-ink",
                          )}
                        >
                          {t(status)}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setFloor((f) => ({ ...f, assets: f.assets.filter((a) => a.id !== asset.id) }))}
                      aria-label={t("removeAsset", { name: asset.name || t("assetName") })}
                      className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-gray-400 hover:bg-red-50 hover:text-red-600 lg:hidden"
                    >
                      <HiOutlineTrash className="size-4.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFloor((f) => ({ ...f, assets: f.assets.filter((a) => a.id !== asset.id) }))}
                    aria-label={t("removeAsset", { name: asset.name || t("assetName") })}
                    className="hidden size-11 cursor-pointer items-center justify-center rounded-xl text-gray-400 hover:bg-red-50 hover:text-red-600 lg:flex"
                  >
                    <HiOutlineTrash className="size-4.5" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* Save */}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-center text-sm text-gray-500 sm:text-start">
          {t("count", { zones: floor.zones.length, items })}
          {dirty && <span className="ms-2 font-semibold text-stamp-ochre">· {t("unsaved")}</span>}
        </p>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || pending}
          className="h-12 w-full cursor-pointer rounded-full bg-ink px-6 text-sm font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
        >
          {pending ? t("saving") : t("save")}
        </button>
      </div>
    </div>
  );
}
